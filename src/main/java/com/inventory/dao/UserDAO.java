package com.inventory.dao;

import com.inventory.config.DBConnection;
import com.inventory.model.User;
import com.inventory.util.PasswordUtil;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;

public class UserDAO {
    private final Connection conn;

    public UserDAO() {
        this.conn = DBConnection.getConnection();
    }

    private static final String SELECT_USER =
            "SELECT u.*, IFNULL(a.divisi, u.divisi) AS divisi_eff, IFNULL(a.level, u.level) AS level_eff "
            + "FROM users u LEFT JOIN access_roles a ON u.access_id = a.access_id ";

    private User map(ResultSet rs) throws SQLException {
        User user = new User();
        user.setUserId(rs.getInt("user_id"));
        user.setUsername(rs.getString("username"));
        user.setPassword(rs.getString("password"));
        user.setName(rs.getString("name"));
        user.setRole(rs.getString("role"));
        user.setActive(rs.getBoolean("is_active"));
        int access = rs.getInt("access_id");
        user.setAccessId(rs.wasNull() ? null : access);
        user.setDivisi(rs.getString("divisi_eff"));
        user.setLevel(rs.getString("level_eff"));
        user.setCreatedAt(rs.getString("created_at"));
        return user;
    }

    /** Cek login. Password lama yang masih polos otomatis di-hash saat login berhasil. */
    public User login(String username, String password) {
        if (conn == null) {
            throw new RuntimeException("Koneksi ke database gagal. Pastikan MySQL sudah berjalan!");
        }
        try (PreparedStatement ps = conn.prepareStatement(SELECT_USER + "WHERE u.username = ? AND u.is_active = 1")) {
            ps.setString(1, username);
            ResultSet rs = ps.executeQuery();
            if (rs.next()) {
                User user = map(rs);
                if (PasswordUtil.verify(password, user.getPassword())) {
                    if (!PasswordUtil.isHashed(user.getPassword())) {
                        changePassword(user.getUserId(), password);
                    }
                    user.setPassword(null);
                    return user;
                }
            }
        } catch (SQLException e) {
            System.err.println("Error Login: " + e.getMessage());
        }
        return null;
    }

    public List<User> search(String keyword) {
        List<User> list = new ArrayList<>();
        String sql = SELECT_USER + "WHERE u.username LIKE ? OR u.name LIKE ? OR a.divisi LIKE ? OR u.divisi LIKE ? ORDER BY u.user_id";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            String q = "%" + keyword + "%";
            for (int i = 1; i <= 4; i++) ps.setString(i, q);
            ResultSet rs = ps.executeQuery();
            while (rs.next()) {
                User u = map(rs);
                u.setPassword(null);
                list.add(u);
            }
        } catch (SQLException e) {
            System.err.println("Error Search User: " + e.getMessage());
        }
        return list;
    }

    public boolean usernameExists(String username) {
        try (PreparedStatement ps = conn.prepareStatement("SELECT 1 FROM users WHERE username = ?")) {
            ps.setString(1, username);
            return ps.executeQuery().next();
        } catch (SQLException e) {
            System.err.println("Error Cek Username: " + e.getMessage());
            return true;
        }
    }

    /** Divisi dan level mengikuti access_roles yang dipilih. */
    public boolean insert(User user, String plainPassword, String divisi, String level) {
        String sql = "INSERT INTO users (username, password, name, access_id, divisi, level, role, is_active, created_at) "
                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, user.getUsername());
            ps.setString(2, PasswordUtil.hash(plainPassword));
            ps.setString(3, user.getName());
            if (user.getAccessId() == null) ps.setNull(4, java.sql.Types.INTEGER); else ps.setInt(4, user.getAccessId());
            ps.setString(5, divisi);
            ps.setString(6, level);
            ps.setString(7, level != null ? level : "Staff");
            ps.setBoolean(8, user.isActive());
            ps.executeUpdate();
            return true;
        } catch (SQLException e) {
            System.err.println("Error Insert User: " + e.getMessage());
            return false;
        }
    }

    /** Ubah data user. Password baru opsional (kosong = tidak diubah). */
    public boolean update(User user, String newPlainPassword, String divisi, String level) {
        String sql = "UPDATE users SET name = ?, access_id = ?, divisi = ?, level = ?, role = ?, is_active = ? WHERE user_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, user.getName());
            if (user.getAccessId() == null) ps.setNull(2, java.sql.Types.INTEGER); else ps.setInt(2, user.getAccessId());
            ps.setString(3, divisi);
            ps.setString(4, level);
            ps.setString(5, level != null ? level : "Staff");
            ps.setBoolean(6, user.isActive());
            ps.setInt(7, user.getUserId());
            ps.executeUpdate();
            if (newPlainPassword != null && !newPlainPassword.trim().isEmpty()) {
                return changePassword(user.getUserId(), newPlainPassword);
            }
            return true;
        } catch (SQLException e) {
            System.err.println("Error Update User: " + e.getMessage());
            return false;
        }
    }

    public boolean setActive(int userId, boolean active) {
        try (PreparedStatement ps = conn.prepareStatement("UPDATE users SET is_active = ? WHERE user_id = ?")) {
            ps.setBoolean(1, active);
            ps.setInt(2, userId);
            return ps.executeUpdate() > 0;
        } catch (SQLException e) {
            System.err.println("Error Set Active: " + e.getMessage());
            return false;
        }
    }

    public boolean changePassword(int userId, String newPlainPassword) {
        try (PreparedStatement ps = conn.prepareStatement("UPDATE users SET password = ? WHERE user_id = ?")) {
            ps.setString(1, PasswordUtil.hash(newPlainPassword));
            ps.setInt(2, userId);
            return ps.executeUpdate() > 0;
        } catch (SQLException e) {
            System.err.println("Error Ganti Password: " + e.getMessage());
            return false;
        }
    }

    /** Cek password saat ini milik seorang user (untuk fitur Ubah Password). */
    public boolean checkPassword(int userId, String plain) {
        try (PreparedStatement ps = conn.prepareStatement("SELECT password FROM users WHERE user_id = ?")) {
            ps.setInt(1, userId);
            ResultSet rs = ps.executeQuery();
            return rs.next() && PasswordUtil.verify(plain, rs.getString("password"));
        } catch (SQLException e) {
            System.err.println("Error Cek Password: " + e.getMessage());
            return false;
        }
    }
}
