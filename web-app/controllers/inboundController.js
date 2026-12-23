const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount } = require('../utils/rules');
const { InputError, BusyError, clean, readItems, savedMessage } = require('../utils/items');
const { countedAfter, addLateChange } = require('../utils/opname');
const { lockStock, mockStock, requireLocation } = require('../utils/stock');
const { deleteHandler } = require('../utils/deleteTransaction');
const { nextNumber, withNumberLock } = require('../utils/docNumber');
const { _mockAssets } = require('./assetController');
const { _mockSuppliers } = require('./supplierController');
const { _mockLocations } = require('./locationController');

let mockInbounds = [];

async function getAll(req, res) {
    const search = req.query.search || '';
    try {
        if (isDbConnected()) {
            const q = `%${search}%`;
            const [rows] = await getPool().query(
                `SELECT i.*, a.name AS asset_name, a.barcode_code, a.unit, s.name AS supplier_name, l.name AS location_name
                 FROM inbounds i
                 JOIN assets a ON i.asset_id = a.asset_id
                 LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id
                 LEFT JOIN locations l ON i.location_id = l.location_id
                 WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR s.name LIKE ? OR i.doc_number LIKE ? OR i.receipt_number LIKE ? OR l.name LIKE ?
                 ORDER BY i.inbound_date DESC, IFNULL(i.batch_id, i.inbound_id) DESC, i.inbound_id ASC`,
                [q, q, q, q, q, q]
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

function readReceipt(body, today) {
    const items = readItems(body.items);
    const date = body.inbound_date;
    if (!isValidDate(date)) throw new InputError('Tanggal penerimaan tidak valid!');
    if (date > today) throw new InputError('Tanggal penerimaan tidak boleh di masa depan!');
    const docNumber = clean(body.doc_number, 100, 'Nomor dokumen');
    const supplierId = body.supplier_id ? parseCount(body.supplier_id, 1) : null;
    if (body.supplier_id && supplierId === null) throw new InputError('Supplier tidak ditemukan!');
    return { items, date, docNumber, supplierId };
}

/**
 * Simpan satu penerimaan berisi satu atau banyak barang di dalam transaksi milik pemanggil.
 * @param recordedAt detik UNIX saat dicatat offline; null = dicatat sekarang
 */
async function save(conn, body, { recordedAt = null, userName = null } = {}) {
    // Batasnya hari ini, bukan hari pencatatan, supaya admin bisa mengoreksi tanggal yang salah
    const r = readReceipt(body, todayWIB());
    if (r.supplierId) {
        const [sup] = await conn.query('SELECT 1 FROM suppliers WHERE supplier_id = ? AND is_deleted = 0', [r.supplierId]);
        if (!sup.length) throw new InputError('Supplier tidak ditemukan!');
    }
    const ids = r.items.map(i => i.assetId);
    const stock = await lockStock(conn, ids);
    checkItems(r.items, stock.assets);
    const place = receiver(stock, body);
    const counted = await countedAfter(conn, ids, recordedAt);
    const number = await nextNumber(conn, 'inbound', r.date);

    let batchId = null;
    const skipped = [];
    for (const item of r.items) {
        const locationId = place(item);
        const [result] = await conn.query(
            `INSERT INTO inbounds (batch_id, asset_id, supplier_id, location_id, quantity, inbound_date, doc_number, receipt_number, notes, received_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IFNULL(FROM_UNIXTIME(?), CURRENT_TIMESTAMP))`,
            [batchId, item.assetId, r.supplierId, locationId, item.quantity, r.date, r.docNumber, number, item.note, userName, recordedAt]);
        if (batchId === null) {
            batchId = result.insertId;
            await conn.query('UPDATE inbounds SET batch_id = ? WHERE inbound_id = ?', [batchId, batchId]);
        }
        if (counted(item.assetId, locationId)) {
            await addLateChange(conn, item.assetId, locationId, recordedAt, item.quantity, { unix: true });
            skipped.push(stock.assets.get(item.assetId).name);
        } else {
            stock.add(item.assetId, locationId, item.quantity);
        }
    }
    await stock.save(conn);
    return { batchId, message: savedMessage('Penerimaan', r.items.length, skipped, number) };
}

/** Lokasi penerima tiap barang. Kiriman Desktop lama tidak menyebut lokasi: pakai lokasi utama barangnya. */
function receiver(stock, body) {
    if (!body.location_id) return item => stock.home(item.assetId);
    const id = requireLocation(stock, body.location_id, 'Lokasi penerima tidak ditemukan!');
    return () => id;
}

/** Catat satu penerimaan. Semua barang tersimpan atau tidak sama sekali. */
async function create(req, res) {
    const body = req.body || {};
    const receivedBy = req.user ? req.user.name : null;
    try {
        if (isDbConnected()) {
            const saved = await withNumberLock(async conn => {
                await conn.beginTransaction();
                try {
                    const result = await save(conn, body, { userName: receivedBy });
                    await conn.commit();
                    return result;
                } catch (txErr) {
                    await conn.rollback();
                    throw txErr;
                }
            });
            return res.json({ success: true, message: saved.message, id: saved.batchId });
        }

        // Mode demo
        const r = readReceipt(body, todayWIB());
        const supplier = r.supplierId ? _mockSuppliers.find(s => s.supplier_id === r.supplierId && s.is_deleted === 0) : null;
        if (r.supplierId && !supplier) throw new InputError('Supplier tidak ditemukan!');
        const stock = mockStock(_mockAssets, _mockLocations);
        checkItems(r.items, stock.assets);
        const place = receiver(stock, body);
        const number = await nextNumber(null, 'inbound', r.date, n => mockInbounds.some(i => i.receipt_number === n));
        const batchId = Date.now();
        mockInbounds.unshift(...r.items.map((item, i) => {
            const asset = stock.assets.get(item.assetId);
            const locationId = place(item);
            stock.add(item.assetId, locationId, item.quantity);
            return {
                inbound_id: batchId + i, batch_id: batchId, asset_id: item.assetId, asset_name: asset.name, barcode_code: asset.barcode_code,
                unit: asset.unit, location_id: locationId, location_name: stock.name(locationId), supplier_name: supplier ? supplier.name : null, quantity: item.quantity, inbound_date: r.date,
                doc_number: r.docNumber, receipt_number: number, notes: item.note, received_by: receivedBy
            };
        }));
        await stock.save(null);
        return res.json({ success: true, message: `Penerimaan ${r.items.length} barang berhasil dicatat (Demo)!${number ? ` Nomor: ${number}.` : ''}`, id: batchId });
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        if (err instanceof BusyError) return res.status(503).json({ success: false, message: err.message });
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
    mockRows: mockInbounds, mockAssets: _mockAssets, mockLocations: _mockLocations,
    group: r => (r.batch_id ? ['batch_id = ?', [r.batch_id]] : ['inbound_id = ?', [r.inbound_id]])
});

module.exports = { getAll, create, save, remove };
