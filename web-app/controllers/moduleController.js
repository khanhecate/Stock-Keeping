const { getPool, isDbConnected } = require('../config/database');
const MODULES = require('../config/modules');

const demoDisabled = new Set(); // mode demo tanpa database

/** Kunci modul yang sedang mati, termasuk yang ikut mati karena induknya. Modul inti tidak pernah ikut. */
async function getDisabledModules() {
    let keys = [...demoDisabled];
    if (isDbConnected()) {
        const [rows] = await getPool().query('SELECT module_key FROM module_settings WHERE is_enabled = 0');
        keys = rows.map(r => r.module_key);
    }
    return MODULES.filter(m => !m.core && (keys.includes(m.key) || keys.includes(m.follows))).map(m => m.key);
}

/** Peringatan berdasarkan isi database saat ini (mis. masih ada barang yang dipinjam). */
async function liveWarnings(key) {
    if (!isDbConnected()) return [];
    const count = async (sql, params) => Number((await getPool().query(sql, params))[0][0].n || 0);
    const out = [];

    if (key === 'sub_loan') {
        const loans = await count("SELECT COUNT(*) AS n FROM loans WHERE status = 'Dipinjam'");
        const items = await count("SELECT SUM(quantity) AS n FROM loans WHERE status = 'Dipinjam'");
        if (loans) out.push(`Masih ada ${loans} peminjaman aktif (${items} barang) yang belum dikembalikan. Selesaikan dulu supaya stok kembali.`);
    }
    if (key === 'sub_booking') {
        const n = await count("SELECT COUNT(*) AS n FROM meeting_bookings WHERE end_time >= NOW() AND status IN ('Pending', 'Approved')");
        if (n) out.push(`Masih ada ${n} booking yang akan datang. Jadwalnya tidak bisa dilihat lagi oleh pengguna.`);
    }
    const users = await count(
        `SELECT COUNT(*) AS n FROM users u JOIN access_roles a ON u.access_id = a.access_id AND a.is_deleted = 0
         WHERE u.is_active = 1 AND (a.level = 'Administrator' OR a.divisi LIKE '%information technology%' OR a.permissions LIKE ?)`,
        [`%"${key}"%`]);
    if (users) out.push(`${users} user aktif yang punya izin modul ini akan langsung kehilangan aksesnya.`);
    return out;
}

async function getAll(req, res) {
    try {
        const disabled = await getDisabledModules();
        const data = await Promise.all(MODULES.map(async m => ({
            ...m,
            enabled: !disabled.includes(m.key),
            offBecauseOf: disabled.includes(m.follows) ? MODULES.find(x => x.key === m.follows).label : null,
            warnings: m.core || disabled.includes(m.key) ? [] : await liveWarnings(m.key)
        })));
        return res.json({ success: true, data });
    } catch (err) {
        console.error('Module error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memuat pengaturan modul.' });
    }
}

async function update(req, res) {
    const mod = MODULES.find(m => m.key === req.params.key);
    const { enabled, acknowledged } = req.body || {};
    if (!mod) return res.status(404).json({ success: false, message: 'Modul tidak dikenal!' });
    if (typeof enabled !== 'boolean') return res.status(400).json({ success: false, message: 'Status modul tidak valid!' });
    if (mod.core) return res.status(400).json({ success: false, message: `${mod.label} adalah modul inti dan tidak bisa dinonaktifkan!` });

    try {
        if (enabled && mod.follows && (await getDisabledModules()).includes(mod.follows)) {
            const parent = MODULES.find(m => m.key === mod.follows).label;
            return res.status(400).json({ success: false, message: `Aktifkan ${parent} dulu, karena ${mod.label} mengikutinya.` });
        }
        // Mematikan modul wajib lewat konfirmasi yang menampilkan akibatnya
        if (!enabled && acknowledged !== true) {
            return res.status(409).json({
                success: false, code: 'NEEDS_ACK', message: 'Konfirmasi dulu akibat menonaktifkan modul ini.',
                links: mod.links || [], warnings: await liveWarnings(mod.key)
            });
        }
        if (isDbConnected()) {
            await getPool().query(
                `INSERT INTO module_settings (module_key, is_enabled, updated_by) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE is_enabled = VALUES(is_enabled), updated_by = VALUES(updated_by)`,
                [mod.key, enabled ? 1 : 0, req.user.name]);
        } else if (enabled) {
            demoDisabled.delete(mod.key);
        } else {
            demoDisabled.add(mod.key);
        }
        return res.json({ success: true, message: `Modul ${mod.label} ${enabled ? 'diaktifkan' : 'dinonaktifkan'}.` });
    } catch (err) {
        console.error('Module error:', err);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan modul.' });
    }
}

module.exports = { getAll, update, getDisabledModules };
