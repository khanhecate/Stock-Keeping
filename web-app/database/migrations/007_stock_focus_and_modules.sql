-- Migrasi 007 (MariaDB): fokus stok barang dagangan + pengaturan modul. Aman dijalankan berulang.

ALTER TABLE outbounds
    MODIFY location_id INT NULL,
    ADD COLUMN IF NOT EXISTS customer_name VARCHAR(150) DEFAULT NULL AFTER location_id,
    ADD COLUMN IF NOT EXISTS delivery_number VARCHAR(100) DEFAULT NULL AFTER customer_name;

CREATE TABLE IF NOT EXISTS module_settings (
    module_key VARCHAR(50) PRIMARY KEY,
    is_enabled TINYINT(1) NOT NULL DEFAULT 1,
    updated_by VARCHAR(100) DEFAULT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

UPDATE categories SET type = 'DAGANGAN' WHERE type = 'CONSUMABLE' AND name IN ('Rangka Baja Ringan', 'Atap', 'Aksesoris Atap');
