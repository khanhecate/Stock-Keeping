const { getPool, isDbConnected } = require('../config/database');
const { _mockAssets } = require('./assetController');

let mockInbounds = [];

async function getAll(req, res) {
    const search = req.query.search || '';
    try {
        if (isDbConnected()) {
            const q = `%${search}%`;
            const [rows] = await getPool().query(
                `SELECT i.*, a.name AS asset_name, a.barcode_code, s.name AS supplier_name
                 FROM inbounds i
                 JOIN assets a ON i.asset_id = a.asset_id
                 LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id
                 WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR s.name LIKE ? OR i.doc_number LIKE ?
                 ORDER BY i.inbound_date DESC, i.inbound_id DESC`,
                [q, q, q, q]
            );
            return res.json({ success: true, data: rows });
        }
        const q = search.toLowerCase();
        return res.json({
            success: true,
            data: mockInbounds.filter(o =>
                o.asset_name.toLowerCase().includes(q) || o.barcode_code.toLowerCase().includes(q))
        });
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function create(req, res) {
    const { asset_id, supplier_id, quantity, inbound_date, doc_number, notes } = req.body || {};

    if (!asset_id || !quantity || !inbound_date) {
        return res.status(400).json({ success: false, message: 'Barang, jumlah, dan tanggal penerimaan wajib diisi!' });
    }

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
        return res.status(400).json({ success: false, message: 'Jumlah barang masuk harus bilangan bulat minimal 1!' });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inbound_date) || Number.isNaN(Date.parse(inbound_date))) {
        return res.status(400).json({ success: false, message: 'Format tanggal penerimaan tidak valid!' });
    }
    if (inbound_date > new Date().toISOString().slice(0, 10)) {
        return res.status(400).json({ success: false, message: 'Tanggal penerimaan tidak boleh di masa depan!' });
    }

    const receivedBy = req.user ? req.user.name : null;
    const supplierId = supplier_id ? parseInt(supplier_id, 10) : null;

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

                if (supplierId) {
                    const [sup] = await conn.query('SELECT supplier_id FROM suppliers WHERE supplier_id = ? AND is_deleted = 0', [supplierId]);
                    if (sup.length === 0) {
                        await conn.rollback();
                        return res.status(404).json({ success: false, message: 'Supplier tidak ditemukan!' });
                    }
                }

                const [result] = await conn.query(
                    `INSERT INTO inbounds (asset_id, supplier_id, quantity, inbound_date, doc_number, notes, received_by)
                     VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [asset_id, supplierId, qty, inbound_date, doc_number || null, notes || null, receivedBy]
                );

                // Stok bertambah; barang yang tadinya "Habis" kembali "Tersedia"
                const newStatus = asset.status === 'Habis' ? 'Tersedia' : asset.status;
                await conn.query('UPDATE assets SET quantity = quantity + ?, status = ? WHERE asset_id = ?', [qty, newStatus, asset_id]);

                await conn.commit();
                return res.json({ success: true, message: `Penerimaan barang berhasil dicatat! Stok bertambah ${qty}.`, id: result.insertId });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        }

        const asset = _mockAssets.find(a => a.asset_id == asset_id);
        if (!asset) {
            return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
        }
        asset.quantity += qty;
        if (asset.status === 'Habis') asset.status = 'Tersedia';
        const row = {
            inbound_id: Date.now(),
            asset_id: parseInt(asset_id, 10),
            asset_name: asset.name,
            barcode_code: asset.barcode_code,
            supplier_name: null,
            quantity: qty,
            inbound_date,
            doc_number: doc_number || null,
            notes: notes || null,
            received_by: receivedBy
        };
        mockInbounds.unshift(row);
        return res.json({ success: true, message: 'Penerimaan barang berhasil dicatat (Demo)!', id: row.inbound_id });
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Gagal mencatat penerimaan barang: ' + err.message });
    }
}

module.exports = { getAll, create };
