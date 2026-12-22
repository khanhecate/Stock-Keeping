-- Migrasi 008: gambar per barang. Aman dijalankan berulang.
-- Isi gambar produk Nusatama: npm run import-products

CREATE TABLE IF NOT EXISTS asset_images (
    asset_id INT PRIMARY KEY,
    mime VARCHAR(20) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE CASCADE
) ENGINE=InnoDB;
