// Transaksi dari aplikasi Desktop, termasuk yang dicatat saat offline.
const crypto = require('crypto');
const { getPool, isDbConnected } = require('../config/database');
const { InputError, BusyError, clean } = require('../utils/items');
const { isValidDate } = require('../utils/rules');
const { withStocks } = require('../utils/stock');
const inbound = require('./inboundController');
const outbound = require('./outboundController');

const TYPES = {
    inbound: { permission: 'sub_inbound', label: 'Barang masuk', save: inbound.save, dateKey: 'inbound_date' },
    outbound: { permission: 'sub_outbound', label: 'Barang keluar', save: outbound.save, dateKey: 'outbound_date' }
};

/** JSON dengan urutan kunci tetap, supaya isi yang sama selalu menghasilkan sidik yang sama. */
function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
    return JSON.stringify(value ?? null);
}

function sendError(res, err, fallback) {
    if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
    // Gangguan sementara: Desktop menyimpan transaksinya dan mencoba lagi
    if (err instanceof BusyError || ['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(err.code)) {
        return res.status(503).json({ success: false, code: 'RETRY', message: 'Server sedang sibuk, coba lagi sebentar.' });
    }
    console.error('Sync error:', err);
    return res.status(500).json({ success: false, message: fallback });
}

/** Tanpa database transaksi hanya tersimpan di memori lalu hilang, jadi ditolak supaya tetap ada di antrean Desktop. */
function requireDb(req, res, next) {
    if (isDbConnected()) return next();
    // isOfflineMode: server menyala tanpa database sejak awal, jadi perlu dijalankan ulang (tidak pulih sendiri)
    return res.status(503).json({ success: false, code: 'RETRY', isOfflineMode: true, message: 'Database server sedang tidak terhubung.' });
}

/** GET /sync/ping: memastikan server, sesi, dan database benar-benar siap. Dipakai Desktop untuk tahu kapan tersambung lagi. */
async function ping(req, res) {
    try {
        await getPool().query('SELECT 1');
        res.json({ success: true });
    } catch (err) {
        res.status(503).json({ success: false, code: 'RETRY', message: 'Database server sedang tidak terhubung.' });
    }
}

function readEnvelope(body) {
    const { client_code: code, type, payload, recorded_at: recordedAt, sent_at: sentAt, offline } = body || {};
    if (typeof code !== 'string' || !/^[A-Za-z0-9-]{16,64}$/.test(code)) throw new InputError('Kode transaksi tidak valid!');
    if (!Object.hasOwn(TYPES, type)) throw new InputError('Jenis transaksi tidak dikenal!');
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new InputError('Isi transaksi tidak valid!');
    if (typeof offline !== 'boolean') throw new InputError('Penanda offline wajib diisi!');
    const recorded = Date.parse(recordedAt), sent = Date.parse(sentAt);
    if (offline && (Number.isNaN(recorded) || Number.isNaN(sent))) throw new InputError('Waktu pencatatan tidak valid!');
    return { code, type, payload, offline, ageSec: offline ? Math.max(0, Math.round((sent - recorded) / 1000)) : 0 };
}

const statusBody = row => ({
    success: true, status: row.status, id: row.batch_id,
    message: { applied: 'Transaksi sudah tercatat.', review: 'Transaksi menunggu pemeriksaan admin.', rejected: 'Transaksi ditolak admin.' }[row.status],
    reason: row.status === 'rejected' ? row.review_note : row.reason
});

/**
 * POST /sync/transactions
 * { client_code, type, payload, offline, recorded_at, sent_at }; payload sama dengan POST /inbounds atau /outbounds.
 * - offline = false: isian yang salah langsung ditolak (400) seperti di Web.
 * - offline = true : barangnya sudah telanjur berpindah, jadi yang tidak bisa disimpan masuk "Perlu Diperiksa".
 * Kode yang sama hanya diproses sekali; kiriman ulang mendapat status terakhirnya.
 */
async function receive(req, res) {
    try {
        const { code, type, payload, offline, ageSec } = readEnvelope(req.body);
        const kind = TYPES[type];
        if (!req.user.permissions.includes(kind.permission)) {
            return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Anda tidak memiliki hak akses untuk fitur ini.' });
        }
        const hash = crypto.createHash('sha256').update(`${type}|${canonical(payload)}`).digest('hex');

        const result = await outbound.withDeliveryLock(type === 'outbound' && payload.delivery_number, async conn => {
            // Umur dihitung dari dua waktu jam Desktop, jadi jam komputer yang meleset tidak berpengaruh
            const [[{ now }]] = await conn.query('SELECT UNIX_TIMESTAMP() AS now');
            const recordedAt = Number(now) - ageSec;
            await conn.beginTransaction();
            try {
                try {
                    await conn.query(
                        `INSERT INTO sync_transactions (client_code, type, payload, payload_hash, status, user_id, user_name, recorded_at)
                         VALUES (?, ?, ?, ?, 'review', ?, ?, FROM_UNIXTIME(?))`,
                        [code, type, JSON.stringify(payload), hash, req.user.userId, req.user.name, recordedAt]);
                } catch (err) {
                    if (err.code !== 'ER_DUP_ENTRY') throw err;
                    await conn.rollback();
                    const [[row]] = await conn.query('SELECT * FROM sync_transactions WHERE client_code = ?', [code]);
                    if (row.payload_hash !== hash || row.user_id !== req.user.userId) return { conflict: true };
                    return { body: { ...statusBody(row), duplicate: true } };
                }

                await conn.query('SAVEPOINT sebelum_simpan');
                try {
                    const saved = await kind.save(conn, payload, { recordedAt: offline ? recordedAt : null, userName: req.user.name });
                    await conn.query("UPDATE sync_transactions SET status = 'applied', batch_id = ? WHERE client_code = ?", [saved.batchId, code]);
                    await conn.commit();
                    return { body: { success: true, status: 'applied', id: saved.batchId, message: saved.message } };
                } catch (err) {
                    if (!(err instanceof InputError) || !offline) throw err;
                    await conn.query('ROLLBACK TO SAVEPOINT sebelum_simpan');
                    await conn.query('UPDATE sync_transactions SET reason = ? WHERE client_code = ?', [err.message.slice(0, 1000), code]);
                    await conn.commit();
                    return { body: statusBody({ status: 'review', batch_id: null, reason: err.message }) };
                }
            } catch (err) {
                await conn.rollback();
                throw err;
            }
        });
        if (result.conflict) return res.status(409).json({ success: false, code: 'CODE_USED', message: 'Kode transaksi sudah dipakai untuk isi yang berbeda!' });
        return res.json(result.body);
    } catch (err) {
        return sendError(res, err, 'Gagal menerima transaksi.');
    }
}

/** Daftar "Perlu Diperiksa" dan keputusan terakhir, lengkap dengan nama barang dan stok sekarang. */
async function getReview(req, res) {
    try {
        if (!isDbConnected()) return res.json({ success: true, pending: [], history: [] });
        const pool = getPool();
        const [pending] = await pool.query("SELECT * FROM sync_transactions WHERE status = 'review' ORDER BY recorded_at, sync_id");
        const [history] = await pool.query('SELECT * FROM sync_transactions WHERE reviewed_at IS NOT NULL ORDER BY reviewed_at DESC, sync_id DESC LIMIT 20');
        const rows = [...pending, ...history].map(r => ({ ...r, payload: JSON.parse(r.payload) }));

        const ids = pick => [...new Set(rows.flatMap(pick).map(Number).filter(Number.isSafeInteger))];
        const lookup = async (sql, list) => (list.length ? (await pool.query(sql, [list]))[0] : []);
        const itemsOf = r => (Array.isArray(r.payload.items) ? r.payload.items : []);
        const [assets, suppliers, locations] = await Promise.all([
            lookup('SELECT asset_id, asset_id AS id, name, barcode_code, unit, quantity, location_id, is_deleted FROM assets WHERE asset_id IN (?)', ids(r => itemsOf(r).map(i => i?.asset_id)))
                .then(rows => withStocks(pool, rows)),
            lookup('SELECT supplier_id AS id, name FROM suppliers WHERE supplier_id IN (?)', ids(r => [r.payload.supplier_id])),
            lookup('SELECT location_id AS id, name FROM locations WHERE location_id IN (?)', ids(r => [r.payload.location_id, r.payload.origin_location_id]))
        ]);
        const find = (list, id) => list.find(x => x.id === Number(id));

        // Barang keluar dibandingkan dengan stok di lokasi asalnya; kiriman lama tanpa lokasi memakai lokasi utama barang
        const stockAt = (r, a) => {
            if (r.type === 'inbound') return a.quantity;
            const from = Number(r.payload.origin_location_id || a.location_id);
            return a.stocks.find(s => s.location_id === from)?.quantity || 0;
        };
        const elsewhere = (r, a) => {
            const from = Number(r.payload.origin_location_id || a.location_id);
            return r.type === 'inbound' ? [] : a.stocks.filter(s => s.location_id !== from);
        };

        const shape = r => {
            const p = r.payload;
            return {
                sync_id: r.sync_id, type: r.type, status: r.status, reason: r.reason, user_name: r.user_name,
                recorded_at: r.recorded_at, received_at: r.received_at, reviewed_by: r.reviewed_by, reviewed_at: r.reviewed_at, review_note: r.review_note,
                date: p[TYPES[r.type].dateKey] || null,
                number: (r.type === 'inbound' ? p.doc_number : p.delivery_number) || null,
                origin: find(locations, p.origin_location_id)?.name || null,
                party: r.type === 'inbound' ? find(suppliers, p.supplier_id)?.name || null
                    : p.send_to === 'location' ? find(locations, p.location_id)?.name || null : p.customer_name || null,
                address: p.destination || null,
                items: itemsOf(r).map(i => {
                    const a = find(assets, i?.asset_id);
                    return {
                        name: a ? a.name : 'Barang tidak ditemukan', barcode_code: a?.barcode_code || null, unit: a?.unit || 'pcs',
                        quantity: i?.quantity, note: i?.note || null, stock: a && !a.is_deleted ? stockAt(r, a) : null, elsewhere: a ? elsewhere(r, a) : []
                    };
                })
            };
        };
        return res.json({ success: true, pending: rows.slice(0, pending.length).map(shape), history: rows.slice(pending.length).map(shape) });
    } catch (err) {
        return sendError(res, err, 'Gagal memuat daftar pemeriksaan.');
    }
}

const DONE = 'Transaksi ini sudah diputuskan admin lain. Muat ulang halaman!';

async function lockPending(conn, id) {
    const [[row]] = await conn.query('SELECT *, UNIX_TIMESTAMP(recorded_at) AS recorded_unix FROM sync_transactions WHERE sync_id = ? FOR UPDATE', [id]);
    if (!row) throw new InputError('Transaksi tidak ditemukan!');
    if (row.status !== 'review') throw new InputError(DONE);
    return row;
}

/** Proses lagi. Tanggal dan nomor surat jalan boleh diganti; pencatat dan waktu catatnya tetap yang asli. */
async function process(req, res) {
    const id = Number(req.params.id);
    try {
        if (!Number.isSafeInteger(id)) throw new InputError('Transaksi tidak ditemukan!');
        const { date, delivery_number: number } = req.body || {};
        const newNumber = clean(number, 100, 'Nomor surat jalan');
        if (date && !isValidDate(date)) throw new InputError('Tanggal tidak valid!');

        const [[preview]] = await getPool().query('SELECT type, payload FROM sync_transactions WHERE sync_id = ?', [id]);
        if (!preview) throw new InputError('Transaksi tidak ditemukan!');
        const isOutbound = preview.type === 'outbound';
        const lockNumber = isOutbound && (newNumber || JSON.parse(preview.payload).delivery_number);

        const message = await outbound.withDeliveryLock(lockNumber, async conn => {
            await conn.beginTransaction();
            try {
                const row = await lockPending(conn, id);
                const kind = TYPES[row.type];
                const payload = JSON.parse(row.payload);
                const changes = [];
                if (date && date !== payload[kind.dateKey]) {
                    changes.push(`Tanggal diganti dari ${payload[kind.dateKey] || '-'} ke ${date}`);
                    payload[kind.dateKey] = date;
                }
                if (isOutbound && newNumber && newNumber !== payload.delivery_number) {
                    changes.push(`Nomor surat jalan diganti dari ${payload.delivery_number || '-'} ke ${newNumber}`);
                    payload.delivery_number = newNumber;
                }
                const saved = await kind.save(conn, payload, { recordedAt: Number(row.recorded_unix), userName: row.user_name });
                await conn.query(
                    "UPDATE sync_transactions SET status = 'applied', batch_id = ?, payload = ?, reviewed_by = ?, reviewed_at = NOW(), review_note = ? WHERE sync_id = ?",
                    [saved.batchId, JSON.stringify(payload), req.user.name, changes.join('. ').slice(0, 500) || null, id]);
                await conn.commit();
                return saved.message;
            } catch (err) {
                await conn.rollback();
                // Alasannya bisa sudah berbeda dari saat pertama diterima
                if (err instanceof InputError && err.message !== DONE) {
                    await conn.query("UPDATE sync_transactions SET reason = ? WHERE sync_id = ? AND status = 'review'", [err.message.slice(0, 1000), id]);
                }
                throw err;
            }
        });
        return res.json({ success: true, message });
    } catch (err) {
        return sendError(res, err, 'Gagal memproses transaksi.');
    }
}

/** Tolak: transaksi tidak dicatat dan stok tidak berubah. Alasannya wajib supaya pencatat tahu. */
async function reject(req, res) {
    try {
        const id = Number(req.params.id);
        if (!Number.isSafeInteger(id)) throw new InputError('Transaksi tidak ditemukan!');
        const note = clean(req.body?.note, 500, 'Alasan');
        if (!note) throw new InputError('Alasan penolakan wajib diisi!');
        const [result] = await getPool().query(
            "UPDATE sync_transactions SET status = 'rejected', reviewed_by = ?, reviewed_at = NOW(), review_note = ? WHERE sync_id = ? AND status = 'review'",
            [req.user.name, note, id]);
        if (!result.affectedRows) throw new InputError(DONE);
        return res.json({ success: true, message: 'Transaksi ditolak. Stok tidak berubah.' });
    } catch (err) {
        return sendError(res, err, 'Gagal menolak transaksi.');
    }
}

module.exports = { requireDb, ping, receive, getReview, process, reject };
