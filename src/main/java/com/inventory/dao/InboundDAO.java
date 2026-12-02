package com.inventory.dao;

import com.inventory.config.DBConnection;
import com.inventory.model.Inbound;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

public class InboundDAO {

    private final Connection conn;

    public InboundDAO() {
        this.conn = DBConnection.getConnection();
    }

    public List<Inbound> getAll() {
        return search("");
    }

    public List<Inbound> search(String keyword) {
        List<Inbound> list = new ArrayList<>();
        String sql = "SELECT i.*, a.name AS asset_name, a.barcode_code, s.name AS supplier_name "
                + "FROM inbounds i JOIN assets a ON i.asset_id = a.asset_id "
                + "LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id "
                + "WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR s.name LIKE ? OR i.doc_number LIKE ? "
                + "ORDER BY i.inbound_date DESC, i.inbound_id DESC";
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            String q = "%" + keyword + "%";
            for (int i = 1; i <= 4; i++) ps.setString(i, q);
            ResultSet rs = ps.executeQuery();
            while (rs.next()) {
                Inbound in = new Inbound();
                in.setInboundId(rs.getInt("inbound_id"));
                in.setAssetId(rs.getInt("asset_id"));
                in.setAssetName(rs.getString("asset_name"));
                in.setBarcodeCode(rs.getString("barcode_code"));
                int sup = rs.getInt("supplier_id");
                in.setSupplierId(rs.wasNull() ? null : sup);
                in.setSupplierName(rs.getString("supplier_name") != null ? rs.getString("supplier_name") : "-");
                in.setQuantity(rs.getInt("quantity"));
                in.setInboundDate(rs.getString("inbound_date"));
                in.setDocNumber(rs.getString("doc_number") != null ? rs.getString("doc_number") : "-");
                in.setNotes(rs.getString("notes") != null ? rs.getString("notes") : "-");
                in.setReceivedBy(rs.getString("received_by") != null ? rs.getString("received_by") : "-");
                list.add(in);
            }
        } catch (SQLException e) {
            System.err.println("Error Search Inbound: " + e.getMessage());
        }
        return list;
    }

    /**
     * Simpan penerimaan dan tambah stok dalam satu transaksi: keduanya berhasil atau keduanya dibatalkan.
     * Status "Habis" kembali menjadi "Tersedia".
     */
    public boolean insert(Inbound in) {
        try {
            conn.setAutoCommit(false);

            String status;
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT status FROM assets WHERE asset_id = ? AND is_deleted = 0 FOR UPDATE")) {
                ps.setInt(1, in.getAssetId());
                ResultSet rs = ps.executeQuery();
                if (!rs.next()) {
                    conn.rollback();
                    return false;
                }
                status = rs.getString("status");
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO inbounds (asset_id, supplier_id, quantity, inbound_date, doc_number, notes, received_by) "
                    + "VALUES (?, ?, ?, ?, ?, ?, ?)", Statement.RETURN_GENERATED_KEYS)) {
                ps.setInt(1, in.getAssetId());
                if (in.getSupplierId() == null) ps.setNull(2, java.sql.Types.INTEGER); else ps.setInt(2, in.getSupplierId());
                ps.setInt(3, in.getQuantity());
                ps.setString(4, in.getInboundDate());
                ps.setString(5, blankToNull(in.getDocNumber()));
                ps.setString(6, blankToNull(in.getNotes()));
                ps.setString(7, blankToNull(in.getReceivedBy()));
                ps.executeUpdate();
            }

            String newStatus = "Habis".equalsIgnoreCase(status) ? "Tersedia" : status;
            try (PreparedStatement ps = conn.prepareStatement(
                    "UPDATE assets SET quantity = quantity + ?, status = ? WHERE asset_id = ?")) {
                ps.setInt(1, in.getQuantity());
                ps.setString(2, newStatus);
                ps.setInt(3, in.getAssetId());
                ps.executeUpdate();
            }

            conn.commit();
            return true;
        } catch (SQLException e) {
            System.err.println("Error Insert Inbound: " + e.getMessage());
            try { conn.rollback(); } catch (SQLException ignored) { }
            return false;
        } finally {
            try { conn.setAutoCommit(true); } catch (SQLException ignored) { }
        }
    }

    private static String blankToNull(String s) {
        return s == null || s.trim().isEmpty() || "-".equals(s) ? null : s.trim();
    }
}
