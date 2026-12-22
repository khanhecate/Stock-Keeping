const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount, syncStatus } = require('../utils/rules');
const { InputError, clean, readItems } = require('../utils/items');
const { deleteHandler } = require('../utils/deleteTransaction');
const { _mockAssets } = require('./assetController');
const { _mockSuppliers } = require('./supplierController');

let mockInbounds = [];

async function getAll(req, res) {
    const search = req.query.search || '';
    try {
        if (isDbConnected()) {
            const q = `%${search}%`;
            const [rows] = await getPool().query(
                `SELECT i.*, a.name AS asset_name, a.barcode_code, a.unit, s.name AS supplier_name
                 FROM inbounds i
                 JOIN assets a ON i.asset_id = a.asset_id
                 LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id
                 WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR s.name LIKE ? OR i.doc_number LIKE ?
                 ORDER BY i.inbound_date DESC, IFNULL(i.batch_id, i.inbound_id) DESC, i.inbound_id ASC`,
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

/** Catat satu penerimaan berisi satu atau banyak barang. Semua barang tersimpan atau tidak sama sekali. */
async function create(req, res) {
    const body = req.body || {};
    try {
        const items = readItems(body.items);
        const date = body.inbound_date;
        if (!isValidDate(date)) throw new InputError('Tanggal penerimaan tidak valid!');
        if (date > todayWIB()) throw new InputError('Tanggal penerimaan tidak boleh di masa depan!');
        const docNumber = clean(body.doc_number, 100, 'Nomor dokumen');
        const receivedBy = req.user ? req.user.name : null;
        const supplierId = body.supplier_id ? parseCount(body.supplier_id, 1) : null;
        if (body.supplier_id && supplierId === null) throw new InputError('Supplier tidak ditemukan!');

        if (isDbConnected()) {
            const conn = await getPool().getConnection();
            try {
                await conn.beginTransaction();
                if (supplierId) {
                    const [sup] = await conn.query('SELECT 1 FROM suppliers WHERE supplier_id = ? AND is_deleted = 0', [supplierId]);
                    if (!sup.length) throw new InputError('Supplier tidak ditemukan!');
                }
                // Kunci dengan urutan tetap supaya dua transaksi tidak saling menunggu
                const ids = items.map(i => i.assetId).sort((x, y) => x - y);
                const [assets] = await conn.query('SELECT asset_id, quantity, status FROM assets WHERE asset_id IN (?) AND is_deleted = 0 ORDER BY asset_id FOR UPDATE', [ids]);
                const byId = new Map(assets.map(a => [a.asset_id, a]));
                checkItems(items, byId);

                let batchId = null;
                for (const item of items) {
                    const asset = byId.get(item.assetId);
                    const [result] = await conn.query(
                        `INSERT INTO inbounds (batch_id, asset_id, supplier_id, quantity, inbound_date, doc_number, notes, received_by)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                        [batchId, item.assetId, supplierId, item.quantity, date, docNumber, item.note, receivedBy]);
                    if (batchId === null) {
                        batchId = result.insertId;
                        await conn.query('UPDATE inbounds SET batch_id = ? WHERE inbound_id = ?', [batchId, batchId]);
                    }
                    // Stok bertambah; "Habis"/"Dipinjam" kembali "Tersedia"
                    const total = asset.quantity + item.quantity;
                    await conn.query('UPDATE assets SET quantity = ?, status = ? WHERE asset_id = ?', [total, syncStatus(asset.status, total), item.assetId]);
                }
                await conn.commit();
                return res.json({ success: true, message: `Penerimaan ${items.length} barang berhasil dicatat!`, id: batchId });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        }

        // Mode demo
        const supplier = supplierId ? _mockSuppliers.find(s => s.supplier_id === supplierId && s.is_deleted === 0) : null;
        if (supplierId && !supplier) throw new InputError('Supplier tidak ditemukan!');
        const byId = new Map(_mockAssets.filter(a => a.is_deleted === 0).map(a => [a.asset_id, a]));
        checkItems(items, byId);
        const batchId = Date.now();
        mockInbounds.unshift(...items.map((item, i) => {
            const asset = byId.get(item.assetId);
            asset.quantity += item.quantity;
            asset.status = syncStatus(asset.status, asset.quantity);
            return {
                inbound_id: batchId + i, batch_id: batchId, asset_id: item.assetId, asset_name: asset.name, barcode_code: asset.barcode_code,
                unit: asset.unit, supplier_name: supplier ? supplier.name : null, quantity: item.quantity, inbound_date: date,
                doc_number: docNumber, notes: item.note, received_by: receivedBy
            };
        }));
        return res.json({ success: true, message: `Penerimaan ${items.length} barang berhasil dicatat (Demo)!`, id: batchId });
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        console.error('Inbound error:', err);
        return res.status(500).json({ success: false, message: 'Gagal mencatat penerimaan barang.' });
    }
}

function checkItems(items, byId) {
    const missing = items.findIndex(i => !byId.has(i.assetId));
    if (missing >= 0) throw new InputError(`Barang ke-${missing + 1} tidak ditemukan!`);
}

const remove = deleteHandler({
    table: 'inbounds', idCol: 'inbound_id', sign: -1, label: 'Barang masuk',
    mockRows: mockInbounds, mockAssets: _mockAssets,
    group: r => (r.batch_id ? ['batch_id = ?', [r.batch_id]] : ['inbound_id = ?', [r.inbound_id]])
});

module.exports = { getAll, create, remove };
