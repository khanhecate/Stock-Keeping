const { getPool, isDbConnected } = require('../config/database');
const { parseCount } = require('../utils/rules');
const { InputError } = require('../utils/items');
const { lockStock, mockStock, withStocks, requireLocation } = require('../utils/stock');
const { _mockLocations } = require('./locationController');
const { _mockAssets } = require('./assetController');

async function getStockList(req, res) {
    const search = req.query.search || '';
    try {
        if (isDbConnected()) {
            const pool = getPool();
            const sql = `
                SELECT a.asset_id, a.barcode_code, a.name, a.quantity, a.unit, a.status,
                       c.name AS category_name, c.type AS category_type
                FROM assets a
                LEFT JOIN categories c ON a.category_id = c.category_id
                WHERE a.is_deleted = 0 AND (a.name LIKE ? OR a.barcode_code LIKE ?)
                ORDER BY a.name ASC
            `;
            const q = `%${search}%`;
            const [rows] = await pool.query(sql, [q, q]);
            return res.json({ success: true, data: await withStocks(pool, rows) });
        } else {
            const q = search.toLowerCase();
            const filtered = _mockAssets
                .filter(a => a.is_deleted === 0 && (a.name.toLowerCase().includes(q) || (a.barcode_code && a.barcode_code.toLowerCase().includes(q))))
                .map(a => ({
                    location_id: a.location_id,
                    stocks: a.stocks,
                    asset_id: a.asset_id,
                    barcode_code: a.barcode_code,
                    name: a.name,
                    quantity: a.quantity,
                    unit: a.unit,
                    status: a.status,
                    category_name: a.category_name,
                    category_type: a.category_type
                }));
            return res.json({ success: true, data: await withStocks(null, filtered, _mockLocations) });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/** Lokasi yang dihitung. Aplikasi versi lama tidak menyebutnya: hanya boleh kalau barangnya memang ada di satu lokasi. */
function countedPlace(stock, assetId, locationId) {
    if (locationId) return requireLocation(stock, locationId, 'Lokasi tidak ditemukan!');
    const filled = [...stock.qty.get(assetId)].filter(([, n]) => n > 0).map(([id]) => id);
    if (filled.length > 1) throw new InputError('Barang ini ada di beberapa lokasi. Pilih lokasi yang dihitung!');
    return filled[0] || stock.home(assetId);
}

/** Setel stok satu barang di satu lokasi sesuai hitungan fisik. */
async function adjustStock(req, res) {
    const { physical_qty, notes } = req.body;
    const asset_id = parseCount(req.body.asset_id, 1);

    if (!asset_id || physical_qty === undefined || physical_qty === null) {
        return res.status(400).json({ success: false, message: 'ID Aset dan Jumlah Fisik wajib diisi!' });
    }

    const newQty = parseCount(physical_qty, 0);
    if (newQty === null) {
        return res.status(400).json({ success: false, message: 'Jumlah fisik harus berupa bilangan bulat >= 0!' });
    }

    try {
        if (isDbConnected()) {
            const conn = await getPool().getConnection();
            try {
                await conn.beginTransaction();
                const stock = await lockStock(conn, [asset_id]);
                if (!stock.assets.has(asset_id)) {
                    await conn.rollback();
                    return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
                }
                const place = countedPlace(stock, asset_id, req.body.location_id);
                const before = stock.at(asset_id, place);

                await conn.query(
                    'INSERT INTO stock_opnames (asset_id, location_id, system_qty, physical_qty, notes, opname_by) VALUES (?, ?, ?, ?, ?, ?)',
                    [asset_id, place, before, newQty, notes || null, req.user ? req.user.name : null]);
                stock.add(asset_id, place, newQty - before);
                await stock.save(conn);

                await conn.commit();
                return res.json({ success: true, message: `Stok di ${stock.name(place)} berhasil disesuaikan dari ${before} menjadi ${newQty}!` });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            const stock = mockStock(_mockAssets, _mockLocations);
            if (!stock.assets.has(asset_id)) return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
            const place = countedPlace(stock, asset_id, req.body.location_id);
            const before = stock.at(asset_id, place);
            stock.add(asset_id, place, newQty - before);
            await stock.save(null);
            return res.json({ success: true, message: `Stok di ${stock.name(place)} berhasil disesuaikan dari ${before} menjadi ${newQty} (Demo)!` });
        }
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        return res.status(500).json({ success: false, message: 'Gagal melakukan penyesuaian stok: ' + err.message });
    }
}

module.exports = { getStockList, adjustStock };
