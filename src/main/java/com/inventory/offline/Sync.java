package com.inventory.offline;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.inventory.api.ApiClient;
import com.inventory.api.ApiException;
import com.inventory.api.ApiException.Kind;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import javafx.application.Platform;
import javafx.beans.property.ReadOnlyLongProperty;
import javafx.beans.property.ReadOnlyLongWrapper;

/**
 * Mode offline: menyimpan transaksi di komputer ini lebih dulu, mengirimnya ke server Web, dan menyimpan
 * data terakhir supaya formulir tetap bisa diisi saat server terputus.
 * Semua pengiriman lewat satu thread, jadi urutannya terjaga dan tidak ada kiriman yang bertabrakan.
 */
public final class Sync {

    private static final List<String> CACHED = List.of("/assets", "/suppliers", "/locations", "/outbounds/destinations", "/settings", "/inbounds", "/outbounds");
    private static final long EVERY_SECONDS = 10;
    private static final Duration REFRESH_AFTER = Duration.ofMinutes(5);
    private static final ObjectMapper JSON = new ObjectMapper();

    private static final ScheduledExecutorService WORKER = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "sync");
        t.setDaemon(true);
        return t;
    });

    /** Pemilik kiriman. Akunnya dipegang di sini supaya antrean tidak terkirim atas nama pengguna berikutnya. */
    private record Owner(ApiClient.Account account, int userId, String username) { }

    private static volatile Owner owner;
    private static ScheduledFuture<?> timer;
    private static volatile Instant refreshedAt = Instant.EPOCH;
    private static Instant seenAt = Instant.EPOCH;

    /** Kiriman yang membuat server error dicoba makin jarang: kode, lalu waktu boleh dicoba lagi. */
    private static final Map<String, Instant> notBefore = new ConcurrentHashMap<>();
    private static final Map<String, Integer> failures = new HashMap<>();

    /** Penyebab yang butuh tindakan pengguna (akun ditolak, server versi lama); null bila hanya terputus biasa. */
    private static volatile String trouble;

    private static final ReadOnlyLongWrapper VERSION = new ReadOnlyLongWrapper();

    private Sync() { }

    /** Naik tiap kali antrean berubah atau data terakhir diperbarui. */
    public static ReadOnlyLongProperty versionProperty() { return VERSION.getReadOnlyProperty(); }

    /** Kalimat pembuka untuk pesan offline: penyebab sebenarnya bila diketahui. */
    public static String offlineReason() { return trouble != null ? trouble : "Server terputus."; }

    public static String trouble() { return trouble; }

    private static void setTrouble(String value) {
        if (java.util.Objects.equals(trouble, value)) return;
        trouble = value;
        changed();
    }

    /** Catat penyebab yang tidak akan sembuh sendiri. */
    private static void explain(ApiException e) {
        if (e.getStatus() == 401) {
            setTrouble(e.getMessage().replaceAll("[.!]+$", "") + ". Logout, lalu login lagi.");
            Owner o = owner;
            try {
                if (o != null) LocalStore.deleteAccount(o.userId()); // tidak boleh lagi dipakai login offline
            } catch (SQLException ex) {
                System.err.println("Akun lokal tidak terhapus: " + ex.getMessage());
            }
        }
        else if (e.getStatus() == 404 || e instanceof ApiException.RestartServer) setTrouble(e.getMessage());
        else setTrouble(null);
    }

    private static void changed() { Platform.runLater(() -> VERSION.set(VERSION.get() + 1)); }

    // ================= SESI =================

    public static synchronized void start(int userId, String username, String password) {
        stop();
        owner = new Owner(ApiClient.useAccount(username, password), userId, username);
        refreshedAt = Instant.EPOCH;
        trouble = null;
        timer = WORKER.scheduleWithFixedDelay(() -> tick(false), 0, EVERY_SECONDS, TimeUnit.SECONDS);
    }

    public static synchronized void stop() {
        if (timer != null) timer.cancel(false);
        timer = null;
        owner = null;
        ApiClient.signOut();
    }

    /** Periksa ulang sesi offline dengan akun yang sedang dipakai. null bila sudah logout. */
    public static Login.Result reverify() throws ApiException {
        Owner o = owner;
        if (o == null) return null;
        try {
            return Login.reverify(o.account().username(), o.account().password());
        } catch (Login.Refused e) {
            throw new ApiException(Kind.REJECTED, 401, "Akun ini dinonaktifkan atau passwordnya sudah diganti. Logout, lalu login lagi.");
        } catch (SQLException e) {
            throw new ApiException(Kind.UNREACHABLE, 0, "Database belum bisa dihubungi. Coba lagi sebentar.");
        }
    }

    /** Coba kirim sekarang juga, tanpa menunggu giliran. Kembali setelah percobaannya selesai. */
    public static boolean sendNow() throws Exception {
        notBefore.clear();
        WORKER.submit(() -> tick(true)).get();
        return ApiClient.isOnline();
    }

    private static void tick(boolean refresh) {
        Owner o = owner;
        if (o == null) return;
        try {
            if (seenAt.plusSeconds(60).isBefore(Instant.now())) {
                seenAt = Instant.now();
                LocalStore.seen(o.userId(), seenAt);
            }
            LocalStore.resetSending(); // semua kiriman lewat thread ini, jadi tidak ada yang sedang berjalan
            boolean wasOnline = ApiClient.isOnline();
            ApiClient.ping(o.account());
            setTrouble(null);
            boolean sent = sendWaiting(o);
            if (refresh || sent || !wasOnline || refreshedAt.plus(REFRESH_AFTER).isBefore(Instant.now())) refreshCache(o);
        } catch (ApiException e) {
            explain(e); // dicoba lagi pada giliran berikutnya
        } catch (Exception e) {
            System.err.println("Sinkronisasi gagal: " + e);
        }
    }

    // ================= KIRIM ANTREAN =================

    /** Kirim semua yang menunggu milik akun ini, dari yang paling lama. true bila ada yang tuntas. */
    private static boolean sendWaiting(Owner o) throws SQLException {
        boolean done = false;
        for (QueueItem q : LocalStore.queue()) {
            if (owner != o) break; // sudah logout
            if (q.userId() != o.userId() || !q.state().equals("pending")) continue;
            if (notBefore.getOrDefault(q.code(), Instant.EPOCH).isAfter(Instant.now())) continue;

            LocalStore.mark(q.code(), "pending", true, q.message());
            try {
                JsonNode res = ApiClient.post(o.account(), "/sync/transactions", envelope(q, true));
                finish(q, res);
                done = true;
            } catch (ApiException e) {
                int status = e.getStatus();
                boolean notSent = e.getKind() == Kind.UNREACHABLE || status == 401;
                boolean problem = status == 400 || status == 403 || status == 409 || status == 413;
                LocalStore.mark(q.code(), problem ? "problem" : "pending", q.attempted() || !notSent, e.getMessage());
                changed();
                if (problem) continue;
                if (status >= 500 && status != 503) {
                    // Satu kiriman yang bermasalah tidak boleh menahan yang lain
                    int n = failures.merge(q.code(), 1, Integer::sum);
                    notBefore.put(q.code(), Instant.now().plusSeconds(Math.min(600, EVERY_SECONDS << Math.min(n, 6))));
                    continue;
                }
                break; // terputus, sibuk, atau akun ditolak: percuma mencoba yang berikutnya
            }
        }
        return done;
    }

    private static void finish(QueueItem q, JsonNode res) throws SQLException {
        String status = res.path("status").asText();
        if (status.equals("review") || status.equals("rejected")) {
            LocalStore.mark(q.code(), status, true, res.path("reason").asText(res.path("message").asText()));
        } else if (status.equals("applied")) {
            LocalStore.delete(q.code());
        } else {
            LocalStore.mark(q.code(), "problem", true, "Jawaban server tidak dikenali.");
        }
        notBefore.remove(q.code());
        failures.remove(q.code());
        changed();
    }

    private static Map<String, Object> envelope(QueueItem q, boolean offline) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("client_code", q.code());
        e.put("type", q.type());
        e.put("payload", q.payload());
        e.put("offline", offline);
        e.put("recorded_at", q.recordedAt().toString());
        e.put("sent_at", Instant.now().toString());
        return e;
    }

    // ================= SIMPAN TRANSAKSI =================

    /** queued = true: tersimpan di komputer ini dan menunggu dikirim. */
    public record Saved(boolean queued, long id, String message) { }

    /**
     * Simpan satu transaksi. Selalu ditulis ke komputer ini sebelum dikirim, jadi tidak hilang walau aplikasi tertutup.
     * Gagal hanya bila server menolak isiannya, atau komputer ini tidak bisa menyimpan.
     */
    public static Saved submit(String type, Object payload, Object display) throws ApiException {
        Owner o = owner;
        if (o == null) throw new ApiException(Kind.REJECTED, 401, "Sesi berakhir. Silakan login kembali.");
        try {
            return WORKER.submit(() -> submit(o, type, payload, display)).get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiException(Kind.UNKNOWN, 0, "Penyimpanan dibatalkan. Periksa halaman Belum Terkirim.");
        } catch (java.util.concurrent.ExecutionException e) {
            if (e.getCause() instanceof ApiException api) throw api;
            e.getCause().printStackTrace();
            throw new ApiException(Kind.UNKNOWN, 0, "Terjadi kesalahan saat menyimpan. Periksa riwayat dan halaman Belum Terkirim sebelum mencatat ulang.");
        }
    }

    private static Saved submit(Owner o, String type, Object payload, Object display) throws SQLException, ApiException {
        QueueItem q = new QueueItem(UUID.randomUUID().toString(), o.userId(), o.username(), type,
                JSON.valueToTree(payload), JSON.valueToTree(display), Instant.now(), "sending", false, null);
        try {
            LocalStore.insert(q);
        } catch (SQLException e) {
            throw new ApiException(Kind.REJECTED, 0, "Transaksi belum tersimpan karena penyimpanan di komputer ini bermasalah: " + e.getMessage());
        }

        // Yang lebih lama harus masuk dulu: barang keluar bisa bergantung pada barang masuk yang masih menunggu
        if (ApiClient.isOnline() && hasPending(o)) {
            if (sendWaiting(o)) refreshedAt = Instant.EPOCH;
        }
        if (!ApiClient.isOnline() || readyPending(o)) return queue(q, false, null);

        try {
            JsonNode res = ApiClient.post(o.account(), "/sync/transactions", envelope(q, false));
            if (!res.path("status").asText().equals("applied")) {
                finish(q, res);
                return new Saved(true, 0, "Transaksi diterima server dan menunggu pemeriksaan admin.");
            }
            try {
                LocalStore.delete(q.code());
            } catch (SQLException e) {
                // Sudah tercatat di server; sisanya dikirim ulang dengan kode yang sama dan tidak akan dobel
                System.err.println("Antrean belum bersih: " + e.getMessage());
            }
            refreshedAt = Instant.EPOCH;
            changed();
            return new Saved(false, res.path("id").asLong(), res.path("message").asText());
        } catch (ApiException e) {
            int status = e.getStatus();
            if (status == 400 || status == 403 || status == 404 || status == 409 || status == 413) {
                LocalStore.delete(q.code()); // pasti tidak tercatat; pengguna memperbaiki isiannya
                throw e;
            }
            boolean notSent = e.getKind() == Kind.UNREACHABLE || status == 401;
            explain(e);
            return queue(q, !notSent, e.getMessage());
        }
    }

    private static Saved queue(QueueItem q, boolean attempted, String message) throws SQLException {
        LocalStore.mark(q.code(), "pending", attempted, message);
        changed();
        String why = trouble;
        return new Saved(true, 0, why == null ? "Disimpan di komputer ini. Dikirim otomatis saat server terhubung."
                : "Disimpan di komputer ini, tapi belum bisa dikirim. " + why);
    }

    private static boolean hasPending(Owner o) throws SQLException {
        return LocalStore.queue().stream().anyMatch(q -> q.userId() == o.userId() && q.state().equals("pending"));
    }

    /** Masih ada antrean yang seharusnya sudah bisa dikirim (bukan yang sedang ditunda karena server error). */
    private static boolean readyPending(Owner o) throws SQLException {
        return LocalStore.queue().stream().anyMatch(q -> q.userId() == o.userId() && q.state().equals("pending") && !notBefore.containsKey(q.code()));
    }

    // ================= ANTREAN UNTUK TAMPILAN =================

    public static List<QueueItem> items() {
        try {
            return LocalStore.queue();
        } catch (SQLException e) {
            System.err.println("Antrean tidak bisa dibaca: " + e.getMessage());
            return List.of();
        }
    }

    public static boolean isMine(QueueItem q) {
        Owner o = owner;
        return o != null && o.userId() == q.userId();
    }

    /** Buang dari komputer ini. false bila keadaannya sudah berubah (misalnya baru saja terkirim). */
    public static boolean remove(QueueItem q) throws ApiException {
        try {
            // Lewat thread pengirim, supaya tidak menghapus yang sedang dikirim
            boolean removed = WORKER.submit(() -> LocalStore.deleteIf(q)).get();
            changed();
            return removed;
        } catch (Exception e) {
            throw new ApiException(Kind.REJECTED, 0, "Tidak bisa dihapus: " + e.getMessage());
        }
    }

    // ================= DATA TERAKHIR =================

    /** Data dari server, atau dari komputer ini bila offline (cachedAt = waktu datanya diambil). */
    public record Snapshot(Map<String, JsonNode> data, Instant cachedAt) {
        public boolean offline() { return cachedAt != null; }
        public JsonNode get(String path) { return data.get(path); }
    }

    public static Snapshot read(List<String> paths, boolean force) throws ApiException {
        ApiException reason = null;
        if (force || ApiClient.status() != ApiClient.Status.OFFLINE) {
            try {
                // Server tanpa database memberi data contoh, jadi pastikan dulu databasenya hidup
                ApiClient.ping();
                Map<String, JsonNode> data = new LinkedHashMap<>();
                for (String p : paths) data.put(p, fetch(null, p));
                return new Snapshot(data, null); // stok server sudah pasti; antrean tidak ikut dihitung
            } catch (ApiException e) {
                if (e.getStatus() == 403 || e.getStatus() == 404) throw e;
                if (e.getStatus() == 401) explain(e);
                reason = e;
            }
        }
        try {
            Map<String, JsonNode> data = new LinkedHashMap<>();
            Instant oldest = Instant.now();
            for (String p : paths) {
                LocalStore.Cached c = LocalStore.cached(p);
                if (c == null) {
                    throw new ApiException(Kind.UNREACHABLE, 0, "Server terputus, dan komputer ini belum punya data tersimpan. Hubungkan ke server sekali dulu.");
                }
                data.put(p, c.data());
                if (c.fetchedAt().isBefore(oldest)) oldest = c.fetchedAt();
            }
            return withQueue(new Snapshot(data, oldest));
        } catch (SQLException e) {
            throw reason != null ? reason : new ApiException(Kind.REJECTED, 0, "Data di komputer ini tidak bisa dibaca: " + e.getMessage());
        }
    }

    private static JsonNode fetch(ApiClient.Account account, String path) throws ApiException {
        JsonNode data = (account == null ? ApiClient.get(path) : ApiClient.get(account, path)).path("data");
        try {
            LocalStore.saveCache(path, data);
        } catch (SQLException e) {
            System.err.println("Data terakhir tidak tersimpan: " + e.getMessage());
        }
        return data;
    }

    private static void refreshCache(Owner o) throws ApiException {
        for (String path : CACHED) {
            if (owner != o) return;
            try {
                fetch(o.account(), path);
            } catch (ApiException e) {
                if (e.getStatus() != 403) throw e; // tanpa izin untuk yang satu ini, lanjut ke berikutnya
            }
        }
        refreshedAt = Instant.now();
        changed();
    }

    /** Saat offline, stok terakhir disesuaikan dengan transaksi yang masih menunggu di komputer ini. */
    private static Snapshot withQueue(Snapshot s) throws SQLException {
        JsonNode assets = s.get("/assets");
        if (assets == null) return s;
        Map<Integer, String> places = new HashMap<>();
        Integer office = null;
        LocalStore.Cached cached = LocalStore.cached("/locations");
        if (cached != null) {
            for (JsonNode l : cached.data()) {
                places.put(l.path("location_id").asInt(), l.path("name").asText());
                if (l.path("is_office").asInt() == 1) office = l.path("location_id").asInt();
            }
        }
        Map<Integer, ObjectNode> byId = new HashMap<>();
        for (JsonNode a : assets) byId.put(a.path("asset_id").asInt(), (ObjectNode) a);
        for (QueueItem q : items()) {
            if (!q.waiting()) continue;
            JsonNode p = q.payload();
            boolean in = q.type().equals("inbound");
            for (JsonNode i : p.path("items")) {
                ObjectNode a = byId.get(i.path("asset_id").asInt());
                if (a == null) continue;
                int amount = i.path("quantity").asInt();
                // Catatan dari versi lama tidak menyebut lokasinya: server memakai lokasi utama barang, atau kantor
                Integer home = places.containsKey(a.path("location_id").asInt()) ? (Integer) a.path("location_id").asInt() : office;
                JsonNode from = p.path(in ? "location_id" : "origin_location_id");
                move(a, from.isNumber() ? (Integer) from.asInt() : home, in ? amount : -amount, places);
                if (!in && p.path("location_id").isNumber()) move(a, p.path("location_id").asInt(), amount, places);
            }
        }
        return s;
    }

    /** Ubah total dan rincian stok satu barang. */
    private static void move(ObjectNode asset, Integer locationId, int change, Map<Integer, String> places) {
        asset.put("quantity", asset.path("quantity").asInt() + change);
        if (locationId == null || !asset.has("stocks")) return;
        for (JsonNode s : asset.path("stocks")) {
            if (s.path("location_id").asInt() != locationId) continue;
            ((ObjectNode) s).put("quantity", s.path("quantity").asInt() + change);
            return;
        }
        asset.withArray("stocks").addObject().put("location_id", locationId).put("name", places.getOrDefault(locationId, "lokasi lain")).put("quantity", change);
    }

    /** Ringkasan untuk bilah atas: menunggu dan perlu dilihat, hanya milik akun ini. */
    public static Map<Boolean, Long> counts() {
        return items().stream().filter(Sync::isMine).collect(Collectors.partitioningBy(QueueItem::waiting, Collectors.counting()));
    }
}
