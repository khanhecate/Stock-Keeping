const { getPool, isDbConnected } = require('../config/database');
const { _mockAccessRoles } = require('./accessController');
const { getDisabledModules } = require('./moduleController');
const {
    hashPassword, verifyPassword, setSessionCookie, clearSessionCookie, toSessionUser,
    isLocked, recordFailure, clearFailures
} = require('../middleware/auth');

/** Cari user aktif berdasarkan username, lengkap dengan password tersimpan. */
async function findUserForLogin(username) {
    if (isDbConnected()) {
        const [rows] = await getPool().query(
            `SELECT u.user_id, u.username, u.password, u.name, u.access_id,
                    IFNULL(a.divisi, u.divisi) AS divisi,
                    IFNULL(a.level, u.level) AS level,
                    a.permissions, a.access_id AS live_role_id
             FROM users u
             LEFT JOIN access_roles a ON u.access_id = a.access_id AND a.is_deleted = 0
             WHERE u.username = ? AND u.is_active = 1`,
            [username]
        );
        return rows[0] ? { row: rows[0], permissions: rows[0].permissions } : null;
    }
    // Mode demo (DB mati)
    const { _mockUsersList } = require('./userController');
    const u = _mockUsersList.find(x => x.username === username && x.is_active === 1);
    if (!u) return null;
    const role = _mockAccessRoles.find(r => r.access_id == u.access_id && r.is_deleted === 0);
    u.live_role_id = role ? role.access_id : null;
    return { row: u, permissions: role ? role.permissions : [] };
}

// isOfflineMode juga dikirim saat gagal: mode demo hanya mengenal akun contoh, jadi penolakannya bukan tentang akun asli
async function login(req, res) {
    const { username, password } = req.body || {};
    if (!username || !password) {
        return res.status(400).json({ success: false, message: 'Username dan Password wajib diisi!' });
    }
    if (isLocked(req, username)) {
        return res.status(429).json({ success: false, isOfflineMode: !isDbConnected(), message: 'Terlalu banyak percobaan gagal. Coba lagi dalam 10 menit.' });
    }

    try {
        const found = await findUserForLogin(String(username));
        const check = found ? await verifyPassword(password, found.row.password) : { ok: false };

        if (!check.ok) {
            recordFailure(req, username);
            return res.status(401).json({ success: false, isOfflineMode: !isDbConnected(), message: 'Username atau Password salah!' });
        }
        clearFailures(req, username);

        // Password lama (polos) di-hash saat login berhasil pertama kali
        if (check.needsRehash) {
            const hashed = await hashPassword(password);
            if (isDbConnected()) {
                await getPool().query('UPDATE users SET password = ? WHERE user_id = ?', [hashed, found.row.user_id]);
            } else {
                found.row.password = hashed;
            }
        }

        setSessionCookie(res, found.row.user_id);
        return res.json({
            success: true,
            message: isDbConnected() ? 'Login berhasil!' : 'Login berhasil (Mode Offline/Demo)',
            user: toSessionUser(found.row, found.permissions, await getDisabledModules()),
            isOfflineMode: !isDbConnected()
        });
    } catch (err) {
        console.error('Login error:', err);
        return res.status(500).json({ success: false, message: 'Terjadi kesalahan sistem saat proses autentikasi.' });
    }
}

function logout(req, res) {
    clearSessionCookie(res);
    return res.json({ success: true, message: 'Anda telah keluar.' });
}

/** Data user yang sedang login (izin dibaca ulang dari DB di middleware). */
function me(req, res) {
    return res.json({ success: true, user: req.user });
}

/** Cek status server, boleh diakses tanpa login. */
function getProfile(req, res) {
    return res.json({
        success: true,
        isDbConnected: isDbConnected(),
        serverTime: new Date().toISOString()
    });
}

module.exports = { login, logout, me, getProfile };
