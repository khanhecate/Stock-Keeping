-- Migrasi 003: modul Barang Masuk (tabel inbounds + izin sub_inbound)
-- Aman dijalankan berulang. Untuk database yang dibuat dari schema.sql versi lama.

-- 11b. Table: inbounds (Penerimaan Barang / Barang Masuk)
CREATE TABLE IF NOT EXISTS inbounds (
    inbound_id INT AUTO_INCREMENT PRIMARY KEY,
    asset_id INT NOT NULL,
    supplier_id INT DEFAULT NULL,
    quantity INT NOT NULL,
    inbound_date DATE NOT NULL,
    doc_number VARCHAR(100) DEFAULT NULL,
    notes TEXT,
    received_by VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Beri izin sub_inbound ke divisi yang sudah punya izin Barang Keluar
UPDATE access_roles
SET permissions = REPLACE(permissions, '"sub_outbound"', '"sub_inbound","sub_outbound"')
WHERE permissions LIKE '%"sub_outbound"%' AND permissions NOT LIKE '%"sub_inbound"%';
