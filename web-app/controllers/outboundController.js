const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount, syncStatus } = require('../utils/rules');
const { InputError, clean, readItems } = require('../utils/items');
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
                SELECT o.*, a.name AS asset_name, a.barcode_code, a.unit, l.name AS location_name
                FROM outbounds o
                JOIN assets a ON o.asset_id = a.asset_id
                LEFT JOIN locations l ON o.location_id = l.location_id
                WHERE a.name LIKE ? OR a.barcode_code LIKE ? OR l.name LIKE ? OR o.customer_name LIKE ? OR o.delivery_number LIKE ? OR o.destination LIKE ?
                ORDER BY o.outbound_date DESC, IFNULL(o.batch_id, o.outbound_id) DESC, o.outbound_id ASC
            `;
            const q = `%${search}%`;
            const [rows] = await pool.query(sql, [q, q, q, q, q, q]);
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

async function findLocation(id, message) {
    const locationId = parseCount(id, 1);
    let row;
    if (locationId !== null && isDbConnected()) {
        [[row]] = await getPool().query('SELECT location_id, name, address FROM locations WHERE location_id = ? AND is_deleted = 0', [locationId]);
    } else if (locationId !== null) {
        row = _mockLocations.find(l => l.location_id === locationId && l.is_deleted === 0);
    }
    if (!row) throw new InputError(message);
    return row;
}

/**
 * Catat satu pengiriman berisi satu atau banyak barang. Semua barang tersimpan atau tidak sama sekali.
 * Alamat asal dan tujuan disalin, supaya surat jalan lama tidak berubah saat alamat lokasi diperbarui.
 */
async function create(req, res) {
    const body = req.body || {};
    try {
        const items = readItems(body.items);
        const date = body.outbound_date;
        if (!isValidDate(date)) throw new InputError('Tanggal keluar tidak valid!');
        if (date < todayWIB()) throw new InputError('Tanggal keluar tidak boleh mundur. Pilih hari ini atau tanggal berikutnya!');
        const deliveryNumber = clean(body.delivery_number, 100, 'Nomor surat jalan');

        // Dari: kantor pusat, atau salah satu gudang
        let origin = { name: COMPANY.name, address: COMPANY.address };
        let originId = null;
        if (body.origin_location_id) {
            const from = await findLocation(body.origin_location_id, 'Gudang asal tidak ditemukan!');
            originId = from.location_id;
            origin = { name: `${COMPANY.name} - ${from.name}`.slice(0, 150), address: from.address || null };
        }

        // Kepada: pelanggan, atau gudang sendiri
        let customer = null, locationId = null, locationName = null, destination = clean(body.destination, 255, 'Alamat tujuan');
        if (body.send_to === 'location') {
            const to = await findLocation(body.location_id, 'Pilih gudang tujuan!');
            if (to.location_id === originId) throw new InputError('Gudang asal dan tujuan tidak boleh sama!');
            locationId = to.location_id;
            locationName = to.name;
            destination = destination || to.address || null;
        } else {
            customer = clean(body.customer_name, 150, 'Nama pelanggan');
            if (!customer) throw new InputError('Nama pelanggan wajib diisi!');
        }

        if (isDbConnected()) {
            const conn = await getPool().getConnection();
            try {
                if (deliveryNumber) {
                    // Satu per satu, supaya dua simpan bersamaan tidak lolos cek nomor yang sama
                    const [[lock]] = await conn.query("SELECT GET_LOCK('stockkeeping_delivery_number', 5) AS ok");
                    if (lock.ok !== 1) throw new InputError('Server sedang sibuk, coba simpan lagi!');
                }
                await conn.beginTransaction();
                if (deliveryNumber) {
                    const [used] = await conn.query('SELECT 1 FROM outbounds WHERE delivery_number = ? LIMIT 1', [deliveryNumber]);
                    if (used.length) throw new InputError(`Nomor surat jalan ${deliveryNumber} sudah dipakai!`);
                }
                // Kunci dengan urutan tetap supaya dua transaksi tidak saling menunggu
                const ids = items.map(i => i.assetId).sort((x, y) => x - y);
                const [assets] = await conn.query('SELECT asset_id, name, unit, quantity, status FROM assets WHERE asset_id IN (?) AND is_deleted = 0 ORDER BY asset_id FOR UPDATE', [ids]);
                const byId = new Map(assets.map(a => [a.asset_id, a]));
                checkStock(items, byId);

                let batchId = null;
                for (const item of items) {
                    const asset = byId.get(item.assetId);
                    const [result] = await conn.query(
                        `INSERT INTO outbounds (batch_id, origin_name, origin_address, asset_id, location_id, customer_name, destination, delivery_number, quantity, outbound_date, purpose)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [batchId, origin.name, origin.address, item.assetId, locationId, customer, destination, deliveryNumber, item.quantity, date, item.note || '']);
                    if (batchId === null) {
                        batchId = result.insertId;
                        await conn.query('UPDATE outbounds SET batch_id = ? WHERE outbound_id = ?', [batchId, batchId]);
                    }
                    const left = asset.quantity - item.quantity;
                    await conn.query('UPDATE assets SET quantity = ?, status = ? WHERE asset_id = ?', [left, syncStatus(asset.status, left), item.assetId]);
                }
                await conn.commit();
                return res.json({ success: true, message: `Pengeluaran ${items.length} barang berhasil dicatat!`, id: batchId });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                if (deliveryNumber) await conn.query("DO RELEASE_LOCK('stockkeeping_delivery_number')").catch(() => conn.destroy());
                conn.release();
            }
        }

        // Mode demo
        if (deliveryNumber && mockOutbounds.some(o => (o.delivery_number || '').toLowerCase() === deliveryNumber.toLowerCase())) {
            throw new InputError(`Nomor surat jalan ${deliveryNumber} sudah dipakai!`);
        }
        const byId = new Map(_mockAssets.filter(a => a.is_deleted === 0).map(a => [a.asset_id, a]));
        checkStock(items, byId);
        const batchId = Date.now();
        mockOutbounds.unshift(...items.map((item, i) => {
            const asset = byId.get(item.assetId);
            asset.quantity -= item.quantity;
            asset.status = syncStatus(asset.status, asset.quantity);
            return {
                outbound_id: batchId + i, batch_id: batchId, origin_name: origin.name, origin_address: origin.address,
                asset_id: item.assetId, asset_name: asset.name, barcode_code: asset.barcode_code, unit: asset.unit,
                location_id: locationId, location_name: locationName, customer_name: customer, destination, delivery_number: deliveryNumber,
                quantity: item.quantity, outbound_date: date, purpose: item.note || ''
            };
        }));
        return res.json({ success: true, message: `Pengeluaran ${items.length} barang berhasil dicatat (Demo)!`, id: batchId });
    } catch (err) {
        if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
        console.error('Outbound error:', err);
        return res.status(500).json({ success: false, message: 'Gagal mencatat pengeluaran barang.' });
    }
}

function checkStock(items, byId) {
    const problems = items.map(item => {
        const asset = byId.get(item.assetId);
        if (!asset) return 'ada barang yang tidak ditemukan';
        return asset.quantity < item.quantity ? `${asset.name} tersisa ${asset.quantity} ${asset.unit || 'pcs'}` : null;
    }).filter(Boolean);
    if (problems.length) throw new InputError(`Stok tidak mencukupi: ${problems.join('; ')}.`);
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
    mockRows: mockOutbounds, mockAssets: _mockAssets,
    // Sama dengan pengelompokan di riwayat dan surat jalan
    group: r => {
        if (r.batch_id) return ['batch_id = ?', [r.batch_id]];
        if (r.delivery_number && r.customer_name) return ['batch_id IS NULL AND delivery_number = ? AND customer_name = ?', [r.delivery_number, r.customer_name]];
        return ['outbound_id = ?', [r.outbound_id]];
    }
});

module.exports = { getAll, create, remove, getDestinations };
