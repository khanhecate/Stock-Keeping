package com.inventory.offline;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.inventory.config.ServerSettings;
import com.inventory.model.User;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Penyimpanan di komputer ini (SQLite): data terakhir dari server dan transaksi yang belum terkirim.
 * Password asli tidak pernah disimpan; akun untuk login offline hanya menyimpan hash-nya. Foldernya bisa diganti lewat environment STOCKKEEPING_DATA_DIR.
 */
final class LocalStore {

    record Cached(JsonNode data, Instant fetchedAt) { }

    private static final ObjectMapper JSON = new ObjectMapper();
    private static Connection conn;

    private LocalStore() { }

    private static Connection open() throws SQLException {
        if (conn != null) return conn;
        Path folder = ServerSettings.folder(), file = folder.resolve("offline.db");
        try {
            Files.createDirectories(folder);
            if (!Files.exists(file)) Files.createFile(file);
            ServerSettings.ownerOnly(file);
        } catch (IOException e) {
            throw new SQLException("Folder " + folder + " tidak bisa dipakai", e);
        }
        Connection c = DriverManager.getConnection("jdbc:sqlite:" + file);
        try (Statement st = c.createStatement()) {
            st.execute("PRAGMA busy_timeout = 5000");
            st.execute("CREATE TABLE IF NOT EXISTS cache (path TEXT PRIMARY KEY, json TEXT NOT NULL, fetched_at TEXT NOT NULL)");
            st.execute("CREATE TABLE IF NOT EXISTS queue (client_code TEXT PRIMARY KEY, user_id INTEGER NOT NULL, username TEXT NOT NULL,"
                    + " type TEXT NOT NULL, payload TEXT NOT NULL, display TEXT NOT NULL, recorded_at TEXT NOT NULL,"
                    + " state TEXT NOT NULL, attempted INTEGER NOT NULL DEFAULT 0, message TEXT)");
            st.execute("CREATE TABLE IF NOT EXISTS accounts (user_id INTEGER PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE, name TEXT, role TEXT,"
                    + " access_id INTEGER, divisi TEXT, level TEXT, permissions TEXT NOT NULL, hash TEXT NOT NULL, verified_at TEXT NOT NULL, last_seen TEXT NOT NULL,"
                    + " failures INTEGER NOT NULL DEFAULT 0, locked_until TEXT NOT NULL)");
        } catch (SQLException e) {
            c.close();
            throw e;
        }
        conn = c;
        return c;
    }

    private static int update(String sql, Object... params) throws SQLException {
        try (PreparedStatement ps = open().prepareStatement(sql)) {
            for (int i = 0; i < params.length; i++) ps.setObject(i + 1, params[i]);
            return ps.executeUpdate();
        }
    }

    // ================= DATA TERAKHIR =================

    static synchronized void saveCache(String path, JsonNode data) throws SQLException {
        update("INSERT INTO cache (path, json, fetched_at) VALUES (?, ?, ?) ON CONFLICT(path) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at",
                path, data.toString(), Instant.now().toString());
    }

