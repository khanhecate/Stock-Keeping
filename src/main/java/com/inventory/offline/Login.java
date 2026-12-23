package com.inventory.offline;

import com.inventory.config.DBConnection;
import com.inventory.dao.AccessRoleDAO;
import com.inventory.dao.UserDAO;
import com.inventory.model.User;
import com.inventory.util.PasswordUtil;
import com.inventory.util.PermissionKeys;
import com.inventory.util.Session;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;

/**
 * Login Desktop. Database selalu didahulukan; akun yang tersimpan di komputer ini hanya dipakai
 * bila database benar-benar tidak terjangkau, paling lama 3 hari sejak terakhir diverifikasi.
 */
public final class Login {

    private static final Duration VALID_FOR = Duration.ofDays(3);
    private static final Duration CLOCK_TOLERANCE = Duration.ofMinutes(5);
    private static final int MAX_FAILURES = 5;
    private static final Duration LOCK = Duration.ofMinutes(5);

    /** Login ditolak; pesannya siap ditampilkan. */
    public static final class Refused extends Exception {
        Refused(String message) { super(message); }
    }

    public record Result(User user, Set<String> permissions, boolean offline) { }

    /** Akun yang tersimpan di komputer ini. Password hanya berupa hash. */
    record Account(User user, Set<String> permissions, String hash, Instant verifiedAt, Instant lastSeen, int failures, Instant lockedUntil) { }

    private static final String WRONG = "Username atau Password salah!";

    private Login() { }

    /** Bisa memakan beberapa detik; jangan dipanggil dari thread tampilan. */
    public static Result login(String username, String password) throws Refused {
        if (DBConnection.reachable()) {
            try {
                DBConnection.open().close();
                return online(username, password);
            } catch (SQLException e) {
                // Pengaturannya yang salah, bukan databasenya yang mati
                String rejected = DBConnection.rejection(e);
                if (rejected != null) throw new Refused(rejected + " Perbaiki di Pengaturan server.");
                System.err.println("Login online gagal: " + e.getMessage());
            }
        }
        return offline(username, password);
    }

    private static Result online(String username, String password) throws SQLException, Refused {
        User user = new UserDAO().authenticate(username, password);
        if (user == null) {
            forgetIfStale(username, password);
            throw new Refused(WRONG);
        }
        // Administrator / IT memegang semua izin; user lain mengikuti centang divisinya
        Set<String> perms = new HashSet<>(Session.isSuperAdmin(user) ? PermissionKeys.allKeys() : new AccessRoleDAO().requirePermissionsOf(user.getAccessId()));
        remember(user, perms, password);
        return new Result(user, perms, false);
    }

    /** Password yang dulu benar sekarang ditolak database: akunnya dinonaktifkan atau passwordnya diganti. */
    private static void forgetIfStale(String username, String password) {
        try {
            Account a = LocalStore.account(username);
            if (a != null && PasswordUtil.verify(password, a.hash())) LocalStore.deleteAccount(a.user().getUserId());
        } catch (SQLException e) {
            System.err.println("Akun lokal tidak terhapus: " + e.getMessage());
        }
    }

    private static void remember(User user, Set<String> perms, String password) {
        try {
            LocalStore.saveAccount(user, perms, PasswordUtil.hash(password), Instant.now());
        } catch (SQLException e) {
            // Login online tetap jalan; hanya login offline yang belum tersedia
            System.err.println("Akun untuk login offline tidak tersimpan: " + e.getMessage());
        }
    }

    private static Result offline(String username, String password) throws Refused {
        try {
            Account a = LocalStore.account(username);
            if (a == null) {
                throw new Refused("Database tidak terhubung. Akun ini belum pernah login saat terhubung di komputer ini.");
            }
            int id = a.user().getUserId();
            Instant now = Instant.now();
            // Kunci yang jauh di masa depan berarti jamnya berubah, bukan kunci yang sah
            if (a.lockedUntil().isAfter(now) && a.lockedUntil().isBefore(now.plus(LOCK).plusSeconds(1))) {
                throw new Refused("Terlalu banyak percobaan gagal. Coba lagi dalam " + LOCK.toMinutes() + " menit.");
            }
            if (!PasswordUtil.verify(password, a.hash())) {
                int n = a.failures() + 1;
                boolean lock = n >= MAX_FAILURES;
                LocalStore.accountFailure(id, lock ? 0 : n, lock ? now.plus(LOCK) : Instant.EPOCH);
                throw new Refused(WRONG);
            }
            if (now.isBefore(a.lastSeen().minus(CLOCK_TOLERANCE))) {
                throw new Refused("Jam komputer ini lebih lambat dari pemakaian terakhir. Betulkan jamnya, atau hubungkan ke database.");
            }
            if (now.isAfter(a.verifiedAt().plus(VALID_FOR))) {
                throw new Refused("Login offline hanya berlaku " + VALID_FOR.toDays() + " hari. Hubungkan ke database, lalu login lagi. Transaksi yang belum terkirim tetap aman.");
            }
            LocalStore.accountFailure(id, 0, Instant.EPOCH);
            LocalStore.seen(id, now);
            return new Result(a.user(), a.permissions(), true);
        } catch (SQLException e) {
            throw new Refused("Database tidak terhubung, dan penyimpanan di komputer ini tidak bisa dibaca.");
        }
    }

    /**
     * Periksa ulang sesi offline ke database. Halaman yang langsung ke database tidak lewat pemeriksaan server Web,
     * jadi izin yang tersimpan tidak boleh dipakai di sana sebelum ini berhasil.
     */
    public static Result reverify(String username, String password) throws Refused, SQLException {
        return online(username, password);
    }

    /** Pengaturan server diganti ke server lain. */
    public static void serverChanged() {
        try {
            LocalStore.forgetServer();
        } catch (SQLException e) {
            System.err.println("Data server lama tidak terhapus: " + e.getMessage());
        }
    }

    /** Setelah pengguna mengganti passwordnya sendiri. */
    public static void passwordChanged(String password) {
        if (Session.getUser() != null && !Session.isOffline()) remember(Session.getUser(), Session.getPermissions(), password);
    }
}
