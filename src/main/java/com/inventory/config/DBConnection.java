package com.inventory.config;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Properties;

/** Koneksi ke database memakai {@link ServerSettings}. */
public class DBConnection {

    /** Cek cepat apakah server database bisa dihubungi. Jangan dipanggil dari thread tampilan. */
    public static boolean reachable() { return reachable(ServerSettings.current()); }

    private static boolean reachable(ServerSettings s) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(s.host(), s.port()), 2000);
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** Koneksi baru; kegagalannya dilempar supaya penyebabnya bisa dijelaskan. */
    public static Connection open() throws SQLException { return open(ServerSettings.current(), 0); }

    private static Connection open(ServerSettings s, int socketTimeout) throws SQLException {
        Properties login = new Properties();
        login.setProperty("user", s.user());
        login.setProperty("password", s.password() == null ? "" : s.password());
        login.setProperty("connectTimeout", "4000");
        if (socketTimeout > 0) login.setProperty("socketTimeout", String.valueOf(socketTimeout));
        return DriverManager.getConnection("jdbc:mysql://" + s.host() + ":" + s.port() + "/" + s.database(), login);
    }

    /** Koneksi baru, atau null bila gagal (dipanggil juga dari latar belakang, jadi tidak dibagi). */
    public static Connection getConnection() {
        try {
            Connection koneksi = open();
            System.out.println("Berhasil Koneksi Ke Database");
            return koneksi;
        } catch (SQLException ex) {
            System.out.println("Gagal Koneksi Ke Database: " + ex.getMessage());
            return null;
        }
    }

    /** Coba pengaturan ini sampai ke tabel aplikasinya. null = siap dipakai, selain itu penjelasannya. */
    public static String check(ServerSettings s) {
        if (!reachable(s)) {
            return "Database di " + s.host() + ":" + s.port() + " tidak bisa dihubungi. Periksa alamat dan port, dan pastikan MariaDB menyala.";
        }
        try (Connection c = open(s, 8000); Statement st = c.createStatement()) {
            st.executeQuery("SELECT u.user_id, a.permissions FROM users u LEFT JOIN access_roles a ON a.access_id = u.access_id LIMIT 1").close();
            return null;
        } catch (SQLException e) {
            String known = rejection(e);
            return known != null ? known : "Database menjawab tapi tidak bisa dipakai: " + e.getMessage().lines().findFirst().orElse("tanpa keterangan");
        }
    }

    /** Penjelasan bila database menyala tapi menolak pengaturan ini; null untuk gangguan koneksi biasa. */
    public static String rejection(SQLException e) {
        return switch (e.getErrorCode()) {
            case 1045, 1698 -> "Username atau password database ditolak.";
            case 1044 -> "User database ini tidak punya hak ke database tersebut.";
            case 1049 -> "Nama database tidak ditemukan di server.";
            case 1130 -> "Server database tidak mengizinkan koneksi dari komputer ini.";
            case 1146, 1109, 1054, 1142 -> "Databasenya terhubung, tapi tabel StockKeeping tidak ada atau tidak boleh dibaca. Periksa nama database.";
            default -> null;
        };
    }

    public static void main(String[] args) {
        getConnection();
    }
}
