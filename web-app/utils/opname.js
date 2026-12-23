// Hubungan transaksi yang datang terlambat (dicatat offline) atau dihapus dengan stock opname.
// Opname dihitung per lokasi. Opname lama tanpa lokasi berlaku untuk semua lokasi barang itu.

/**
 * Buat pemeriksa: apakah barang di lokasi itu sudah dihitung fisik setelah waktu pencatatan. Stoknya sudah
 * mengikuti hitungan itu, jadi tidak boleh diubah lagi. Panggil setelah barang dikunci; dibaca dengan kunci
 * supaya opname yang baru saja selesai ikut terlihat.
 * @param recordedAt detik UNIX, atau null untuk transaksi yang dicatat langsung
 */
async function countedAfter(conn, assetIds, recordedAt) {
    if (!recordedAt) return () => false;
    const [rows] = await conn.query(
        'SELECT asset_id, location_id FROM stock_opnames WHERE asset_id IN (?) AND created_at > FROM_UNIXTIME(?) LOCK IN SHARE MODE', [assetIds, recordedAt]);
    return (assetId, locationId) => rows.some(r => r.asset_id === assetId && (r.location_id === null || r.location_id === locationId));
}

/**
 * Catat perubahan yang baru diketahui setelah opname, supaya selisih opname di Kartu Stok dan Log Sirkulasi
 * tidak menghitungnya dua kali. Hanya opname pertama sesudahnya; angka asli di berita acara tidak berubah.
 * @param at     waktu transaksi (nilai created_at, atau detik UNIX bila unix = true)
 * @param change perubahan stok: positif untuk masuk, negatif untuk keluar
 */
async function addLateChange(conn, assetId, locationId, at, change, { unix = false } = {}) {
    await conn.query(
        `UPDATE stock_opnames SET late_change = late_change + ?
         WHERE asset_id = ? AND (location_id = ? OR location_id IS NULL) AND created_at > ${unix ? 'FROM_UNIXTIME(?)' : '?'}
         ORDER BY created_at, opname_id LIMIT 1`, [change, assetId, locationId, at]);
}

module.exports = { countedAfter, addLateChange };
