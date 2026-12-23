const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount } = require('../utils/rules');
const { InputError, BusyError, clean, readItems, savedMessage } = require('../utils/items');
const { countedAfter, addLateChange } = require('../utils/opname');
const { lockStock, mockStock } = require('../utils/stock');
const { deleteHandler } = require('../utils/deleteTransaction');
const { _mockAssets } = require('./assetController');
const { _mockLocations } = require('./locationController');
const COMPANY = require('../public/js/company');

let mockOutbounds = [
    {
        outbound_id: 1,
        asset_id: 3,
        asset_name: 'Kertas HVS A4 80gr PaperOne',
        barcode_code: 'AST-2026-003',
        location_id: 3,
        location_name: 'Ruang Staff Lantai 2',
        quantity: 5,
        outbound_date: '2026-05-16',
        purpose: 'Kebutuhan cetak dokumen operasional bulanan'
    }
];

async function getAll(req, res) {
    const search = req.query.search || '';
    try {
        if (isDbConnected()) {
            const pool = getPool();
            const sql = `
                SELECT o.*, a.name AS asset_name, a.barcode_code, a.unit, l.name AS location_name, ol.name AS origin_location_name
                FROM outbounds o
                JOIN assets a ON o.asset_id = a.asset_id
                LEFT JOIN locations l ON o.location_id = l.location_id
                LEFT JOIN locations ol ON o.origin_location_id = ol.location_id
                WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR l.name LIKE ? OR o.customer_name LIKE ? OR o.delivery_number LIKE ? OR o.destination LIKE ? OR ol.name LIKE ?
                ORDER BY o.outbound_date DESC, IFNULL(o.batch_id, o.outbound_id) DESC, o.outbound_id ASC
            `;
            const q = `%${search}%`;
            const [rows] = await pool.query(sql, [q, q, q, q, q, q, q]);
            return res.json({ success: true, data: rows });
        } else {
            const q = search.toLowerCase();
            const filtered = mockOutbounds.filter(o =>
                o.asset_name.toLowerCase().includes(q) ||
                o.barcode_code.toLowerCase().includes(q) ||
                (o.location_name || '').toLowerCase().includes(q) ||
                (o.customer_name || '').toLowerCase().includes(q) ||
                (o.destination || '').toLowerCase().includes(q)
            );
            return res.json({ success: true, data: filtered });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function findLocation(conn, id, message) {
    const locationId = parseCount(id, 1);
    let row;
    if (locationId !== null && conn) {
        [[row]] = await conn.query('SELECT location_id, name, address, is_office FROM locations WHERE location_id = ? AND is_deleted = 0', [locationId]);
    } else if (locationId !== null) {
        row = _mockLocations.find(l => l.location_id === locationId && l.is_deleted === 0);
    }
    if (!row) throw new InputError(message);
    // Alamat kantor mengikuti Pengaturan Aplikasi
    return row.is_office ? { ...row, address: COMPANY.address } : row;
}

/**
 * Periksa isian pengiriman. Alamat asal dan tujuan disalin, supaya surat jalan lama tidak berubah saat alamat lokasi diperbarui.
 * @param conn  koneksi database, atau null di mode demo
 * @param today hari saat transaksi dicatat
 */
async function readShipment(conn, body, today) {
    const items = readItems(body.items);
    const date = body.outbound_date;
    if (!isValidDate(date)) throw new InputError('Tanggal keluar tidak valid!');
    if (date < today) throw new InputError('Tanggal keluar tidak boleh mundur. Pilih hari ini atau tanggal berikutnya!');
    const deliveryNumber = clean(body.delivery_number, 100, 'Nomor surat jalan');

    // Dari: kantor, atau salah satu gudang. Kosong = kiriman Desktop lama; stoknya diambil dari lokasi utama tiap barang.
    let origin = { name: COMPANY.name, address: COMPANY.address };
    let originId = null;
    if (body.origin_location_id) {
        const from = await findLocation(conn, body.origin_location_id, 'Gudang asal tidak ditemukan!');
        originId = from.location_id;
        if (!from.is_office) origin = { name: `${COMPANY.name} - ${from.name}`.slice(0, 150), address: from.address || null };
    }

    // Kepada: pelanggan, atau gudang sendiri
    let customer = null, locationId = null, locationName = null, destination = clean(body.destination, 255, 'Alamat tujuan');
    if (body.send_to === 'location') {
        const to = await findLocation(conn, body.location_id, 'Pilih gudang tujuan!');
        if (to.location_id === originId) throw new InputError('Gudang asal dan tujuan tidak boleh sama!');
        locationId = to.location_id;
        locationName = to.name;
        destination = destination || to.address || null;
    } else {
        customer = clean(body.customer_name, 150, 'Nama pelanggan');
        if (!customer) throw new InputError('Nama pelanggan wajib diisi!');
    }
    return { items, date, deliveryNumber, origin, originId, customer, locationId, locationName, destination };
}

/** Jalankan fn dengan satu koneksi. Bila ada nomor surat jalan, satu per satu supaya dua simpan bersamaan tidak memakai nomor yang sama. */
async function withDeliveryLock(deliveryNumber, fn) {
    const conn = await getPool().getConnection();
    let locked = false;
    try {
        if (String(deliveryNumber || '').trim()) {
            const [[lock]] = await conn.query("SELECT GET_LOCK('stockkeeping_delivery_number', 5) AS ok");
            if (lock.ok !== 1) throw new BusyError('Server sedang sibuk, coba simpan lagi!');
            locked = true;
        }
        return await fn(conn);
    } finally {
        if (locked) await conn.query("DO RELEASE_LOCK('stockkeeping_delivery_number')").catch(() => conn.destroy());
        conn.release();
    }
}

/**
 * Simpan satu pengiriman berisi satu atau banyak barang di dalam transaksi milik pemanggil (lewat withDeliveryLock).
 * @param recordedAt detik UNIX saat dicatat offline; null = dicatat sekarang
 */
async function save(conn, body, { recordedAt = null } = {}) {
    const s = await readShipment(conn, body, todayWIB(recordedAt ? new Date(recordedAt * 1000) : undefined));
    if (s.deliveryNumber) {
        const [used] = await conn.query('SELECT 1 FROM outbounds WHERE delivery_number = ? LIMIT 1', [s.deliveryNumber]);
        if (used.length) throw new InputError(`Nomor surat jalan ${s.deliveryNumber} sudah dipakai!`);
    }
    const ids = s.items.map(i => i.assetId);
    const stock = await lockStock(conn, ids);
    const counted = await countedAfter(conn, ids, recordedAt);
    const legs = planLegs(s, stock, counted);

    let batchId = null;
    const skipped = new Set();
    for (const { item, from, to } of legs) {
        const [result] = await conn.query(
            `INSERT INTO outbounds (batch_id, origin_name, origin_address, origin_location_id, asset_id, location_id, customer_name, destination, delivery_number, quantity, outbound_date, purpose, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IFNULL(FROM_UNIXTIME(?), CURRENT_TIMESTAMP))`,
            [batchId, s.origin.name, s.origin.address, from, item.assetId, to, s.customer, s.destination, s.deliveryNumber, item.quantity, s.date, item.note || '', recordedAt]);
        if (batchId === null) {
            batchId = result.insertId;
            await conn.query('UPDATE outbounds SET batch_id = ? WHERE outbound_id = ?', [batchId, batchId]);
        }
        // Kirim ke gudang sendiri: stok berpindah, totalnya tetap
        for (const [locationId, change] of [[from, -item.quantity], ...(to ? [[to, item.quantity]] : [])]) {
            if (counted(item.assetId, locationId)) {
                await addLateChange(conn, item.assetId, locationId, recordedAt, change, { unix: true });
                skipped.add(stock.assets.get(item.assetId).name);
            } else {
                stock.add(item.assetId, locationId, change);
            }
        }
    }
    await stock.save(conn);
    return { batchId, message: savedMessage('Pengeluaran', s.items.length, [...skipped]) };
}

/** Catat satu pengiriman. Semua barang tersimpan atau tidak sama sekali. */
async function create(req, res) {
    const body = req.body || {};
    try {
        if (isDbConnected()) {
            const saved = await withDeliveryLock(body.delivery_number, async conn => {
                await conn.beginTransaction();
                try {
                    const result = await save(conn, body);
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
        const s = await readShipment(null, body, todayWIB());
        if (s.deliveryNumber && mockOutbounds.some(o => (o.delivery_number || '').toLowerCase() === s.deliveryNumber.toLowerCase())) {
            throw new InputError(`Nomor surat jalan ${s.deliveryNumber} sudah dipakai!`);
        }
        const stock = mockStock(_mockAssets, _mockLocations);
        const legs = planLegs(s, stock);
        const batchId = Date.now();
        mockOutbounds.unshift(...legs.map(({ item, from, to }, i) => {
            const asset = stock.assets.get(item.assetId);
            stock.add(item.assetId, from, -item.quantity);
            if (to) stock.add(item.assetId, to, item.quantity);
            return {
                outbound_id: batchId + i, batch_id: batchId, origin_name: s.origin.name, origin_address: s.origin.address, origin_location_id: from, origin_location_name: stock.name(from),
                asset_id: item.assetId, asset_name: asset.name, barcode_code: asset.barcode_code, unit: asset.unit,
                location_id: s.locationId, location_name: s.locationName, customer_name: s.customer, destination: s.destination, delivery_number: s.deliveryNumber,
                quantity: item.quantity, outbound_date: s.date, purpose: item.note || ''
            };
        }));
        await stock.save(null);
        return res.json({ success: true, message: `Pengeluaran ${s.items.length} barang berhasil dicatat (Demo)!`, id: batchId });
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        if (err instanceof BusyError) return res.status(503).json({ success: false, message: err.message });
        console.error('Outbound error:', err);
        return res.status(500).json({ success: false, message: 'Gagal mencatat pengeluaran barang.' });
    }
}

/**
 * Asal dan tujuan stok tiap barang, sekaligus memeriksa stok di lokasi asalnya.
 * counted: barang yang sudah di-opname di lokasi asal setelah dicatat; stoknya tidak dikurangi lagi, jadi tidak diperiksa.
 */
function planLegs(s, stock, counted = () => false) {
    const problems = [];
    const legs = s.items.map(item => {
        if (!stock.assets.has(item.assetId)) {
            problems.push('ada barang yang tidak ditemukan');
            return null;
        }
        const from = s.originId ?? stock.home(item.assetId);
        if (from === s.locationId) throw new InputError(`${stock.assets.get(item.assetId).name} sudah tercatat di ${stock.name(from)}, jadi tidak perlu dipindahkan.`);
        if (!counted(item.assetId, from) && stock.at(item.assetId, from) < item.quantity) problems.push(stock.describe(item.assetId, from));
        return { item, from, to: s.locationId };
    });
    if (problems.length) throw new InputError(`Stok tidak mencukupi: ${problems.join('; ')}.`);
    return legs;
}

/** Pelanggan dan alamat yang pernah dipakai (terbaru dulu), untuk saran saat mengetik. */
async function getDestinations(req, res) {
    try {
        let rows;
        if (isDbConnected()) {
            [rows] = await getPool().query(
                `SELECT customer_name, destination FROM outbounds
                 WHERE customer_name IS NOT NULL
                 GROUP BY customer_name, destination ORDER BY MAX(outbound_id) DESC LIMIT 500`);
        } else {
            rows = mockOutbounds.filter(o => o.customer_name).map(o => ({ customer_name: o.customer_name || null, destination: o.destination || null }));
        }
        return res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Destination error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memuat daftar alamat.' });
    }
}

const remove = deleteHandler({
    table: 'outbounds', idCol: 'outbound_id', sign: 1, label: 'Barang keluar',
    mockRows: mockOutbounds, mockAssets: _mockAssets, mockLocations: _mockLocations,
    // Sama dengan pengelompokan di riwayat dan surat jalan
    group: r => {
        if (r.batch_id) return ['batch_id = ?', [r.batch_id]];
        if (r.delivery_number && r.customer_name) return ['batch_id IS NULL AND delivery_number = ? AND customer_name = ?', [r.delivery_number, r.customer_name]];
        return ['outbound_id = ?', [r.outbound_id]];
    }
});

module.exports = { getAll, create, save, withDeliveryLock, remove, getDestinations };
