-- Migrasi 005: riwayat stock opname (selisih dan catatan). Aman dijalankan berulang.

CREATE TABLE IF NOT EXISTS stock_opnames (
    opname_id INT AUTO_INCREMENT PRIMARY KEY,
    asset_id INT NOT NULL,
    system_qty INT NOT NULL,
    physical_qty INT NOT NULL,
    notes TEXT,
    opname_by VARCHAR(100) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT
) ENGINE=InnoDB;
