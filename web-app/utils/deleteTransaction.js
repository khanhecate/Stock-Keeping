// Hapus satu transaksi barang masuk/keluar (semua barang di dalamnya) dan kembalikan stoknya.
const { getPool, isDbConnected } = require('../config/database');
const { syncStatus } = require('./rules');
const { InputError } = require('./items');

/**
 * Stok baru tiap barang setelah transaksi dibatalkan. sign: -1 untuk barang masuk, +1 untuk barang keluar.
 * Barang yang sudah di-opname setelah transaksi dilewati: stoknya sudah mengikuti hitungan fisik.
 */
function planStock(rows, assets, sign, countedLater) {
    const plan = rows.map(r => {
        const asset = assets.get(r.asset_id);
        if (countedLater(r)) return { asset, skipped: true };
        return { asset, total: asset.quantity + sign * r.quantity, quantity: r.quantity };
    });
    const short = plan.filter(p => !p.skipped && p.total < 0);
    if (short.length) {
        const list = short.map(p => `${p.asset.name} masuk ${p.quantity}, tersisa ${p.asset.quantity}`).join('; ');
        throw new InputError(`Tidak bisa dihapus karena barangnya sudah terpakai: ${list}.`);
    }
    return plan;
}

function resultMessage(label, plan) {
    const skipped = plan.filter(p => p.skipped).map(p => p.asset.name);
    return `${label} berhasil dihapus dan stok disesuaikan.` +
        (skipped.length ? ` Stok ${skipped.join(', ')} tidak diubah karena sudah di-opname setelahnya.` : '');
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
        const [rows] = await conn.query(
            `SELECT *, EXISTS(SELECT 1 FROM stock_opnames s WHERE s.asset_id = ${table}.asset_id AND s.created_at > ${table}.created_at) AS counted
             FROM ${table} WHERE ${where} ORDER BY ${idCol} FOR UPDATE`, params);

        const ids = [...new Set(rows.map(r => r.asset_id))].sort((a, b) => a - b);
        const [assets] = await conn.query('SELECT asset_id, name, quantity, status FROM assets WHERE asset_id IN (?) ORDER BY asset_id FOR UPDATE', [ids]);
        // Catatan lama bisa memuat barang yang sama lebih dari sekali: jumlahkan dulu
        const merged = new Map();
        rows.forEach(r => {
            const key = `${r.asset_id}|${r.counted}`;
            if (merged.has(key)) merged.get(key).quantity += r.quantity;
            else merged.set(key, { ...r });
        });
        const plan = planStock([...merged.values()], new Map(assets.map(a => [a.asset_id, a])), sign, r => r.counted === 1);
        for (const p of plan.filter(x => !x.skipped)) {
            await conn.query('UPDATE assets SET quantity = ?, status = ? WHERE asset_id = ?', [p.total, syncStatus(p.asset.status, p.total), p.asset.asset_id]);
        }
        await conn.query(`DELETE FROM ${table} WHERE ${idCol} IN (?)`, [rows.map(r => r[idCol])]);
        await conn.commit();
        return resultMessage(label, plan);
    } catch (err) {
        await conn.rollback();
        throw err;
    } finally {
        conn.release();
    }
}

function deleteFromMock({ mockRows, mockAssets, idCol, id, sign, label }) {
    const main = mockRows.find(r => r[idCol] === id);
    if (!main) throw new InputError('Transaksi tidak ditemukan atau sudah dihapus!');
    const rows = mockRows.filter(r => r === main || (main.batch_id && r.batch_id === main.batch_id));
    // Data contoh bisa merujuk barang yang tidak ada; baris itu cukup dihapus
    const assets = new Map(mockAssets.map(a => [a.asset_id, a]));
    const plan = planStock(rows.filter(r => assets.has(r.asset_id)), assets, sign, () => false);
    plan.forEach(p => {
        p.asset.quantity = p.total;
        p.asset.status = syncStatus(p.asset.status, p.total);
    });
    rows.forEach(r => mockRows.splice(mockRows.indexOf(r), 1));
    return resultMessage(label, plan);
}

/** Buat handler DELETE untuk satu jenis transaksi. */
function deleteHandler(options) {
    return async (req, res) => {
        try {
            const id = Number(req.params.id);
            if (!Number.isSafeInteger(id) || id < 1) throw new InputError('Transaksi tidak ditemukan atau sudah dihapus!');
            const message = isDbConnected() ? await deleteFromDb({ ...options, id }) : deleteFromMock({ ...options, id });
            console.log(`[Hapus] ${options.label} #${id} oleh ${req.user.username}`);
            return res.json({ success: true, message });
        } catch (err) {
            if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
            console.error('Delete transaction error:', err);
            return res.status(500).json({ success: false, message: `Gagal menghapus ${options.label.toLowerCase()}.` });
        }
    };
}

module.exports = { deleteHandler };
