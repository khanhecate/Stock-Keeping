package com.inventory.util;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Kunci izin modul yang ada di Desktop (penamaan sama dengan accessController.js di Web).
 * Peminjaman, booking, dan ruang rapat hanya ada di Web.
 */
public final class PermissionKeys {

    public static final class Item {
        public final String key;
        public final String label;
        Item(String key, String label) { this.key = key; this.label = label; }
    }

    /** Kelompok menu (judul) dan modul di dalamnya, urut tampil. */
    public static final Map<String, List<Item>> GROUPS = new LinkedHashMap<>();

    static {
        add("Ringkasan", "menu_dashboard", "Dashboard");
        add("Master Data", "sub_asset", "Data Aset (Barang)");
        add("Master Data", "sub_category", "Kategori Barang");
        add("Master Data", "sub_location", "Lokasi Penyimpanan");
        add("Master Data", "sub_status", "Status Inventaris");
        add("Master Data", "sub_supplier", "Supplier / Vendor");
        add("Operasional & Transaksi", "sub_inbound", "Barang Masuk (Penerimaan)");
        add("Operasional & Transaksi", "sub_outbound", "Barang Keluar (Habis Pakai)");
        add("Operasional & Transaksi", "sub_stock_opname", "Stock Opname");
        add("Laporan & Cetak", "sub_report_history", "Log Sirkulasi Aset");
        add("Akses & Pengguna", "sub_user_list", "List User");
        add("Akses & Pengguna", "sub_access_list", "List Akses Divisi");
    }

    private PermissionKeys() { }

    private static void add(String group, String key, String label) {
        GROUPS.computeIfAbsent(group, g -> new ArrayList<>()).add(new Item(key, label));
    }

    public static List<String> allKeys() {
        List<String> keys = new ArrayList<>();
        GROUPS.values().forEach(items -> items.forEach(i -> keys.add(i.key)));
        return keys;
    }
}
