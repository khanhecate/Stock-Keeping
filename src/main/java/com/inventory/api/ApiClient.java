package com.inventory.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.inventory.config.ServerSettings;
import com.inventory.api.ApiException.Kind;
import java.io.IOException;
import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpConnectTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.time.Duration;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import javafx.application.Platform;
import javafx.beans.property.ReadOnlyObjectProperty;
import javafx.beans.property.ReadOnlyObjectWrapper;

/**
 * Penghubung ke server Web. Semua transaksi stok lewat sini supaya aturannya sama dengan Web.
 * Alamat server diatur dari layar login ({@link ServerSettings}).
 */
public final class ApiClient {

    public enum Status { CHECKING, ONLINE, OFFLINE }

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final ExecutorService POOL = Executors.newCachedThreadPool(r -> {
        Thread t = new Thread(r, "api");
        t.setDaemon(true);
        return t;
    });
    private static final ReadOnlyObjectWrapper<Status> STATUS = new ReadOnlyObjectWrapper<>(Status.CHECKING);

    private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(4)).build();

    /**
     * Akun yang sedang login. Disimpan hanya di memori, untuk masuk lagi saat sesi server habis atau server
     * baru menyala. Tiap permintaan memegang akunnya sendiri, jadi tidak pernah terkirim atas nama pengguna lain.
     */
    public static final class Account {
        private final String username;
        private volatile String password;
        private volatile String cookie;
        private volatile Set<String> permissions = Set.of();
        /** Alasan server menolak akun ini; tidak dicoba lagi sampai passwordnya diganti atau login ulang. */
        private volatile String rejected;
        public String username() { return username; }
        /** Untuk memeriksa ulang sesi offline ke database. Hanya ada di memori. */
        public String password() { return password; }
        private Account(String username, String password) {
            this.username = username;
            this.password = password;
        }
    }

    private static volatile Account account;
    private static volatile Status status = Status.CHECKING;

    private ApiClient() { }

    public static String baseUrl() { return ServerSettings.current().webUrl().replaceAll("/+$", ""); }

    /** Ambil yang boleh dibaca tanpa login (nama dan logo aplikasi). Tidak mengubah status koneksi. */
    public static byte[] openGet(String path) throws IOException {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl() + "/api" + path)).timeout(Duration.ofSeconds(8)).build();
            HttpResponse<byte[]> res = HTTP.send(req, BodyHandlers.ofByteArray());
            if (res.statusCode() != 200) throw new IOException("kode " + res.statusCode());
            return res.body();
        } catch (IllegalArgumentException e) {
            throw new IOException("alamat server Web tidak valid", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("dibatalkan", e);
        }
    }

    /** Apakah ada server StockKeeping di alamat ini? Tidak memakai akun siapa pun. */
    public static boolean answers(String webUrl) {
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(webUrl.replaceAll("/+$", "") + "/api/auth/profile")).timeout(Duration.ofSeconds(5)).build();
            return JSON.readTree(HTTP.send(req, BodyHandlers.ofByteArray()).body()).has("isDbConnected");
        } catch (IOException | IllegalArgumentException e) {
            return false;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public static ReadOnlyObjectProperty<Status> statusProperty() { return STATUS.getReadOnlyProperty(); }

    /** Izin menurut server Web, misalnya "admin_modules" untuk menghapus transaksi. */
    public static boolean can(String key) {
        Account acc = account;
        return acc != null && acc.permissions.contains(key);
    }

    // ================= SESI =================

    public static Account useAccount(String user, String pass) {
        Account acc = new Account(user, pass);
        account = acc;
        setStatus(Status.CHECKING);
        return acc;
    }

    /** Dipanggil setelah pengguna mengganti passwordnya sendiri. */
    public static void passwordChanged(String pass) {
        Account acc = account;
        if (acc == null) return;
        acc.password = pass;
        acc.rejected = null;
    }

    public static void signOut() {
        account = null;
        setStatus(Status.CHECKING);
    }

    private static void signIn(Account acc, String expiredCookie) throws ApiException {
        synchronized (acc) {
            // Permintaan lain mungkin sudah masuk lebih dulu
            if (acc.cookie != null && !acc.cookie.equals(expiredCookie)) return;
            acc.cookie = null;
            if (acc.rejected != null) throw new ApiException(Kind.REJECTED, 401, acc.rejected);
            HttpResponse<byte[]> res;
            try {
                res = exchange(acc, "POST", "/auth/login", Map.of("username", acc.username, "password", acc.password));
            } catch (ApiException e) {
                // Login tidak mengubah data, jadi selalu aman dicoba lagi
                throw new ApiException(Kind.UNREACHABLE, 0, e.getMessage());
            }
            JsonNode body = parse(res);
            if (body.path("isOfflineMode").asBoolean()) {
                // Mode demo: data contoh, tidak tersimpan
                setStatus(Status.OFFLINE);
                throw new ApiException.RestartServer();
            }
            if (res.statusCode() != 200) {
                String message = "Server Web menolak akun ini: " + body.path("message").asText("login gagal");
                // Permintaan aslinya belum terkirim: 401 = akun ditolak, 503 = server sedang bermasalah
                boolean denied = res.statusCode() == 401 || res.statusCode() == 403;
                if (denied) {
                    acc.rejected = message;
                    setStatus(Status.OFFLINE);
                }
                throw new ApiException(denied ? Kind.REJECTED : Kind.UNREACHABLE, denied ? 401 : 503, message);
            }
            Set<String> granted = new HashSet<>();
            body.path("user").path("permissions").forEach(p -> granted.add(p.asText()));
            acc.permissions = Set.copyOf(granted);
            // Dikirim sendiri: CookieManager Java menambahkan tanda kutip yang tidak dikenali server
            acc.cookie = res.headers().allValues("set-cookie").stream().map(c -> c.split(";", 2)[0])
                    .filter(c -> c.startsWith("sk_session=")).findFirst()
                    .orElseThrow(() -> new ApiException(Kind.REJECTED, 0, "Server Web tidak memberi sesi login. Periksa alamat server Web di Pengaturan server."));
        }
    }

    // ================= PERMINTAAN =================

    public static JsonNode get(String path) throws ApiException { return get(account, path); }
    public static JsonNode get(Account acc, String path) throws ApiException { return parse(send(acc, "GET", path, null)); }
    /** Pastikan server, sesi, dan databasenya siap. Server yang databasenya mati dianggap terputus. */
    public static void ping() throws ApiException { ping(account); }
    public static void ping(Account acc) throws ApiException {
        try {
            get(acc, "/sync/ping");
        } catch (ApiException e) {
            if (e.getStatus() < 500 || e instanceof ApiException.RestartServer) throw e;
            setStatus(Status.OFFLINE);
            throw new ApiException(Kind.UNREACHABLE, 503, "Server Web menyala tapi databasenya tidak terhubung.");
        }
    }
    public static JsonNode post(String path, Object body) throws ApiException { return post(account, path, body); }
    public static JsonNode post(Account acc, String path, Object body) throws ApiException { return parse(send(acc, "POST", path, body)); }
    /** body byte[] dikirim sebagai gambar PNG, selain itu JSON. */
    public static JsonNode put(String path, Object body) throws ApiException { return parse(send(account, "PUT", path, body)); }
    public static JsonNode delete(String path) throws ApiException { return parse(send(account, "DELETE", path, null)); }
    public static byte[] download(String path) throws ApiException { return send(account, "GET", path, null).body(); }

    private static HttpResponse<byte[]> send(Account acc, String method, String path, Object body) throws ApiException {
        if (acc == null) throw new ApiException(Kind.REJECTED, 401, "Sesi berakhir. Silakan logout lalu login kembali.");
        if (acc.cookie == null) signIn(acc, null);
        String cookie = acc.cookie;
        HttpResponse<byte[]> res = exchange(acc, method, path, body);
        if (res.statusCode() == 401) {
            // Sesi habis: permintaan belum diproses, jadi aman diulang setelah masuk lagi
            signIn(acc, cookie);
            res = exchange(acc, method, path, body);
        }
        int status = res.statusCode();
        // 503: server hidup tapi databasenya tidak, jadi belum bisa dipakai
        setStatus(status == 503 ? Status.OFFLINE : Status.ONLINE);
        if (status >= 200 && status < 300) return res;
        // 4xx berarti ditolak, walau isinya bukan JSON (misalnya alamat yang belum ada di server versi lama)
        String fallback = status == 404 ? "Server Web belum mengenal permintaan ini. Jalankan ulang server Web, lalu coba lagi."
                : "Server menjawab dengan kode " + status + ".";
        String message;
        try {
            JsonNode answer = parse(res);
            if (status == 503 && answer.path("isOfflineMode").asBoolean()) throw new ApiException.RestartServer();
            message = answer.path("message").asText(fallback);
            if (message.equals("API endpoint not found")) message = fallback; // server versi lama
        } catch (ApiException.RestartServer e) {
            throw e;
        } catch (ApiException e) {
            message = fallback;
        }
        throw new ApiException(status >= 500 && status != 503 ? Kind.UNKNOWN : Kind.REJECTED, status, message);
    }

    private static HttpResponse<byte[]> exchange(Account acc, String method, String path, Object body) throws ApiException {
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(baseUrl() + "/api" + path)).timeout(Duration.ofSeconds(20));
            if (acc.cookie != null) req.header("Cookie", acc.cookie);
            if (body == null) req.method(method, BodyPublishers.noBody());
            else if (body instanceof byte[] png) req.header("Content-Type", "image/png").method(method, BodyPublishers.ofByteArray(png));
            else req.header("Content-Type", "application/json").method(method, BodyPublishers.ofByteArray(JSON.writeValueAsBytes(body)));
            return HTTP.send(req.build(), BodyHandlers.ofByteArray());
        } catch (ConnectException | HttpConnectTimeoutException e) {
            setStatus(Status.OFFLINE);
            throw new ApiException(Kind.UNREACHABLE, 0, "Server Web tidak bisa dihubungi. Pastikan server menyala, lalu coba lagi.");
        } catch (IOException e) {
            setStatus(Status.OFFLINE);
            throw new ApiException(Kind.UNKNOWN, 0, "Koneksi ke server terputus sebelum ada jawaban.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(Kind.UNKNOWN, 0, "Permintaan dibatalkan.");
        } catch (IllegalArgumentException e) {
            throw new ApiException(Kind.UNREACHABLE, 0, "Alamat server Web tidak valid: " + baseUrl());
        }
    }

    private static JsonNode parse(HttpResponse<byte[]> res) throws ApiException {
        try {
            return JSON.readTree(res.body());
        } catch (IOException e) {
            throw new ApiException(Kind.UNKNOWN, res.statusCode(), "Jawaban server tidak bisa dibaca. Periksa alamat server Web di Pengaturan server.");
        }
    }

    private static void setStatus(Status value) {
        status = value;
        Platform.runLater(() -> STATUS.set(status));
    }

    /** Keadaan terakhir, aman dibaca dari thread mana pun. */
    public static Status status() { return status; }
    public static boolean isOnline() { return status == Status.ONLINE; }

    /** Jalankan pekerjaan di latar belakang; hasilnya diterima di thread tampilan. */
    public static <T> void run(Callable<T> work, Consumer<T> onSuccess, Consumer<ApiException> onError) {
        POOL.execute(() -> {
            try {
                T result = work.call();
                Platform.runLater(() -> onSuccess.accept(result));
            } catch (ApiException e) {
                Platform.runLater(() -> onError.accept(e));
            } catch (Exception e) {
                e.printStackTrace();
                Platform.runLater(() -> onError.accept(new ApiException(Kind.UNKNOWN, 0, "Terjadi kesalahan: " + e.getMessage())));
            }
        });
    }
}
