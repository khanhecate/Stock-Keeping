-- Stok per lokasi. Dijalankan otomatis saat server Web menyala (config/database.js); file ini untuk dijalankan manual.
-- Aman diulang.
ALTER TABLE locations ADD COLUMN IF NOT EXISTS is_office TINYINT(1) NOT NULL DEFAULT 0 AFTER address;
INSERT INTO locations (name, description, is_office)
  SELECT 'Kantor (HO)', 'Kantor pusat. Alamatnya mengikuti Pengaturan Aplikasi.', 1 FROM DUAL
  WHERE NOT EXISTS (SELECT 1 FROM locations WHERE is_office = 1);

CREATE TABLE IF NOT EXISTS asset_stocks (
    asset_id INT NOT NULL,
    location_id INT NOT NULL,
    quantity INT NOT NULL DEFAULT 0,
    PRIMARY KEY (asset_id, location_id),
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE CASCADE,
    FOREIGN KEY (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- Kosong = catatan sebelum stok per lokasi. Sengaja tidak diisi: kiriman lama ke gudang sendiri mengurangi total.
ALTER TABLE inbounds ADD COLUMN IF NOT EXISTS location_id INT DEFAULT NULL AFTER supplier_id;
ALTER TABLE outbounds ADD COLUMN IF NOT EXISTS origin_location_id INT DEFAULT NULL AFTER origin_address;
ALTER TABLE stock_opnames ADD COLUMN IF NOT EXISTS location_id INT DEFAULT NULL AFTER asset_id;
ALTER TABLE loans ADD COLUMN IF NOT EXISTS location_id INT DEFAULT NULL AFTER asset_id;
ALTER TABLE inbounds ADD CONSTRAINT fk_inbounds_location FOREIGN KEY IF NOT EXISTS (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT;
ALTER TABLE outbounds ADD CONSTRAINT fk_outbounds_origin FOREIGN KEY IF NOT EXISTS (origin_location_id) REFERENCES locations(location_id) ON DELETE RESTRICT;
ALTER TABLE stock_opnames ADD CONSTRAINT fk_opnames_location FOREIGN KEY IF NOT EXISTS (location_id) REFERENCES locations(location_id) ON DELETE RESTRICT;

-- Stok yang ada sekarang masuk ke lokasi utama barangnya, atau ke kantor bila lokasinya kosong atau sudah dihapus
INSERT INTO asset_stocks (asset_id, location_id, quantity)
  SELECT a.asset_id, IFNULL(l.location_id, (SELECT MIN(location_id) FROM locations WHERE is_office = 1)), a.quantity
  FROM assets a LEFT JOIN locations l ON l.location_id = a.location_id AND l.is_deleted = 0
  WHERE a.quantity > 0 AND NOT EXISTS (SELECT 1 FROM asset_stocks s WHERE s.asset_id = a.asset_id);
