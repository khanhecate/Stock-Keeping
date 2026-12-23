package com.inventory.dao;

import com.inventory.config.DBConnection;
import com.inventory.model.AccessRole;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Akses ke tabel access_roles (hak akses per divisi). Izin disimpan sebagai array JSON. */
public class AccessRoleDAO {

    private final Connection conn;

    public AccessRoleDAO() {
        this.conn = DBConnection.getConnection();
    }

    public List<AccessRole> getAll() {
        List<AccessRole> list = new ArrayList<>();
        String sql = "SELECT a.*, COUNT(u.user_id) AS user_count FROM access_roles a "
                + "LEFT JOIN users u ON u.access_id = a.access_id AND u.is_active = 1 "
                + "WHERE a.is_deleted = 0 GROUP BY a.access_id ORDER BY a.access_id";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ResultSet rs = ps.executeQuery();
            while (rs.next()) {
                list.add(map(rs));
            }
        } catch (SQLException e) {
            System.err.println("Error Get Access Roles: " + e.getMessage());
        }
        return list;
    }

    /** Daftar izin milik satu divisi, atau kosong jika divisinya tidak ada. Gangguan database dilempar, bukan dianggap tanpa izin. */
    public List<String> requirePermissionsOf(Integer accessId) throws SQLException {
        if (conn == null) throw new SQLException("Koneksi ke database gagal");
        if (accessId == null) return new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT permissions FROM access_roles WHERE access_id = ? AND is_deleted = 0")) {
            ps.setInt(1, accessId);
            ResultSet rs = ps.executeQuery();
            return rs.next() ? parse(rs.getString("permissions")) : new ArrayList<>();
        }
    }

    public boolean insert(AccessRole role) {
        String sql = "INSERT INTO access_roles (divisi, level, permissions, is_deleted) VALUES (?, ?, ?, 0)";
        try (PreparedStatement ps = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, role.getDivisi());
            ps.setString(2, role.getLevel());
            ps.setString(3, toJson(role.getPermissions()));
            ps.executeUpdate();
            ResultSet keys = ps.getGeneratedKeys();
            if (keys.next()) role.setAccessId(keys.getInt(1));
            return true;
        } catch (SQLException e) {
            System.err.println("Error Insert Access Role: " + e.getMessage());
            return false;
        }
    }

    public boolean update(AccessRole role) {
        String sql = "UPDATE access_roles SET divisi = ?, level = ?, permissions = ? WHERE access_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, role.getDivisi());
            ps.setString(2, role.getLevel());
            ps.setString(3, toJson(role.getPermissions()));
            ps.setInt(4, role.getAccessId());
            return ps.executeUpdate() > 0;
        } catch (SQLException e) {
            System.err.println("Error Update Access Role: " + e.getMessage());
            return false;
        }
    }

    /** Hapus lunak (is_deleted = 1). Ditolak jika masih ada user aktif di divisi ini. */
    public boolean delete(int accessId) {
        try (PreparedStatement ps = conn.prepareStatement("UPDATE access_roles SET is_deleted = 1 WHERE access_id = ?")) {
            ps.setInt(1, accessId);
            return ps.executeUpdate() > 0;
        } catch (SQLException e) {
            System.err.println("Error Delete Access Role: " + e.getMessage());
            return false;
        }
    }

    private AccessRole map(ResultSet rs) throws SQLException {
        AccessRole r = new AccessRole();
        r.setAccessId(rs.getInt("access_id"));
        r.setDivisi(rs.getString("divisi"));
        r.setLevel(rs.getString("level"));
        r.setPermissions(parse(rs.getString("permissions")));
        r.setUserCount(rs.getInt("user_count"));
        return r;
    }

    private static final Pattern STRING = Pattern.compile("\"([^\"]+)\"");

    /** Membaca array JSON sederhana berisi string, mis. ["a","b"]. */
    static List<String> parse(String json) {
        List<String> out = new ArrayList<>();
        if (json == null) return out;
        Matcher m = STRING.matcher(json);
        while (m.find()) out.add(m.group(1));
        return out;
    }

    static String toJson(List<String> perms) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < perms.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(perms.get(i).replace("\"", "")).append('"');
        }
        return sb.append(']').toString();
    }
}
