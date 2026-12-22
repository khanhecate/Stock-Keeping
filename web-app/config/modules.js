/**
 * Daftar modul yang bisa dinyalakan/dimatikan admin.
 * key       = kunci izin modul (sama dengan access_roles.permissions)
 * core      = modul inti pengelolaan stok, tidak bisa dimatikan (isi = alasannya)
 * links     = modul lain yang terhubung, dan akibatnya kalau modul ini dimatikan
 * follows   = modul induk; kalau induknya mati, modul ini otomatis ikut mati
 */
const MODULES = [
    // --- Stok barang
    { key: 'sub_asset', label: 'Data Barang', group: 'Stok Barang', core: 'Sumber data semua transaksi stok.' },
    { key: 'sub_inbound', label: 'Barang Masuk', group: 'Stok Barang', core: 'Pencatatan utama penambahan stok.' },
    { key: 'sub_outbound', label: 'Barang Keluar', group: 'Stok Barang', core: 'Pencatatan utama pengeluaran stok.' },
    {
        key: 'sub_stock_opname', label: 'Stock Opname', group: 'Stok Barang',
        links: [
            { module: 'Data Barang', effect: 'Selisih stok fisik hanya bisa dikoreksi lewat Edit di Data Barang, tanpa riwayat dan catatan.' },
            { module: 'Log Sirkulasi', effect: 'Tidak ada catatan penyesuaian baru. Riwayat opname lama tetap tampil.' },
            { module: 'Laporan & Cetak', effect: 'Berita Acara Stock Opname tidak bisa dicetak.' }
        ]
    },

    // --- Data pendukung
    {
        key: 'sub_category', label: 'Kategori Barang', group: 'Data Pendukung',
        links: [{ module: 'Data Barang', effect: 'Barang wajib punya kategori. Kategori yang ada tetap bisa dipilih, tapi tidak bisa ditambah, diubah, atau dihapus.' }]
    },
    {
        key: 'sub_location', label: 'Lokasi Penyimpanan', group: 'Data Pendukung',
        links: [
            { module: 'Data Barang', effect: 'Lokasi yang ada tetap bisa dipilih, tapi tidak bisa ditambah atau diubah.' },
            { module: 'Barang Keluar', effect: 'Gudang asal dan tujuan terbatas pada yang sudah ada, dan alamatnya di surat jalan tidak bisa diperbarui.' }
        ]
    },
    {
        key: 'sub_status', label: 'Status Inventaris', group: 'Data Pendukung',
        links: [{ module: 'Data Barang', effect: 'Status yang ada tetap bisa dipilih. Perubahan otomatis (Tersedia, Habis) tetap berjalan.' }]
    },
    {
        key: 'sub_supplier', label: 'Supplier / Vendor', group: 'Data Pendukung',
        links: [
            { module: 'Barang Masuk', effect: 'Supplier baru tidak bisa didaftarkan. Penerimaan dari supplier baru terpaksa dicatat tanpa nama supplier.' },
            { module: 'Data Barang', effect: 'Pilihan supplier terbatas pada yang sudah ada.' }
        ]
    },

    // --- Layanan kantor
    {
        key: 'sub_loan', label: 'Peminjaman Aset', group: 'Layanan Kantor',
        links: [
            { module: 'Data Barang', effect: 'Barang yang masih dipinjam tidak bisa dikembalikan, jadi stoknya tetap berkurang sampai modul dinyalakan lagi.' },
            { module: 'Dashboard', effect: 'Kartu "Aset Sedang Dipinjam" dan tabel peminjaman terbaru disembunyikan.' },
            { module: 'Laporan Peminjaman', effect: 'Ikut dinonaktifkan. Datanya tidak dihapus dan tampil lagi saat modul ini diaktifkan.' }
        ]
    },
    {
        key: 'sub_booking', label: 'Booking Ruang Rapat', group: 'Layanan Kantor',
        links: [
            { module: 'Dashboard', effect: 'Kartu "Rapat Hari Ini" dan Agenda Ruang Rapat disembunyikan.' },
            { module: 'Ruang Rapat', effect: 'Daftar ruangan tidak lagi dipakai modul mana pun. Sebaiknya ikut dimatikan.' },
            { module: 'Laporan Ruang Rapat', effect: 'Ikut dinonaktifkan. Datanya tidak dihapus dan tampil lagi saat modul ini diaktifkan.' }
        ]
    },
    {
        key: 'sub_room', label: 'Ruang Rapat', group: 'Layanan Kantor',
        links: [{ module: 'Booking Ruang Rapat', effect: 'Booking tetap memakai ruangan yang ada, tapi ruangan tidak bisa ditambah, diubah, atau dihapus.' }]
    },

    // --- Laporan
    {
        key: 'sub_report_history', label: 'Log Sirkulasi & Stok', group: 'Laporan',
        links: [
            { module: 'Barang Masuk, Barang Keluar, Stock Opname', effect: 'Transaksi tetap tercatat, tapi Log Sirkulasi, Laporan Stok, dan Kartu Stok tidak bisa dibuka atau dicetak.' }
        ]
    },
    {
        key: 'sub_report_loan', label: 'Laporan Peminjaman', group: 'Laporan', follows: 'sub_loan',
        links: [{ module: 'Peminjaman Aset', effect: 'Peminjaman tetap berjalan, tapi rekapnya tidak bisa diekspor atau dicetak.' }]
    },
    {
        key: 'sub_report_booking', label: 'Laporan Ruang Rapat', group: 'Laporan', follows: 'sub_booking',
        links: [{ module: 'Booking Ruang Rapat', effect: 'Booking tetap berjalan, tapi rekapnya tidak bisa diekspor atau dicetak.' }]
    },

    // --- Pengguna
    { key: 'sub_user_list', label: 'List User', group: 'Akses & Pengguna', core: 'Dibutuhkan untuk mengelola akun.' },
    { key: 'sub_access_list', label: 'List Akses Divisi', group: 'Akses & Pengguna', core: 'Dibutuhkan untuk mengatur hak akses.' }
];

module.exports = MODULES;
