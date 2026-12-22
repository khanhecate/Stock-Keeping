const { getPool, isDbConnected } = require('../config/database');
const { parseCount, syncStatus } = require('../utils/rules');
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
            return res.json({ success: true, data: rows });
        } else {
            const q = search.toLowerCase();
            const filtered = _mockAssets
                .filter(a => a.is_deleted === 0 && (a.name.toLowerCase().includes(q) || (a.barcode_code && a.barcode_code.toLowerCase().includes(q))))
                .map(a => ({
                    asset_id: a.asset_id,
                    barcode_code: a.barcode_code,
                    name: a.name,
                    quantity: a.quantity,
                    unit: a.unit,
                    status: a.status,
                    category_name: a.category_name,
                    category_type: a.category_type
                }));
            return res.json({ success: true, data: filtered });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function adjustStock(req, res) {
    const { asset_id, physical_qty, notes } = req.body;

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
                const [assets] = await conn.query('SELECT * FROM assets WHERE asset_id = ? AND is_deleted = 0 FOR UPDATE', [asset_id]);
                if (assets.length === 0) {
                    await conn.rollback();
                    return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
                }
                const asset = assets[0];

                await conn.query(
                    'INSERT INTO stock_opnames (asset_id, system_qty, physical_qty, notes, opname_by) VALUES (?, ?, ?, ?, ?)',
                    [asset_id, asset.quantity, newQty, notes || null, req.user ? req.user.name : null]);
                await conn.query('UPDATE assets SET quantity = ?, status = ? WHERE asset_id = ?',
                    [newQty, syncStatus(asset.status, newQty), asset_id]);

                await conn.commit();
                return res.json({
                    success: true,
                    message: `Stok berhasil disesuaikan dari ${asset.quantity} menjadi ${newQty}!`
                });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            const asset = _mockAssets.find(a => a.asset_id == asset_id);
            if (!asset) return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
            const oldQty = asset.quantity;
            asset.quantity = newQty;
            asset.status = syncStatus(asset.status, newQty);

            return res.json({
                success: true,
                message: `Stok berhasil disesuaikan dari ${oldQty} menjadi ${newQty} (Demo)!`
            });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Gagal melakukan penyesuaian stok: ' + err.message });
    }
}

module.exports = { getStockList, adjustStock };
