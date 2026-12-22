-- Migrasi 009 (MariaDB): alamat/tujuan barang keluar yang diketik bebas. Aman dijalankan berulang.

ALTER TABLE outbounds ADD COLUMN IF NOT EXISTS destination VARCHAR(255) DEFAULT NULL AFTER customer_name;
