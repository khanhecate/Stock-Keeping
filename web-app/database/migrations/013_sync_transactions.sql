-- Migrasi 013 (MariaDB): transaksi dari Desktop (termasuk yang dicatat offline). Aman dijalankan berulang.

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

-- Perubahan stok yang baru diketahui setelah opname
ALTER TABLE stock_opnames ADD COLUMN IF NOT EXISTS late_change INT NOT NULL DEFAULT 0 AFTER physical_qty;
