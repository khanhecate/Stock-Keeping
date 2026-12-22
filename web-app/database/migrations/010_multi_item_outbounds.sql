-- Migrasi 010 (MariaDB): alamat lokasi dan barang keluar banyak barang. Aman dijalankan berulang.

ALTER TABLE locations ADD COLUMN IF NOT EXISTS address VARCHAR(255) DEFAULT NULL AFTER description;

ALTER TABLE outbounds
    ADD COLUMN IF NOT EXISTS batch_id INT DEFAULT NULL AFTER outbound_id,
    ADD COLUMN IF NOT EXISTS origin_name VARCHAR(150) DEFAULT NULL AFTER batch_id,
    ADD COLUMN IF NOT EXISTS origin_address VARCHAR(255) DEFAULT NULL AFTER origin_name,
    ADD INDEX IF NOT EXISTS idx_outbounds_batch (batch_id);
