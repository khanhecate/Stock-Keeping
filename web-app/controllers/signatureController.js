const { getPool, isDbConnected } = require('../config/database');
const { inspectImage } = require('../utils/image');

const demoStore = new Map(); // mode demo tanpa database

/** Tanda tangan milik satu user, atau null. */
async function findByUser(userId) {
    if (isDbConnected()) {
        const [rows] = await getPool().query('SELECT mime, image FROM user_signatures WHERE user_id = ?', [userId]);
        return rows[0] || null;
    }
    return demoStore.get(userId) || null;
}

/* Setiap handler hanya menyentuh tanda tangan milik user yang sedang login (req.user). */

async function get(req, res) {
    try {
        const sig = await findByUser(req.user.userId);
        if (!sig) return res.status(404).json({ success: false, message: 'Belum ada tanda tangan.' });
        res.set({ 'Content-Type': sig.mime, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        return res.send(sig.image);
    } catch (err) {
        console.error('Signature error:', err);
        return res.status(500).json({ success: false, message: 'Gagal membaca tanda tangan.' });
    }
}

async function save(req, res) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ success: false, message: 'File harus berupa gambar PNG atau JPG.' });
    }
    let mime;
    try {
        mime = inspectImage(req.body);
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
    try {
        if (isDbConnected()) {
            await getPool().query(
                'INSERT INTO user_signatures (user_id, mime, image) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE mime = VALUES(mime), image = VALUES(image)',
                [req.user.userId, mime, req.body]);
        } else {
            demoStore.set(req.user.userId, { mime, image: req.body });
        }
        return res.json({ success: true, message: 'Tanda tangan berhasil disimpan.' });
    } catch (err) {
        console.error('Signature error:', err);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan tanda tangan.' });
    }
}

async function remove(req, res) {
    try {
        if (isDbConnected()) await getPool().query('DELETE FROM user_signatures WHERE user_id = ?', [req.user.userId]);
        else demoStore.delete(req.user.userId);
        return res.json({ success: true, message: 'Tanda tangan dihapus.' });
    } catch (err) {
        console.error('Signature error:', err);
        return res.status(500).json({ success: false, message: 'Gagal menghapus tanda tangan.' });
    }
}

module.exports = { get, save, remove, findByUser };