    static synchronized Cached cached(String path) throws SQLException {
        try (PreparedStatement ps = open().prepareStatement("SELECT json, fetched_at FROM cache WHERE path = ?")) {
            ps.setString(1, path);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? new Cached(parse(rs.getString(1)), Instant.parse(rs.getString(2))) : null;
            }
        }
    }

    /** Pindah server: data terakhir dan akun milik server lama tidak berlaku. Antrean sengaja tidak disentuh. */
    static synchronized void forgetServer() throws SQLException {
        update("DELETE FROM cache");
        update("DELETE FROM accounts");
    }

    // ================= AKUN UNTUK LOGIN OFFLINE =================

    static synchronized void saveAccount(User u, Set<String> permissions, String hash, Instant now) throws SQLException {
        // Username bisa berpindah ke pengguna lain di server
        update("DELETE FROM accounts WHERE username = ? AND user_id <> ?", u.getUsername(), u.getUserId());
        update("INSERT OR REPLACE INTO accounts (user_id, username, name, role, access_id, divisi, level, permissions, hash, verified_at, last_seen, failures, locked_until)"
                + " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)", u.getUserId(), u.getUsername(), u.getName(), u.getRole(), u.getAccessId(), u.getDivisi(), u.getLevel(),
                String.join(",", permissions), hash, now.toString(), now.toString(), Instant.EPOCH.toString());
    }

    static synchronized Login.Account account(String username) throws SQLException {
        try (PreparedStatement ps = open().prepareStatement("SELECT * FROM accounts WHERE username = ?")) {
            ps.setString(1, username);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return null;
                User u = new User();
                u.setUserId(rs.getInt("user_id"));
                u.setUsername(rs.getString("username"));
                u.setName(rs.getString("name"));
                u.setRole(rs.getString("role"));
                int access = rs.getInt("access_id");
                u.setAccessId(rs.wasNull() ? null : access);
                u.setDivisi(rs.getString("divisi"));
                u.setLevel(rs.getString("level"));
                u.setActive(true);
                Set<String> perms = new HashSet<>(List.of(rs.getString("permissions").split(",")));
                perms.remove("");
                return new Login.Account(u, perms, rs.getString("hash"), Instant.parse(rs.getString("verified_at")),
                        Instant.parse(rs.getString("last_seen")), rs.getInt("failures"), Instant.parse(rs.getString("locked_until")));
            }
        }
    }

    static synchronized void deleteAccount(int userId) throws SQLException { update("DELETE FROM accounts WHERE user_id = ?", userId); }

    static synchronized void accountFailure(int userId, int failures, Instant lockedUntil) throws SQLException {
        update("UPDATE accounts SET failures = ?, locked_until = ? WHERE user_id = ?", failures, lockedUntil.toString(), userId);
    }

    /** Waktu pemakaian terakhir, untuk mengenali jam komputer yang dimundurkan. */
    static synchronized void seen(int userId, Instant now) throws SQLException {
        update("UPDATE accounts SET last_seen = ? WHERE user_id = ?", now.toString(), userId);
    }

    // ================= ANTREAN =================

    static synchronized void insert(QueueItem q) throws SQLException {
        update("INSERT INTO queue (client_code, user_id, username, type, payload, display, recorded_at, state, attempted) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)",
                q.code(), q.userId(), q.username(), q.type(), q.payload().toString(), q.display().toString(), q.recordedAt().toString(), q.state());
    }

    static synchronized void mark(String code, String state, boolean attempted, String message) throws SQLException {
        update("UPDATE queue SET state = ?, attempted = ?, message = ? WHERE client_code = ?", state, attempted ? 1 : 0, message, code);
    }

    /** Aplikasi tertutup di tengah pengiriman: hasilnya tidak diketahui, jadi dikirim lagi dengan kode yang sama. */
    static synchronized void resetSending() throws SQLException {
        update("UPDATE queue SET state = 'pending', attempted = 1 WHERE state = 'sending'");
    }

    static synchronized void delete(String code) throws SQLException {
        update("DELETE FROM queue WHERE client_code = ?", code);
    }

    /** Hapus hanya bila keadaannya belum berubah sejak dilihat pengguna. */
    static synchronized boolean deleteIf(QueueItem q) throws SQLException {
        return update("DELETE FROM queue WHERE client_code = ? AND state = ? AND attempted = ?", q.code(), q.state(), q.attempted() ? 1 : 0) == 1;
    }

    static synchronized List<QueueItem> queue() throws SQLException {
        List<QueueItem> list = new ArrayList<>();
        try (Statement st = open().createStatement(); ResultSet rs = st.executeQuery("SELECT * FROM queue ORDER BY recorded_at, rowid")) {
            while (rs.next()) {
                list.add(new QueueItem(rs.getString("client_code"), rs.getInt("user_id"), rs.getString("username"), rs.getString("type"),
                        parse(rs.getString("payload")), parse(rs.getString("display")), Instant.parse(rs.getString("recorded_at")),
                        rs.getString("state"), rs.getInt("attempted") == 1, rs.getString("message")));
            }
        }
        return list;
    }

    private static JsonNode parse(String json) throws SQLException {
        try {
            return JSON.readTree(json);
        } catch (IOException e) {
            throw new SQLException("Data lokal rusak", e);
        }
    }
}
