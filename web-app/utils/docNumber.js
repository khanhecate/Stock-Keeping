// Nomor surat otomatis dari template di Pengaturan Aplikasi.
const { getPool, isDbConnected } = require('../config/database');
const { BusyError } = require('./items');
const COMPANY = require('../public/js/company');
const { render } = require('../public/js/numbering');

/** Pengaturan template dan cara memeriksa nomor yang sudah terpakai (termasuk yang diketik sendiri). */
const TYPES = {
    delivery: { setting: 'numberDelivery', used: 'SELECT 1 FROM outbounds WHERE delivery_number = ? LIMIT 1' },
    inbound: { setting: 'numberInbound', used: 'SELECT 1 FROM inbounds WHERE receipt_number = ? LIMIT 1' },
    opname: { setting: 'numberOpname', used: 'SELECT 1 FROM opname_reports WHERE doc_number = ? LIMIT 1' }
};

const demoCounters = new Map();

/**
 * Jalankan fn dengan satu koneksi, satu per satu untuk semua yang bernomor, supaya dua simpan bersamaan tidak mendapat nomor yang sama.
 * fn harus memulai transaksinya sendiri, sehingga yang terbaca sudah termasuk simpanan sebelumnya.
 */
async function withNumberLock(fn) {
    const conn = await getPool().getConnection();
    let locked = false;
    try {
        const [[lock]] = await conn.query("SELECT GET_LOCK('stockkeeping_document_number', 5) AS ok");
        if (lock.ok !== 1) throw new BusyError('Server sedang sibuk, coba simpan lagi!');
        locked = true;
        return await fn(conn);
    } finally {
        if (locked) await conn.query("DO RELEASE_LOCK('stockkeeping_document_number')").catch(() => conn.destroy());
        conn.release();
    }
}

/** Naikkan penghitung deret ini. Bila transaksinya batal, penghitungnya ikut kembali. */
async function bump(conn, type, series) {
    if (!conn) {
        const key = `${type}|${series}`;
        demoCounters.set(key, (demoCounters.get(key) || 0) + 1);
        return demoCounters.get(key);
    }
    await conn.query(
        `INSERT INTO document_counters (doc_type, series, last_number) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE last_number = last_number + 1`, [type, series]);
    const [[row]] = await conn.query('SELECT last_number FROM document_counters WHERE doc_type = ? AND series = ?', [type, series]);
    return row.last_number;
}

/**
 * Nomor berikutnya, atau null bila template jenis ini dikosongkan. Panggil di dalam transaksi yang dibuka lewat withNumberLock.
 * Urutannya mulai lagi dari 1 setiap bagian lain dari nomor berubah: template bertanggal mulai lagi tiap hari, yang hanya berbulan tiap bulan.
 * @param conn koneksi database, atau null di mode demo
 * @param date tanggal surat, YYYY-MM-DD
 */
async function nextNumber(conn, type, date, usedInDemo = () => false) {
    const template = COMPANY[TYPES[type].setting];
    if (!template) return null;
    const series = render(template, date, null);
    for (;;) {
        const number = render(template, date, await bump(conn, type, series));
        const used = conn ? (await conn.query(TYPES[type].used, [number]))[0].length > 0 : usedInDemo(number);
        if (!used) return number;
    }
}

/** Perkiraan nomor berikutnya untuk ditampilkan di formulir. Belum dipesan; nomor pastinya diberikan saat disimpan. */
async function peekNumber(type, date, usedInDemo = () => false) {
    const template = COMPANY[TYPES[type].setting];
    if (!template) return null;
    const series = render(template, date, null);
    const conn = isDbConnected() ? getPool() : null;
    let last = demoCounters.get(`${type}|${series}`) || 0;
    if (conn) {
        const [[row]] = await conn.query('SELECT last_number FROM document_counters WHERE doc_type = ? AND series = ?', [type, series]);
        last = row ? row.last_number : 0;
    }
    for (;;) {
        const number = render(template, date, ++last);
        const used = conn ? (await conn.query(TYPES[type].used, [number]))[0].length > 0 : usedInDemo(number);
        if (!used) return number;
    }
}

module.exports = { nextNumber, peekNumber, withNumberLock };
