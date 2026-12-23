// Isian daftar barang, dipakai Barang Masuk dan Barang Keluar.
const { parseCount } = require('./rules');

const MAX_ITEMS = 50;

/** Kesalahan isian yang pesannya ditampilkan ke pengguna. */
class InputError extends Error {}

/** Gangguan sementara: isiannya benar dan boleh dicoba lagi. */
class BusyError extends Error {}

const clean = (value, max, label) => {
    const text = String(value || '').trim();
    if (text.length > max) throw new InputError(`${label} maksimal ${max} karakter!`);
    return text || null;
};

function readItems(raw) {
    if (!Array.isArray(raw) || raw.length === 0) throw new InputError('Tambahkan minimal satu barang!');
    if (raw.length > MAX_ITEMS) throw new InputError(`Maksimal ${MAX_ITEMS} barang dalam satu transaksi!`);
    const seen = new Set();
    return raw.map((r, i) => {
        const assetId = parseCount(r?.asset_id, 1);
        const quantity = parseCount(r?.quantity, 1);
        if (assetId === null) throw new InputError(`Barang ke-${i + 1} belum dipilih!`);
        if (quantity === null) throw new InputError(`Jumlah barang ke-${i + 1} harus bilangan bulat minimal 1!`);
        if (seen.has(assetId)) throw new InputError(`Barang ke-${i + 1} sudah ada di daftar. Gabungkan jumlahnya!`);
        seen.add(assetId);
        return { assetId, quantity, note: clean(r.note, 255, 'Keterangan barang') };
    });
}

/** Pesan hasil simpan; barang yang sudah di-opname setelah dicatat stoknya tidak diubah. */
function savedMessage(label, count, skipped, number) {
    return `${label} ${count} barang berhasil dicatat!${number ? ` Nomor: ${number}.` : ''}` +
        (skipped.length ? ` Stok ${skipped.join(', ')} tidak diubah karena sudah di-opname setelah transaksi ini dicatat.` : '');
}

module.exports = { InputError, BusyError, clean, readItems, savedMessage };
