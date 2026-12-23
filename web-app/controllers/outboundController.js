const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount } = require('../utils/rules');
const { InputError, BusyError, clean, readItems, savedMessage } = require('../utils/items');
const { countedAfter, addLateChange } = require('../utils/opname');
const { lockStock, mockStock } = require('../utils/stock');
const { deleteHandler, reverseInDb, reverseStock } = require('../utils/deleteTransaction');
const { nextNumber, peekNumber, withNumberLock } = require('../utils/docNumber');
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

/** Kunci pengelompokan baris menjadi satu surat jalan, sama dengan di riwayat. Catatan lama tidak punya batch. */
const groupKey = r => (r.batch_id ? `b${r.batch_id}` : r.customer_name ? `n${r.customer_name.toLowerCase()}` : `o${r.outbound_id}`);

/** Baris satu surat jalan menurut nomornya; [] bila belum ada. */
function oneShipment(rows, number) {
    if (new Set(rows.map(groupKey)).size > 1) throw new InputError(`Nomor ${number} dipakai di beberapa catatan lama, jadi tidak bisa direvisi. Pakai nomor lain!`);
    return rows;
}

const sameNumber = number => o => (o.delivery_number || '').toLowerCase() === number.toLowerCase();

/** Surat yang direvisi harus masih sama dengan yang dilihat pengguna. */
function checkRevised(rows, revise) {
    if (!rows.length) throw new InputError('Surat jalan yang direvisi tidak ditemukan atau sudah dihapus!');
    if (rows[0].outbound_id !== Number(revise.outbound_id) || (rows[0].revision || 0) !== Number(revise.revision)) {
        throw new InputError('Surat jalan ini baru saja diubah pengguna lain. Muat ulang isinya sebelum merevisi!');
    }
}

/**
 * Simpan satu pengiriman berisi satu atau banyak barang di dalam transaksi milik pemanggil (lewat withNumberLock).
 * @param recordedAt detik UNIX saat dicatat offline; null = dicatat sekarang
 * @param old        baris surat jalan yang digantikan (revisi): stoknya dikembalikan dulu, lalu isi baru dipotong seolah dicatat pada waktu yang sama
 */
async function save(conn, body, { recordedAt = null, old = [] } = {}) {
    const today = todayWIB(recordedAt ? new Date(recordedAt * 1000) : undefined);
    const s = await readShipment(conn, body, [today, ...old.map(r => r.outbound_date)].sort()[0]); // tanggal aslinya tetap boleh
    if (s.deliveryNumber && !old.length) {
        const [used] = await conn.query('SELECT 1 FROM outbounds WHERE delivery_number = ? LIMIT 1', [s.deliveryNumber]);
        if (used.length) throw new InputError(`Nomor surat jalan ${s.deliveryNumber} sudah dipakai!`);
    }
    const ids = s.items.map(i => i.assetId);
    const oldIds = old.map(r => r.asset_id);
    const stock = await lockStock(conn, [...ids, ...oldIds], { withDeleted: old.length > 0 });
    if (old.length) {
        if (ids.some(id => stock.assets.get(id)?.is_deleted && !oldIds.includes(id))) throw new InputError('Ada barang yang tidak ditemukan!');
        await reverseInDb(conn, old, stock, 1, { allowShort: true });
        await conn.query('DELETE FROM outbounds WHERE outbound_id IN (?)', [old.map(r => r.outbound_id)]);
    }
    const counted = await countedAfter(conn, ids, recordedAt);
    const legs = planLegs(s, stock, counted);
    const number = s.deliveryNumber || await nextNumber(conn, 'delivery', s.date);

    let batchId = null;
    const skipped = new Set();
    for (const { item, from, to } of legs) {
        const [result] = await conn.query(
            `INSERT INTO outbounds (batch_id, origin_name, origin_address, origin_location_id, asset_id, location_id, customer_name, destination, delivery_number, quantity, outbound_date, purpose, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IFNULL(FROM_UNIXTIME(?), CURRENT_TIMESTAMP))`,
            [batchId, s.origin.name, s.origin.address, from, item.assetId, to, s.customer, s.destination, number, item.quantity, s.date, item.note || '', recordedAt]);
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
    checkNotShort(stock);
    await stock.save(conn);
    return { batchId, skipped: [...skipped], message: savedMessage('Pengeluaran', s.items.length, [...skipped], number) };
}

/** Revisi pindahan gudang bisa menarik barang yang sudah terpakai di gudang tujuan. */
function checkNotShort(stock) {
    const short = [...stock.touched].flatMap(([assetId, places]) => [...places].filter(id => stock.at(assetId, id) < 0)
        .map(id => `${stock.assets.get(assetId).name} kurang ${-stock.at(assetId, id)} di ${stock.name(id)}`));
    if (short.length) throw new InputError(`Tidak bisa disimpan karena barangnya sudah terpakai: ${short.join('; ')}.`);
}

const revisedMessage = (number, revision, skipped = []) => `Surat jalan ${number} berhasil direvisi (revisi ke-${revision}) dan stok disesuaikan.` +
    (skipped.length ? ` Stok ${skipped.join(', ')} tidak diubah karena sudah di-opname setelahnya.` : '');

/** Ganti isi surat jalan yang sudah ada. Nomor dan waktu catatnya tetap; isi lamanya disimpan di outbound_revisions. */
async function revise(conn, body, userName) {
    const number = clean(body.delivery_number, 100, 'Nomor surat jalan');
    const [rows] = await conn.query('SELECT *, UNIX_TIMESTAMP(created_at) AS created_unix FROM outbounds WHERE delivery_number = ? ORDER BY outbound_id FOR UPDATE', [number]);
    const old = oneShipment(rows, number);
    checkRevised(old, body.revise);
    const { delivery_number: sameAsBefore, revision, batch_id: oldBatch } = old[0];
    await conn.query('INSERT INTO outbound_revisions (delivery_number, revision, content, revised_by) VALUES (?, ?, ?, ?)',
        [sameAsBefore, revision, JSON.stringify(old), userName]);
    const saved = await save(conn, { ...body, delivery_number: sameAsBefore }, { recordedAt: Number(old[0].created_unix), old });
    await conn.query('UPDATE outbounds SET revision = ?, revised_by = ?, revised_at = NOW() WHERE batch_id = ?', [revision + 1, userName, saved.batchId]);
    if (oldBatch) await conn.query("UPDATE sync_transactions SET batch_id = ? WHERE type = 'outbound' AND batch_id = ?", [saved.batchId, oldBatch]);
    return { batchId: saved.batchId, message: revisedMessage(sameAsBefore, revision + 1, saved.skipped) };
}

/** Nomor berikutnya untuk diisikan ke formulir. */
async function getNextNumber(req, res) {
    try {
        const date = isValidDate(req.query.date) ? req.query.date : todayWIB();
        const number = await peekNumber('delivery', date, n => mockOutbounds.some(sameNumber(n)));
        return res.json({ success: true, data: { number } });
    } catch (err) {
        console.error('Next number error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memuat nomor surat jalan.' });
    }
}

