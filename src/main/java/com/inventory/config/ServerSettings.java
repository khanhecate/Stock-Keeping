package com.inventory.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Alamat database dan server Web, diisi dari layar login dan disimpan di komputer ini.
 * Password dienkripsi (AES-GCM) dan tidak pernah ditampilkan lagi. Kuncinya ada di komputer yang sama, jadi enkripsi
 * mencegah password terbaca begitu saja, bukan melindungi dari orang yang menguasai akun komputernya.
 * Yang tersimpan didahulukan; environment DB_* dan WEB_URL hanya cadangan.
 */
public record ServerSettings(String host, int port, String database, String user, String password, String webUrl) {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int IV_BYTES = 12, TAG_BITS = 128;

    private static ServerSettings current;
    private static boolean saved;

    /** Tanpa password, supaya tidak ikut tertulis di log. */
    @Override public String toString() { return user + "@" + host + ":" + port + "/" + database; }

    /** Pengaturan yang dipakai sekarang. Password null berarti belum diisi atau tidak bisa dibaca lagi. */
    public static synchronized ServerSettings current() {
        if (current == null) load();
        return current;
    }

    public static synchronized boolean isSaved() {
        current();
        return saved;
    }

    /** false = layar login harus meminta pengaturan dulu. */
    public static boolean isReady() { return current().password != null; }

    /** Tujuan lain: password lama tidak boleh dikirim ke sana. */
    public boolean sameLogin(ServerSettings o) { return host.equalsIgnoreCase(o.host) && port == o.port && user.equals(o.user); }

    /** Server lain: data yang tersimpan di komputer ini bukan miliknya. */
    public boolean sameServer(ServerSettings o) {
        return host.equalsIgnoreCase(o.host) && port == o.port && database.equals(o.database) && webUrl.equalsIgnoreCase(o.webUrl);
    }

    /** Pesan kesalahan isian, atau null bila benar. Alamat dan nama database masuk ke URL JDBC, jadi karakternya dibatasi. */
    public static String invalid(String host, String port, String database, String user, String webUrl) {
        if (!host.matches("[A-Za-z0-9._-]+")) return "Alamat database diisi nama komputer atau IP saja, misalnya 192.168.1.10.";
        if (!port.matches("\\d{1,5}") || Integer.parseInt(port) < 1 || Integer.parseInt(port) > 65535) return "Port diisi angka 1 sampai 65535.";
        if (!database.matches("[A-Za-z0-9_$-]+")) return "Nama database hanya boleh huruf, angka, garis bawah, dan tanda hubung.";
        if (user.isEmpty()) return "Username database wajib diisi.";
        try {
            URI u = URI.create(webUrl);
            if (u.getHost() != null && u.getScheme() != null && u.getScheme().matches("(?i)https?") && u.getUserInfo() == null) return null;
        } catch (IllegalArgumentException e) {
            // pesan di bawah
        }
        return "Alamat server Web harus seperti http://192.168.1.10:3000.";
    }

    // ================= FILE =================

    /** Folder data aplikasi di komputer ini. Bisa diganti lewat environment STOCKKEEPING_DATA_DIR. */
    public static Path folder() {
        String custom = System.getenv("STOCKKEEPING_DATA_DIR");
        if (custom != null && !custom.isBlank()) return Path.of(custom.trim());
        String home = System.getProperty("user.home"), os = System.getProperty("os.name").toLowerCase();
        if (os.contains("mac")) return Path.of(home, "Library", "Application Support", "StockKeeping");
        String appData = System.getenv("APPDATA");
        if (os.contains("win") && appData != null) return Path.of(appData, "StockKeeping");
        return Path.of(home, ".local", "share", "StockKeeping");
    }

    /** Hanya pemilik komputer yang boleh membaca (Windows memakai izin folder pengguna). */
    public static void ownerOnly(Path file) throws IOException {
        if (Files.getFileStore(file).supportsFileAttributeView("posix")) {
            Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rw-------"));
        }
    }

    public static synchronized void save(ServerSettings s) throws IOException {
        try {
            ObjectNode n = JSON.createObjectNode().put("host", s.host).put("port", s.port).put("database", s.database)
                    .put("user", s.user).put("password", encrypt(s.password)).put("webUrl", s.webUrl);
            write(folder().resolve("server.json"), JSON.writerWithDefaultPrettyPrinter().writeValueAsBytes(n));
        } catch (GeneralSecurityException e) {
            throw new IOException("Password tidak bisa dienkripsi", e);
        }
        current = s;
        saved = true;
    }

    private static void load() {
        saved = false;
        Path file = folder().resolve("server.json");
        if (Files.exists(file)) {
            try {
                JsonNode n = JSON.readTree(Files.readAllBytes(file));
                String host = n.path("host").asText(), port = n.path("port").asText(), db = n.path("database").asText(),
                        user = n.path("user").asText(), web = n.path("webUrl").asText();
                if (invalid(host, port, db, user, web) == null) {
                    current = new ServerSettings(host, Integer.parseInt(port), db, user, decrypt(n.path("password").asText()), web);
                    saved = true;
                    return;
                }
                System.err.println("Pengaturan server rusak, perlu diisi ulang.");
            } catch (IOException e) {
                System.err.println("Pengaturan server tidak bisa dibaca, perlu diisi ulang.");
            }
        }
        String port = env("DB_PORT", "3306");
        current = new ServerSettings(env("DB_HOST", "127.0.0.1"), port.matches("\\d{1,5}") ? Integer.parseInt(port) : 3306,
                env("DB_NAME", "inventory_db"), env("DB_USER", ""), env("DB_PASSWORD", null), env("WEB_URL", "http://127.0.0.1:3000"));
    }

    private static String env(String key, String def) {
        String v = System.getenv(key);
        return v == null || v.isBlank() ? def : v;
    }

    private static void write(Path file, byte[] content) throws IOException {
        Files.createDirectories(file.getParent());
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        Files.deleteIfExists(tmp);
        Files.createFile(tmp);
        ownerOnly(tmp); // sebelum isinya ditulis
        Files.write(tmp, content);
        Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    }

    // ================= ENKRIPSI =================

    private static String encrypt(String plain) throws GeneralSecurityException, IOException {
        Path file = folder().resolve("server.key");
        byte[] key = Files.exists(file) ? Files.readAllBytes(file) : new byte[0], iv = new byte[IV_BYTES];
        SecureRandom random = new SecureRandom();
        if (key.length != 32) {
            key = new byte[32];
            random.nextBytes(key);
            write(file, key);
        }
        random.nextBytes(iv);
        byte[] sealed = cipher(Cipher.ENCRYPT_MODE, key, iv).doFinal(plain.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(iv) + "." + Base64.getEncoder().encodeToString(sealed);
    }

    /** null bila kunci atau isinya rusak: password perlu diisi ulang. */
    private static String decrypt(String stored) {
        try {
            String[] parts = stored.split("\\.");
            byte[] key = Files.readAllBytes(folder().resolve("server.key"));
            return new String(cipher(Cipher.DECRYPT_MODE, key, Base64.getDecoder().decode(parts[0]))
                    .doFinal(Base64.getDecoder().decode(parts[1])), StandardCharsets.UTF_8);
        } catch (IOException | GeneralSecurityException | RuntimeException e) {
            System.err.println("Password database tidak bisa dibaca, perlu diisi ulang.");
            return null;
        }
    }

    private static Cipher cipher(int mode, byte[] key, byte[] iv) throws GeneralSecurityException {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(TAG_BITS, iv));
        return c;
    }
}
