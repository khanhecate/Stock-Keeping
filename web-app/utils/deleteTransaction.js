// Hapus satu transaksi barang masuk/keluar (semua barang di dalamnya) dan kembalikan stoknya.
const { getPool, isDbConnected } = require('../config/database');
const { InputError } = require('./items');
const { addLateChange } = require('./opname');
const { lockStock, mockStock } = require('./stock');

/**
 * Batalkan pengaruh tiap baris pada stok di lokasinya. sign: -1 untuk barang masuk, +1 untuk barang keluar.
 * Lokasi yang sudah di-opname setelah transaksi dilewati: stoknya sudah mengikuti hitungan fisik.
 * Mengembalikan bagian yang dilewati. allowShort: stok boleh minus sementara karena akan diisi lagi (revisi).
 */
function reverseStock(rows, stock, sign, countedLater, { allowShort = false } = {}) {
    const skipped = [];
    const reduced = new Map();
    for (const r of rows) {
        const transfer = sign > 0 && r.origin_location_id && r.location_id;
        // Catatan lama tidak menyimpan lokasi: pakai lokasi utama barang. Kiriman lama ke gudang sendiri dulu mengurangi total, jadi totalnya dikembalikan.
        const own = (sign > 0 ? r.origin_location_id : r.location_id) || stock.home(r.asset_id);
        const legs = [[sign > 0 ? stock.active(own) : own, sign * r.quantity], ...(transfer ? [[r.location_id, -r.quantity]] : [])];
        for (const [locationId, change] of legs) {
            if (countedLater(r, locationId)) {
                skipped.push({ row: r, locationId, change });
                continue;
            }
            stock.add(r.asset_id, locationId, change);
            if (change < 0) reduced.set(`${r.asset_id}|${locationId}`, { assetId: r.asset_id, locationId, quantity: (reduced.get(`${r.asset_id}|${locationId}`)?.quantity || 0) - change });
        }
    }
    const short = [...reduced.values()].filter(x => stock.at(x.assetId, x.locationId) < 0);
    if (short.length && !allowShort) {
        const list = short.map(x => `${stock.assets.get(x.assetId).name} masuk ${x.quantity} ke ${stock.name(x.locationId)}, tersisa ${stock.at(x.assetId, x.locationId) + x.quantity}`).join('; ');
        throw new InputError(`Tidak bisa dihapus karena barangnya sudah terpakai: ${list}.`);
    }
    return skipped;
}

function resultMessage(label, stock, skipped) {
    const names = [...new Set(skipped.map(x => stock.assets.get(x.row.asset_id).name))];
    return `${label} berhasil dihapus dan stok disesuaikan.` +
        (names.length ? ` Stok ${names.join(', ')} tidak diubah karena sudah di-opname setelahnya.` : '');
}

/** reverseStock untuk baris dari database, termasuk mencatat bagian yang dilewati pada opname sesudahnya. Stoknya belum disimpan. */
async function reverseInDb(conn, rows, stock, sign, options) {
    const [opnames] = await conn.query('SELECT asset_id, location_id, created_at FROM stock_opnames WHERE asset_id IN (?) LOCK IN SHARE MODE', [rows.map(r => r.asset_id)]);
    const skipped = reverseStock(rows, stock, sign, (r, locationId) => opnames.some(o =>
        o.asset_id === r.asset_id && (o.location_id === null || o.location_id === locationId) && o.created_at > r.created_at), options);
    for (const x of skipped) await addLateChange(conn, x.row.asset_id, x.locationId, x.row.created_at, x.change);
    return skipped;
}

/**
 * @param table  'inbounds' | 'outbounds'
 * @param idCol  kolom id tabel itu
 * @param group  (row) => [kondisi SQL, parameter] untuk semua baris satu transaksi
 */
async function deleteFromDb({ table, idCol, id, sign, label, group }) {
    const conn = await getPool().getConnection();
    try {
        await conn.beginTransaction();
        const [[main]] = await conn.query(`SELECT * FROM ${table} WHERE ${idCol} = ? FOR UPDATE`, [id]);
        if (!main) throw new InputError('Transaksi tidak ditemukan atau sudah dihapus!');
        const [where, params] = group(main);
        const [rows] = await conn.query(`SELECT * FROM ${table} WHERE ${where} ORDER BY ${idCol} FOR UPDATE`, params);

        const ids = rows.map(r => r.asset_id);
        const stock = await lockStock(conn, ids, { withDeleted: true });
        const skipped = await reverseInDb(conn, rows, stock, sign);
        await stock.save(conn);
        await conn.query(`DELETE FROM ${table} WHERE ${idCol} IN (?)`, [rows.map(r => r[idCol])]);
        await conn.commit();
        return resultMessage(label, stock, skipped);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

async function deleteFromMock({ mockRows, mockAssets, mockLocations, idCol, id, sign, label }) {
    const main = mockRows.find(r => r[idCol] === id);
    if (!main) throw new InputError('Transaksi tidak ditemukan atau sudah dihapus!');
    const rows = mockRows.filter(r => r === main || (main.batch_id && r.batch_id === main.batch_id));
    const stock = mockStock(mockAssets, mockLocations);
    // Data contoh bisa merujuk barang yang tidak ada; baris itu cukup dihapus
    reverseStock(rows.filter(r => stock.assets.has(r.asset_id)), stock, sign, () => false);
    await stock.save(null);
    rows.forEach(r => mockRows.splice(mockRows.indexOf(r), 1));
    return resultMessage(label, stock, []);
}

/** Buat handler DELETE untuk satu jenis transaksi. */
function deleteHandler(options) {
    return async (req, res) => {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id < 1) throw new InputError('Transaksi tidak ditemukan atau sudah dihapus!');
            const message = isDbConnected() ? await deleteFromDb({ ...options, id }) : await deleteFromMock({ ...options, id });
            console.log(`[Hapus] ${options.label} #${id} oleh ${req.user.username}`);
            return res.json({ success: true, message });
        } catch (err) {
            if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
            console.error('Delete transaction error:', err);
            return res.status(500).json({ success: false, message: `Gagal menghapus ${options.label.toLowerCase()}.` });
        }
    };
}

module.exports = { deleteHandler, reverseInDb, reverseStock };
