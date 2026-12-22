/** Aturan bersama untuk stok, status, dan tanggal. Dipakai semua controller transaksi. */

const TIME_ZONE = 'Asia/Jakarta';

/** Tanggal hari ini (YYYY-MM-DD) menurut WIB, bukan UTC. */
function todayWIB(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Tanggal YYYY-MM-DD yang benar-benar ada (2026-02-30 ditolak). */
function isValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Bilangan bulat >= min, atau null jika tidak valid (1.9, -5, "abc", kosong). */
function parseCount(value, min) {
    const text = String(value ?? '').trim();
    if (!/^\d+$/.test(text)) return null;
    const n = Number(text);
    return n >= min && n <= 2147483647 ? n : null;
}

/**
 * Status aset setelah stok berubah.
 * Stok 0: "Dipinjam" bila habis karena peminjaman (atau memang sudah Dipinjam), selain itu "Habis".
 * Stok > 0: "Habis"/"Dipinjam" kembali "Tersedia".
 * Status kondisi seperti "Rusak" atau buatan sendiri tidak pernah ditimpa.
 */
function syncStatus(status, quantity, { byLoan = false } = {}) {
    const current = status || 'Tersedia';
    if (!['Tersedia', 'Habis', 'Dipinjam'].includes(current)) return current;
    if (quantity > 0) return 'Tersedia';
    return byLoan || current === 'Dipinjam' ? 'Dipinjam' : 'Habis';
}

/** Status yang boleh dipinjam selama stok masih ada. "Habis"/"Dipinjam" disertakan untuk data lama yang belum sinkron. */
const LOANABLE_STATUSES = ['Tersedia', 'Idle', 'Baik', 'Habis', 'Dipinjam'];

module.exports = { todayWIB, isValidDate, parseCount, syncStatus, LOANABLE_STATUSES };
