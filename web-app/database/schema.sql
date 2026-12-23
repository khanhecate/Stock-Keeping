-- ==========================================================
-- Database Schema for Inventory & Room Management System
-- Database Name: inventory_db
-- Compatible with MySQL 5.7+ / MariaDB / MySQL 8.0+
-- ==========================================================

CREATE DATABASE IF NOT EXISTS inventory_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE inventory_db;

-- 1. Table: departments (Departemen / Divisi)
CREATE TABLE IF NOT EXISTS departments (
    department_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 1b. Table: access_roles (Hak akses per divisi, dipakai Web; Desktop memakai users.role)
CREATE TABLE IF NOT EXISTS access_roles (
    access_id INT AUTO_INCREMENT PRIMARY KEY,
    divisi VARCHAR(100) NOT NULL,
    level VARCHAR(50) NOT NULL DEFAULT 'Staff',
    permissions LONGTEXT,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
-- 2. Table: users
CREATE TABLE IF NOT EXISTS users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    name VARCHAR(100) NOT NULL,
    department_id INT DEFAULT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'Staff',
    access_id INT DEFAULT NULL,
    divisi VARCHAR(100) DEFAULT NULL,
    level VARCHAR(50) DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (department_id) REFERENCES departments(department_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- 2b. Table: user_signatures (tanda tangan untuk laporan)
CREATE TABLE IF NOT EXISTS user_signatures (
    user_id INT PRIMARY KEY,
    mime VARCHAR(20) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. Table: department_permissions (Hak Akses Menu per Departemen)
CREATE TABLE IF NOT EXISTS department_permissions (
    permission_id INT AUTO_INCREMENT PRIMARY KEY,
    department_id INT NOT NULL,
    menu_key VARCHAR(50) NOT NULL,
    can_view TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_dept_menu (department_id, menu_key),
    FOREIGN KEY (department_id) REFERENCES departments(department_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 4. Table: categories
CREATE TABLE IF NOT EXISTS categories (
    category_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    type VARCHAR(50) NOT NULL DEFAULT 'ASET', -- 'ASET', 'CONSUMABLE', atau 'DAGANGAN'
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 5. Table: locations
CREATE TABLE IF NOT EXISTS locations (
    location_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    address VARCHAR(255) DEFAULT NULL, -- alamat lengkap, dipakai di surat jalan
    is_office TINYINT(1) NOT NULL DEFAULT 0, -- 1 = Kantor (HO): alamatnya dari Pengaturan Aplikasi, tidak bisa dihapus
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 6. Table: statuses
CREATE TABLE IF NOT EXISTS statuses (
    status_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    description TEXT,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 7. Table: suppliers
CREATE TABLE IF NOT EXISTS suppliers (
    supplier_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    phone VARCHAR(50),
    email VARCHAR(100),
    address TEXT,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 8. Table: meeting_rooms
CREATE TABLE IF NOT EXISTS meeting_rooms (
    room_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255),
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 9. Table: assets
CREATE TABLE IF NOT EXISTS assets (
    asset_id INT AUTO_INCREMENT PRIMARY KEY,
    barcode_code VARCHAR(100) UNIQUE,
    name VARCHAR(150) NOT NULL,
    category_id INT NOT NULL,
    supplier_id INT,
    location_id INT, -- lokasi utama; stok sebenarnya per lokasi ada di asset_stocks
    specification TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'Tersedia',
    quantity INT NOT NULL DEFAULT 1, -- total semua lokasi, selalu sama dengan jumlah di asset_stocks
    unit VARCHAR(20) NOT NULL DEFAULT 'pcs',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    is_deleted TINYINT(1) NOT NULL DEFAULT 0,
    FOREIGN KEY (category_id) REFERENCES categories(category_id) ON DELETE RESTRICT,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id) ON DELETE SET NULL,
    FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- 9a. Table: asset_stocks (stok tiap barang di tiap lokasi)
CREATE TABLE IF NOT EXISTS asset_stocks (
    asset_id INT NOT NULL,
    location_id INT NOT NULL,
    quantity INT NOT NULL DEFAULT 0,
    PRIMARY KEY (asset_id, location_id),
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 9b. Table: asset_images (gambar barang)
CREATE TABLE IF NOT EXISTS asset_images (
    asset_id INT PRIMARY KEY,
    mime VARCHAR(20) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Pengaturan aplikasi (menu admin)
CREATE TABLE IF NOT EXISTS app_settings (
    setting_key VARCHAR(50) PRIMARY KEY,
    setting_value TEXT NOT NULL, -- JSON
    updated_by VARCHAR(100) DEFAULT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS app_logo (
    id TINYINT PRIMARY KEY, -- selalu 1
    mime VARCHAR(20) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 9d. Table: document_counters (urutan terakhir tiap deret nomor surat; series = nomor dengan # di tempat urutannya)
CREATE TABLE IF NOT EXISTS document_counters (
    doc_type VARCHAR(20) NOT NULL,
    series VARCHAR(100) NOT NULL,
    last_number INT NOT NULL,
    PRIMARY KEY (doc_type, series)
) ENGINE=InnoDB;

-- 9e. Table: opname_reports (nomor Berita Acara Stock Opname; periode yang sama selalu bernomor sama)
CREATE TABLE IF NOT EXISTS opname_reports (
    date_from DATE NOT NULL,
    date_to DATE NOT NULL,
    doc_number VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (date_from, date_to)
) ENGINE=InnoDB;

-- 10. Table: loans (Peminjaman Aset)
CREATE TABLE IF NOT EXISTS loans (
    loan_id INT AUTO_INCREMENT PRIMARY KEY,
    pic_name VARCHAR(100) NOT NULL,
    division VARCHAR(100) NOT NULL,
    asset_id INT NOT NULL,
    location_id INT DEFAULT NULL, -- lokasi asal stok yang dipinjam
    location_destination VARCHAR(150),
    loan_date DATE NOT NULL,
    return_date_estimate DATE,
    actual_return_date DATE,
    purpose TEXT,
    status VARCHAR(50) NOT NULL DEFAULT 'Dipinjam', -- 'Dipinjam' or 'Kembali'
    quantity INT NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11. Table: outbounds (Pengeluaran Barang / Mutasi)
CREATE TABLE IF NOT EXISTS outbounds (
    outbound_id INT AUTO_INCREMENT PRIMARY KEY,
    batch_id INT DEFAULT NULL, -- outbound_id baris pertama; baris dengan batch sama = satu pengiriman
    origin_name VARCHAR(150) DEFAULT NULL,
    origin_address VARCHAR(255) DEFAULT NULL, -- salinan alamat asal saat dikirim
    origin_location_id INT DEFAULT NULL, -- lokasi yang stoknya berkurang; kosong = catatan lama sebelum stok per lokasi
    asset_id INT NOT NULL,
    location_id INT DEFAULT NULL, -- gudang tujuan (kosong bila ke pelanggan)
    customer_name VARCHAR(150) DEFAULT NULL,
    destination VARCHAR(255) DEFAULT NULL, -- salinan alamat tujuan saat dikirim
    delivery_number VARCHAR(100) DEFAULT NULL, -- nomor surat jalan
    quantity INT NOT NULL,
    outbound_date DATE NOT NULL,
    purpose TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    revision INT NOT NULL DEFAULT 0, -- 0 = asli, 1 = revisi pertama
    revised_by VARCHAR(100) DEFAULT NULL,
    revised_at DATETIME DEFAULT NULL,
    INDEX idx_outbounds_batch (batch_id),
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
    FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT,
    CONSTRAINT fk_outbounds_origin FOREIGN KEY (origin_location_id) REFERENCES locations(location_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11a2. Table: outbound_revisions (isi surat jalan sebelum direvisi)
CREATE TABLE IF NOT EXISTS outbound_revisions (
    revision_id INT AUTO_INCREMENT PRIMARY KEY,
    delivery_number VARCHAR(100) NOT NULL,
    revision INT NOT NULL,            -- nomor revisi dari isi ini (0 = asli)
    content MEDIUMTEXT NOT NULL,      -- JSON baris outbounds
    revised_by VARCHAR(100) DEFAULT NULL,
    revised_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_outbound_revisions_number (delivery_number)
) ENGINE=InnoDB;

-- 11b. Table: inbounds (Penerimaan Barang / Barang Masuk)
CREATE TABLE IF NOT EXISTS inbounds (
    inbound_id INT AUTO_INCREMENT PRIMARY KEY,
    batch_id INT DEFAULT NULL, -- inbound_id baris pertama; baris dengan batch sama = satu penerimaan
    asset_id INT NOT NULL,
    supplier_id INT DEFAULT NULL,
    location_id INT DEFAULT NULL, -- lokasi penerima; kosong = catatan lama
    quantity INT NOT NULL,
    inbound_date DATE NOT NULL,
    doc_number VARCHAR(100) DEFAULT NULL, -- nomor dokumen dari supplier
    receipt_number VARCHAR(100) DEFAULT NULL, -- nomor penerimaan otomatis
    notes TEXT,
    received_by VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_inbounds_batch (batch_id),
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id) ON DELETE SET NULL,
    CONSTRAINT fk_inbounds_location FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11c. Table: stock_opnames (riwayat penyesuaian stok)
CREATE TABLE IF NOT EXISTS stock_opnames (
    opname_id INT AUTO_INCREMENT PRIMARY KEY,
    asset_id INT NOT NULL,
    location_id INT DEFAULT NULL, -- lokasi yang dihitung; kosong = opname lama untuk semua lokasi
    system_qty INT NOT NULL,
    physical_qty INT NOT NULL,
    late_change INT NOT NULL DEFAULT 0, -- transaksi yang baru diketahui setelah opname
    notes TEXT,
    opname_by VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
    CONSTRAINT fk_opnames_location FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 11c2. Table: sync_transactions (transaksi dari Desktop, termasuk yang dicatat offline)
CREATE TABLE IF NOT EXISTS sync_transactions (
    sync_id INT AUTO_INCREMENT PRIMARY KEY,
    client_code VARCHAR(64) NOT NULL,          -- kode unik dari Desktop, mencegah pencatatan ganda
    type ENUM('inbound','outbound') NOT NULL,
    payload TEXT NOT NULL,                     -- JSON isi transaksi
    payload_hash CHAR(64) NOT NULL,
    status ENUM('applied','review','rejected') NOT NULL,
    reason VARCHAR(1000) DEFAULT NULL,         -- alasan masuk Perlu Diperiksa
    batch_id INT DEFAULT NULL,                 -- transaksi yang dihasilkan
    user_id INT NOT NULL,
    user_name VARCHAR(100) NOT NULL,
    recorded_at DATETIME NOT NULL,             -- waktu dicatat, sudah dikoreksi ke jam server
    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_by VARCHAR(100) DEFAULT NULL,
    reviewed_at DATETIME DEFAULT NULL,
    review_note VARCHAR(500) DEFAULT NULL,
    UNIQUE KEY uq_sync_code (client_code),
    INDEX idx_sync_status (status)
) ENGINE=InnoDB;

-- 11d. Table: module_settings (modul yang dimatikan admin; tanpa baris = aktif)
CREATE TABLE IF NOT EXISTS module_settings (
    module_key VARCHAR(50) PRIMARY KEY,
    is_enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_by VARCHAR(100) DEFAULT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 12. Table: meeting_bookings (Pemesanan Ruangan)
CREATE TABLE IF NOT EXISTS meeting_bookings (
    booking_id INT AUTO_INCREMENT PRIMARY KEY,
    room_id INT NOT NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NOT NULL,
    pic_name VARCHAR(100) NOT NULL,
    division VARCHAR(100),
    position VARCHAR(100),
    participants INT NOT NULL DEFAULT 1,
    purpose TEXT,
    status VARCHAR(50) DEFAULT 'Approved', -- 'Pending', 'Approved', 'Rejected'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (room_id) REFERENCES meeting_rooms(room_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- ==========================================================
-- SEED DATA (Default Initial Records)
-- ==========================================================

-- 1. Default Departments
INSERT INTO departments (department_id, name, description) VALUES
(1, 'IT', 'Information Technology - Administrator Sistem & Infrastruktur'),
(2, 'General Affairs', 'Pengelolaan Fasilitas, Aset Umum, dan Operasional Gedung'),
(3, 'Keuangan', 'Finance & Accounting Perusahaan'),
(4, 'Operasional', 'Staff Lapangan dan Operasional Harian')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 2. Default Permissions for IT (Full Administrator Access)
INSERT INTO department_permissions (department_id, menu_key, can_view) VALUES
(1, 'dashboard', 1),
(1, 'assets', 1),
(1, 'categories', 1),
(1, 'rooms', 1),
(1, 'locations', 1),
(1, 'statuses', 1),
(1, 'suppliers', 1),
(1, 'loans', 1),
(1, 'outbounds', 1),
(1, 'bookings', 1),
(1, 'stock-opname', 1),
(1, 'reports', 1),
(1, 'users', 1),
(1, 'departments', 1)
ON DUPLICATE KEY UPDATE can_view=VALUES(can_view);

-- 3. Default Permissions for General Affairs
INSERT INTO department_permissions (department_id, menu_key, can_view) VALUES
(2, 'dashboard', 1),
(2, 'assets', 1),
(2, 'categories', 1),
(2, 'rooms', 1),
(2, 'locations', 1),
(2, 'statuses', 1),
(2, 'suppliers', 1),
(2, 'loans', 1),
(2, 'outbounds', 1),
(2, 'bookings', 1),
(2, 'stock-opname', 1),
(2, 'reports', 1)
ON DUPLICATE KEY UPDATE can_view=VALUES(can_view);

-- 4. Default Permissions for Operasional (Peminjaman & Booking saja)
INSERT INTO department_permissions (department_id, menu_key, can_view) VALUES
(4, 'dashboard', 1),
(4, 'loans', 1),
(4, 'bookings', 1)
ON DUPLICATE KEY UPDATE can_view=VALUES(can_view);

-- 5. Default Permissions for Keuangan (Dashboard, Aset, Laporan)
INSERT INTO department_permissions (department_id, menu_key, can_view) VALUES
(3, 'dashboard', 1),
(3, 'assets', 1),
(3, 'reports', 1)
ON DUPLICATE KEY UPDATE can_view=VALUES(can_view);

-- 6. Default Users (Password: admin123 / staff123)
INSERT INTO users (user_id, username, password, name, department_id, role, is_active)
VALUES 
(1, 'admin', 'admin123', 'Administrator IT', 1, 'Administrator', 1),
(2, 'staff_ga', 'staff123', 'Staff General Affairs', 2, 'Staff', 1),
(3, 'staff_opr', 'staff123', 'Staff Operasional', 4, 'Staff', 1)
ON DUPLICATE KEY UPDATE name=VALUES(name), department_id=VALUES(department_id), role=VALUES(role);

-- 7. Default Categories
INSERT INTO categories (category_id, name, type) VALUES
(1, 'Elektronik & IT', 'ASET'),
(2, 'Furniture & Kantor', 'ASET'),
(3, 'Alat Tulis Kantor (ATK)', 'CONSUMABLE'),
(4, 'Peralatan Kebersihan', 'CONSUMABLE'),
(5, 'Kendaraan Operasional', 'ASET')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 8. Default Locations
INSERT INTO locations (location_id, name, description) VALUES
(1, 'Gudang Utama Lantai 1', 'Pusat penyimpanan barang dan aset'),
(2, 'Ruang Server / IT', 'Tempat perangkat jaringan dan IT'),
(3, 'Ruang Staff Lantai 2', 'Area kerja operasional'),
(4, 'Ruang Rapat Utama', 'Meeting room lantai 2')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 9. Default Statuses
INSERT INTO statuses (status_id, name, description) VALUES
(1, 'Tersedia', 'Barang siap digunakan atau dipinjam'),
(2, 'Dipinjam', 'Barang sedang dibawa atau dipinjam oleh user/karyawan'),
(3, 'Rusak', 'Barang memerlukan perbaikan atau afkir'),
(4, 'Habis', 'Stok barang habis (untuk consumable)')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 10. Default Meeting Rooms
INSERT INTO meeting_rooms (room_id, name, description) VALUES
(1, 'Ruang Rapat Garuda', 'Kapasitas 15 orang, Smart TV & Proyektor'),
(2, 'Ruang Rapat Cendrawasih', 'Kapasitas 8 orang, Whiteboard & AC'),
(3, 'Auditorium Utama', 'Kapasitas 50 orang, Sound system lengkap')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 11. Default Suppliers
INSERT INTO suppliers (supplier_id, name, phone, email, address) VALUES
(1, 'PT Mitra Teknologi Solusi', '021-5551234', 'sales@mitratek.co.id', 'Jl. Jenderal Sudirman No. 45, Jakarta'),
(2, 'CV Maju Jaya Abadi ATK', '0812-3456-7890', 'contact@majujayaatk.com', 'Jl. Gatot Subroto Kav. 12, Jakarta')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- 12. Sample Initial Assets
INSERT INTO assets (asset_id, barcode_code, name, category_id, supplier_id, location_id, specification, status, quantity, unit) VALUES
(1, 'AST-2026-001', 'Laptop Dell Latitude 3420', 1, 1, 2, 'Core i5 11th Gen, RAM 16GB, SSD 512GB', 'Tersedia', 5, 'unit'),
(2, 'AST-2026-002', 'Proyektor Epson EB-X500', 1, 1, 1, '3600 Lumens XGA 3LCD', 'Tersedia', 2, 'unit'),
(3, 'AST-2026-003', 'Kertas HVS A4 80gr PaperOne', 3, 2, 1, '1 Rim (500 Lembar) Warna Putih', 'Tersedia', 35, 'rim'),
(4, 'AST-2026-004', 'Kursi Kerja Ergonomis Mesh', 2, 2, 3, 'Tinggi bisa diatur, Lumbar support', 'Tersedia', 12, 'unit')
ON DUPLICATE KEY UPDATE name=VALUES(name);

-- Kategori, lokasi, dan produk contoh dari nusatamabaja.com. Stok sengaja 0: isi lewat menu Barang Masuk.
INSERT INTO categories (name, type) SELECT 'Rangka Baja Ringan', 'DAGANGAN' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Rangka Baja Ringan');
INSERT INTO categories (name, type) SELECT 'Atap', 'DAGANGAN' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Atap');
INSERT INTO categories (name, type) SELECT 'Aksesoris Atap', 'DAGANGAN' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Aksesoris Atap');
INSERT INTO locations (name, description) SELECT 'Gudang Material', 'Penyimpanan baja ringan, atap, dan aksesoris' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM locations WHERE name = 'Gudang Material');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-005', 'Kanal C Baja Ringan Kencana', (SELECT MIN(category_id) FROM categories WHERE name = 'Rangka Baja Ringan'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'batang' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Kanal C Baja Ringan Kencana');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-006', 'Kanal C Baja Ringan Taso', (SELECT MIN(category_id) FROM categories WHERE name = 'Rangka Baja Ringan'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'batang' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Kanal C Baja Ringan Taso');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-007', 'Hollow Plafon 4 x 4 dan 2 x 4', (SELECT MIN(category_id) FROM categories WHERE name = 'Rangka Baja Ringan'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'batang' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Hollow Plafon 4 x 4 dan 2 x 4');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-008', 'Atap Spandek Lapis Pasir', (SELECT MIN(category_id) FROM categories WHERE name = 'Atap'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'lembar' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Atap Spandek Lapis Pasir');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-009', 'Genteng Metal Pasir', (SELECT MIN(category_id) FROM categories WHERE name = 'Atap'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'lembar' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Genteng Metal Pasir');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-010', 'Bondek Kencana', (SELECT MIN(category_id) FROM categories WHERE name = 'Atap'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'lembar' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Bondek Kencana');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-011', 'Alderon Double Layer R830', (SELECT MIN(category_id) FROM categories WHERE name = 'Atap'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'lembar' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Alderon Double Layer R830');
INSERT IGNORE INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit)
  SELECT 'AST-2026-012', 'Baut Baja Ringan Isi 1000 Pcs', (SELECT MIN(category_id) FROM categories WHERE name = 'Aksesoris Atap'), (SELECT MIN(location_id) FROM locations WHERE name = 'Gudang Material'), '', 'Habis', 0, 'box' FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM assets WHERE name = 'Baut Baja Ringan Isi 1000 Pcs');

-- Seed access_roles dan hubungkan user seed (sumber: migrations/002_unify_access_roles.sql)
INSERT IGNORE INTO access_roles (access_id, divisi, level, permissions, is_deleted) VALUES
(1, 'Information Technology', 'Administrator', '["menu_dashboard","menu_master","menu_transaksi","menu_laporan","menu_akses","sub_asset","sub_category","sub_room","sub_location","sub_status","sub_supplier","sub_loan","sub_inbound","sub_outbound","sub_booking","sub_stock_opname","sub_report_history","sub_report_loan","sub_report_booking","sub_user_list","sub_access_list"]', 0),
(2, 'HR & GA', 'Staff', '["menu_dashboard","menu_master","menu_transaksi","menu_laporan","sub_asset","sub_category","sub_room","sub_location","sub_status","sub_supplier","sub_loan","sub_inbound","sub_outbound","sub_booking","sub_stock_opname","sub_report_history","sub_report_loan","sub_report_booking"]', 0),
(3, 'Operasional', 'Staff', '["menu_dashboard","menu_transaksi","sub_loan","sub_booking"]', 0),
(4, 'Keuangan & Akuntansi', 'Staff', '["menu_dashboard","menu_master","menu_laporan","sub_asset","sub_category","sub_report_history","sub_report_loan"]', 0),
(5, 'Dewan Komisaris', 'Staff', '["menu_dashboard","menu_laporan","sub_report_history","sub_report_loan","sub_report_booking"]', 0),
(6, 'Direktur Utama', 'Staff', '["menu_dashboard","menu_transaksi","menu_laporan","sub_booking","sub_report_history","sub_report_loan","sub_report_booking"]', 0),
(7, 'Audit Intern', 'Staff', '["menu_dashboard","menu_transaksi","menu_laporan","sub_stock_opname","sub_report_history","sub_report_loan"]', 0),
(8, 'Sales', 'Staff', '["menu_dashboard","menu_transaksi","sub_loan","sub_booking"]', 0),
(9, 'Gudang & Pengiriman', 'Staff', '["menu_dashboard","menu_master","menu_transaksi","menu_laporan","sub_asset","sub_supplier","sub_loan","sub_inbound","sub_outbound","sub_stock_opname","sub_report_history"]', 0),
(10, 'Marketing', 'Staff', '["menu_dashboard","menu_transaksi","sub_booking"]', 0);

-- Hubungkan user seed ke access_roles (hanya yang belum terhubung)
UPDATE users u JOIN access_roles a ON a.access_id = 1 SET u.access_id=a.access_id, u.divisi=a.divisi, u.level=a.level WHERE u.username='admin' AND u.access_id IS NULL;
UPDATE users u JOIN access_roles a ON a.access_id = 2 SET u.access_id=a.access_id, u.divisi=a.divisi, u.level=a.level WHERE u.username='staff_ga' AND u.access_id IS NULL;
UPDATE users u JOIN access_roles a ON a.access_id = 3 SET u.access_id=a.access_id, u.divisi=a.divisi, u.level=a.level WHERE u.username='staff_opr' AND u.access_id IS NULL;
-- Sinkronkan users.role (dibaca desktop) dengan level (dipakai web)
UPDATE users SET role = level WHERE level IS NOT NULL AND role <> level;
