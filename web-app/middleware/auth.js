const crypto = require('crypto');
const { getPool, isDbConnected } = require('../config/database');
const { ALL_PERMISSION_KEYS, _mockAccessRoles } = require('../controllers/accessController');
const { getDisabledModules } = require('../controllers/moduleController');

/* ==========================================================================
   Password hashing (PBKDF2-SHA256, format: pbkdf2$iter$salt$hash)
   Format ini sengaja memakai PBKDF2 karena tersedia bawaan di Node dan Java,
   sehingga aplikasi Desktop bisa memverifikasi hash yang sama.
   ========================================================================== */

const PBKDF2_PREFIX = 'pbkdf2';
const PBKDF2_ITER = 210000;
const PBKDF2_KEYLEN = 32;

function pbkdf2(password, salt, iter) {
    return new Promise((resolve, reject) => {
        crypto.pbkdf2(password, salt, iter, PBKDF2_KEYLEN, 'sha256', (err, key) => (err ? reject(err) : resolve(key)));
    });
}

async function hashPassword(plain) {
    const salt = crypto.randomBytes(16);
    const key = await pbkdf2(String(plain), salt, PBKDF2_ITER);
    return `${PBKDF2_PREFIX}$${PBKDF2_ITER}$${salt.toString('base64')}$${key.toString('base64')}`;
}

function isHashed(stored) {
    return typeof stored === 'string' && stored.startsWith(`${PBKDF2_PREFIX}$`);
}

function safeEqual(a, b) {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** Mengembalikan { ok, needsRehash } */
async function verifyPassword(plain, stored) {
    if (typeof stored !== 'string' || stored === '') return { ok: false, needsRehash: false };
    if (!isHashed(stored)) {
        // Password lama yang masih polos: cocokkan, lalu minta di-hash ulang
        return { ok: safeEqual(String(plain), stored), needsRehash: true };
    }
    const [, iterStr, saltB64, hashB64] = stored.split('$');
    const key = await pbkdf2(String(plain), Buffer.from(saltB64, 'base64'), parseInt(iterStr, 10));
    return { ok: safeEqual(key.toString('base64'), hashB64), needsRehash: false };
}

/* ==========================================================================
   Sesi: cookie bertanda tangan HMAC (HttpOnly, SameSite=Lax)
   ========================================================================== */

const COOKIE_NAME = 'sk_session';
const SESSION_TTL_SEC = 8 * 60 * 60;

let SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
    SECRET = crypto.randomBytes(32).toString('hex');
    console.warn('[Auth] SESSION_SECRET belum diisi di .env. Memakai kunci acak sementara; semua sesi akan logout setiap server restart.');
}

function sign(data) {
    return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

function createToken(userId) {
    const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC })).toString('base64url');
    return `${payload}.${sign(payload)}`;
}

function readToken(token) {
    if (typeof token !== 'string') return null;
    const [payload, sig] = token.split('.');
    if (!payload || !sig || !safeEqual(sig, sign(payload))) return null;
    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
        return data;
    } catch {
        return null;
    }
}

function parseCookies(header) {
    const out = {};
    if (!header) return out;
    header.split(';').forEach(part => {
        const i = part.indexOf('=');
        if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    });
    return out;
}

function setSessionCookie(res, userId) {
    res.append('Set-Cookie', `${COOKIE_NAME}=${createToken(userId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SEC}`);
}

