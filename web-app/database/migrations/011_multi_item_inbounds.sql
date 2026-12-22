-- Migrasi 011 (MariaDB): barang masuk banyak barang. Aman dijalankan berulang.

ALTER TABLE inbounds
    ADD COLUMN IF NOT EXISTS batch_id INT DEFAULT NULL AFTER inbound_id,
    ADD INDEX IF NOT EXISTS idx_inbounds_batch (batch_id);
