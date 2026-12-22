-- Migrasi 006: sesuaikan isi dengan PT Nusantara Pratama Baja. Aman dijalankan berulang.
-- Divisi khas bank diganti hanya jika belum dipakai user mana pun.

UPDATE access_roles SET divisi = 'Keuangan & Akuntansi' WHERE divisi = 'Accounting, FI & MIS'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.access_id = access_roles.access_id);
UPDATE access_roles SET divisi = 'Marketing' WHERE divisi = 'Marketing Funding'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.access_id = access_roles.access_id);
UPDATE access_roles SET divisi = 'Sales', permissions = '["menu_dashboard","menu_transaksi","sub_loan","sub_booking"]' WHERE divisi = 'Collection & Remedial'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.access_id = access_roles.access_id);
UPDATE access_roles SET divisi = 'Gudang & Pengiriman', permissions = '["menu_dashboard","menu_master","menu_transaksi","menu_laporan","sub_asset","sub_supplier","sub_loan","sub_inbound","sub_outbound","sub_stock_opname","sub_report_history"]' WHERE divisi = 'Kepatuhan & Manajemen Risiko'
  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.access_id = access_roles.access_id);

-- Kategori, lokasi, dan produk contoh dari nusatamabaja.com. Stok sengaja 0: isi lewat menu Barang Masuk.
INSERT INTO categories (name, type) SELECT 'Rangka Baja Ringan', 'CONSUMABLE' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Rangka Baja Ringan');
INSERT INTO categories (name, type) SELECT 'Atap', 'CONSUMABLE' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Atap');
INSERT INTO categories (name, type) SELECT 'Aksesoris Atap', 'CONSUMABLE' FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM categories WHERE name = 'Aksesoris Atap');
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