/** Isi surat jalan dengan nomor itu, atau data: null bila nomornya belum dipakai. */
async function getByNumber(req, res) {
    try {
        const number = clean(req.query.number, 100, 'Nomor surat jalan');
        let rows = [];
        if (number && isDbConnected()) {
            [rows] = await getPool().query(
                `SELECT o.*, a.name AS asset_name, a.barcode_code, a.unit, l.name AS location_name FROM outbounds o JOIN assets a ON o.asset_id = a.asset_id
                 LEFT JOIN locations l ON l.location_id = o.location_id WHERE o.delivery_number = ? ORDER BY o.outbound_id`, [number]);
        } else if (number) {
            rows = mockOutbounds.filter(sameNumber(number));
        }
        const items = oneShipment(rows, number);
        return res.json({ success: true, data: items.length ? { ...items[0], revision: items[0].revision || 0, items } : null });
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        console.error('Shipment lookup error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memeriksa nomor surat jalan.' });
    }
}

/** Catat satu pengiriman, atau revisi yang sudah ada bila body.revise = { outbound_id, revision }. Semua barang tersimpan atau tidak sama sekali. */
async function create(req, res) {
    const body = req.body || {};
    try {
        if (isDbConnected()) {
            const saved = await withNumberLock(async conn => {
                await conn.beginTransaction();
                try {
                    const result = body.revise ? await revise(conn, body, req.user.name) : await save(conn, body);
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
        const used = number => mockOutbounds.some(sameNumber(number));
        const old = body.revise ? oneShipment(mockOutbounds.filter(sameNumber(String(body.delivery_number))), body.delivery_number) : [];
        if (body.revise) checkRevised(old, body.revise);
        const s = await readShipment(null, body, [todayWIB(), ...old.map(r => r.outbound_date)].sort()[0]);
        if (s.deliveryNumber && !old.length && used(s.deliveryNumber)) {
            throw new InputError(`Nomor surat jalan ${s.deliveryNumber} sudah dipakai!`);
        }
        const stock = mockStock(_mockAssets, _mockLocations);
        reverseStock(old.filter(r => stock.assets.has(r.asset_id)), stock, 1, () => false, { allowShort: true });
        const legs = planLegs(s, stock);
        const number = old[0]?.delivery_number || s.deliveryNumber || await nextNumber(null, 'delivery', s.date, used);
        const revision = old.length ? (old[0].revision || 0) + 1 : 0;
        const batchId = Date.now();
        const added = legs.map(({ item, from, to }, i) => {
            const asset = stock.assets.get(item.assetId);
            stock.add(item.assetId, from, -item.quantity);
            if (to) stock.add(item.assetId, to, item.quantity);
            return {
                outbound_id: batchId + i, batch_id: batchId, origin_name: s.origin.name, origin_address: s.origin.address, origin_location_id: from, origin_location_name: stock.name(from),
                asset_id: item.assetId, asset_name: asset.name, barcode_code: asset.barcode_code, unit: asset.unit,
                location_id: s.locationId, location_name: s.locationName, customer_name: s.customer, destination: s.destination, delivery_number: number,
                quantity: item.quantity, outbound_date: s.date, purpose: item.note || '', revision, revised_by: revision ? req.user.name : null
            };
        });
        checkNotShort(stock);
        await stock.save(null);
        old.forEach(r => mockOutbounds.splice(mockOutbounds.indexOf(r), 1));
        mockOutbounds.unshift(...added);
        if (revision) return res.json({ success: true, message: revisedMessage(number, revision), id: batchId });
        return res.json({ success: true, message: `Pengeluaran ${s.items.length} barang berhasil dicatat (Demo)!${number ? ` Nomor: ${number}.` : ''}`, id: batchId });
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

module.exports = { getAll, create, save, remove, getDestinations, getNextNumber, getByNumber };