function clearSessionCookie(res) {
    res.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/* ==========================================================================
   Pengguna dan izin
   ========================================================================== */

function isSuperAdmin(user) {
    return user.level === 'Administrator' ||
        (user.divisi && String(user.divisi).toLowerCase().includes('information technology'));
}

function parsePermissions(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

/** Bentuk user untuk dikirim ke klien dan dipakai middleware. */
function toSessionUser(row, rawPermissions, disabledModules = []) {
    const user = {
        userId: row.user_id,
        username: row.username,
        name: row.name,
        divisi: row.divisi || 'Umum',
        level: row.level || 'Staff',
        accessId: row.access_id
    };
    // Divisi user sudah dihapus: cabut semua akses. Jangan memakai salinan divisi/level di tabel users.
    if (row.access_id && !row.live_role_id) {
        return { ...user, divisi: 'Tanpa Divisi', level: 'Staff', permissions: [] };
    }
    const admin = isSuperAdmin(user);
    const granted = admin ? ALL_PERMISSION_KEYS : parsePermissions(rawPermissions).filter(k => ALL_PERMISSION_KEYS.includes(k));
    let permissions = granted.filter(k => !disabledModules.includes(k));
    // Menu Laporan ikut hilang kalau tidak ada satu pun laporan yang tersisa
    if (!permissions.some(k => k.startsWith('sub_report_'))) permissions = permissions.filter(k => k !== 'menu_laporan');
    // Hanya admin; sengaja bukan bagian dari ALL_PERMISSION_KEYS supaya tidak bisa diberikan lewat checklist divisi
    if (admin) permissions.push('admin_modules');
    user.permissions = permissions;
    user.disabledModules = disabledModules;
    return user;
}

/** Ambil user aktif dari DB (atau mode demo). Izin dibaca ulang setiap request. */
async function findActiveUserById(userId) {
    if (isDbConnected()) {
        const [rows] = await getPool().query(
            `SELECT u.user_id, u.username, u.name, u.access_id,
                    IFNULL(a.divisi, u.divisi) AS divisi,
                    IFNULL(a.level, u.level) AS level,
                    a.permissions, a.access_id AS live_role_id
             FROM users u
             LEFT JOIN access_roles a ON u.access_id = a.access_id AND a.is_deleted = 0
             WHERE u.user_id = ? AND u.is_active = 1`,
            [userId]
        );
        return rows.length ? toSessionUser(rows[0], rows[0].permissions, await getDisabledModules()) : null;
    }
    const { _mockUsersList } = require('../controllers/userController');
    const u = _mockUsersList.find(x => x.user_id == userId && x.is_active === 1);
    if (!u) return null;
    const role = _mockAccessRoles.find(r => r.access_id == u.access_id && r.is_deleted === 0);
    return toSessionUser({ ...u, live_role_id: role ? role.access_id : null }, role ? role.permissions : [], await getDisabledModules());
}

/* ==========================================================================
   Middleware
   ========================================================================== */

async function requireAuth(req, res, next) {
    try {
        const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
        const data = readToken(token);
        const user = data ? await findActiveUserById(data.uid) : null;
        if (!user) {
            return res.status(401).json({ success: false, code: 'UNAUTHENTICATED', message: 'Sesi berakhir. Silakan login kembali.' });
        }
        req.user = user;
        next();
    } catch (err) {
        console.error('Auth error:', err);
        res.status(500).json({ success: false, message: 'Terjadi kesalahan saat memeriksa sesi.' });
    }
}

/** Lolos jika user punya salah satu izin yang disebut. */
function requireAny(...keys) {
    return (req, res, next) => {
        if (req.user && keys.some(k => req.user.permissions.includes(k))) return next();
        res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Anda tidak memiliki hak akses untuk fitur ini.' });
    };
}

/* ==========================================================================
   Pembatas percobaan login (per IP + username, di memori)
   ========================================================================== */

const MAX_FAILS = 5;
const LOCK_MS = 10 * 60 * 1000;
const attempts = new Map();

function attemptKey(req, username) {
    return `${req.ip}|${String(username).toLowerCase()}`;
}

function isLocked(req, username) {
    const rec = attempts.get(attemptKey(req, username));
    if (!rec) return false;
    if (Date.now() - rec.first > LOCK_MS) {
        attempts.delete(attemptKey(req, username));
        return false;
    }
    return rec.count >= MAX_FAILS;
}

function recordFailure(req, username) {
    const key = attemptKey(req, username);
    const rec = attempts.get(key);
    if (!rec || Date.now() - rec.first > LOCK_MS) attempts.set(key, { count: 1, first: Date.now() });
    else rec.count++;
}

function clearFailures(req, username) {
    attempts.delete(attemptKey(req, username));
}

module.exports = {
    hashPassword,
    verifyPassword,
    setSessionCookie,
    clearSessionCookie,
    toSessionUser,
    requireAuth,
    requireAny,
    isLocked,
    recordFailure,
    clearFailures
};
