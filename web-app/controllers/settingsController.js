const fs = require('fs');
const path = require('path');
const { getPool, isDbConnected } = require('../config/database');
const { inspectImage } = require('../utils/image');
const { parseCount } = require('../utils/rules');
const { InputError } = require('../utils/items');
const COMPANY = require('../public/js/company');
const { check } = require('../public/js/numbering');

const DEFAULT_LOGO = { mime: 'image/png', image: fs.readFileSync(path.join(__dirname, '../public/img/logo.png')) };

let logo = null; // ikon unggahan; null = bawaan
let logoVersion = 0; // berubah setiap ikon diganti, supaya browser memuat ulang

const text = (label, max, required = false) => value => {
    const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (required && !clean) throw new InputError(`${label} wajib diisi!`);
    if (clean.length > max) throw new InputError(`${label} maksimal ${max} karakter!`);
    return clean;
};

const numberTemplate = label => value => {
    const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
    const problem = check(clean);
    if (problem) throw new InputError(`Template nomor ${label}: ${problem}!`);
    return clean;
};

/** Pemeriksa tiap pengaturan. Kunci di luar daftar ini diabaikan. */
const FIELDS = {
    appName: text('Nama aplikasi', 40, true),
    name: text('Nama PT', 100, true),
    brand: text('Nama singkat', 40),
    tagline: text('Bidang usaha', 150),
    address: text('Alamat', 255, true),
    phone: text('Telepon', 50),
    website: text('Website', 100),
    signerRole: text('Jabatan penanda tangan', 40, true),
    signerName: text('Nama penanda tangan', 50),
    deliveryNote: text('Catatan Surat Jalan', 300),
    numberDelivery: numberTemplate('Surat Jalan'),
    numberInbound: numberTemplate('Barang Masuk'),
    numberOpname: numberTemplate('Berita Acara Stock Opname'),
    logoBackground: value => {
        if (!['dark', 'light'].includes(value)) throw new InputError('Latar ikon tidak valid!');
        return value;
    },
    letterheadLogo: value => {
        if (typeof value !== 'boolean') throw new InputError('Pilihan ikon di kop laporan tidak valid!');
        return value;
    },
    lowStock: value => {
        const n = parseCount(value, 0);
        if (n === null || n > 100000) throw new InputError('Batas stok menipis harus bilangan bulat 0 sampai 100000!');
        return n;
    }
};

/** Muat pengaturan tersimpan ke COMPANY. Dipanggil saat server mulai. */
async function loadSettings() {
    if (!isDbConnected()) return;
    try {
        const [rows] = await getPool().query('SELECT setting_key, setting_value FROM app_settings');
        rows.filter(r => FIELDS[r.setting_key]).forEach(r => { COMPANY[r.setting_key] = JSON.parse(r.setting_value); });
        const [[saved]] = await getPool().query('SELECT mime, image, UNIX_TIMESTAMP(updated_at) AS version FROM app_logo WHERE id = 1');
        if (saved) {
            logo = { mime: saved.mime, image: saved.image };
            logoVersion = saved.version;
        }
    } catch (err) {
        console.warn('[Pengaturan] Gagal memuat, memakai nilai bawaan:', err.message);
    }
}

const getLogo = () => logo || DEFAULT_LOGO;

/** Publik: halaman login juga menampilkan nama dan ikon. */
function get(req, res) {
    return res.json({ success: true, data: { ...COMPANY, logoVersion, customLogo: !!logo } });
}

function getLogoFile(req, res) {
    const { mime, image } = getLogo();
    res.set({ 'Content-Type': mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return res.send(image);
}

function fail(res, err) {
    if (err instanceof InputError) return res.status(400).json({ success: false, message: err.message });
    console.error('Settings error:', err);
    return res.status(500).json({ success: false, message: 'Gagal menyimpan pengaturan.' });
}

async function update(req, res) {
    try {
        const body = req.body || {};
        const changes = Object.fromEntries(Object.keys(FIELDS).filter(k => k in body).map(k => [k, FIELDS[k](body[k])]));
        if (!Object.keys(changes).length) throw new InputError('Tidak ada pengaturan yang dikirim!');
        if (isDbConnected()) {
            await getPool().query(
                `INSERT INTO app_settings (setting_key, setting_value, updated_by) VALUES ?
                 ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
                [Object.entries(changes).map(([k, v]) => [k, JSON.stringify(v), req.user.name])]);
        }
        Object.assign(COMPANY, changes);
        return res.json({ success: true, message: 'Pengaturan aplikasi berhasil disimpan.' });
    } catch (err) {
        return fail(res, err);
    }
}

async function saveLogo(req, res) {
    try {
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new InputError('Pilih file gambar dulu!');
        let mime;
        try {
            mime = inspectImage(req.body);
        } catch (err) {
            throw new InputError(err.message);
        }
        if (isDbConnected()) {
            await getPool().query(
                'INSERT INTO app_logo (id, mime, image) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE mime = VALUES(mime), image = VALUES(image)', [mime, req.body]);
        }
        logo = { mime, image: req.body };
        logoVersion = Date.now();
        return res.json({ success: true, message: 'Ikon aplikasi berhasil diganti.' });
    } catch (err) {
        return fail(res, err);
    }
}

async function resetLogo(req, res) {
    try {
        if (isDbConnected()) await getPool().query('DELETE FROM app_logo WHERE id = 1');
        logo = null;
        logoVersion = Date.now();
        return res.json({ success: true, message: 'Ikon kembali ke logo Nusatama Baja.' });
    } catch (err) {
        return fail(res, err);
    }
}

module.exports = { loadSettings, getLogo, get, getLogoFile, update, saveLogo, resetLogo };
