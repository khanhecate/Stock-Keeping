/**
 * Pengaturan aplikasi bawaan (identitas dari https://nusatamabaja.com).
 * Nilainya ditimpa oleh menu Pengaturan Aplikasi, baik di server maupun di halaman web,
 * jadi semua bagian cukup membaca COMPANY saat dipakai (jangan disalin ke konstanta).
 */
const COMPANY = {
    appName: 'StockKeeping',
    name: 'PT Nusantara Pratama Baja',
    brand: 'Nusatama Baja',
    tagline: 'Distributor Baja Ringan, Besi Beton, dan Atap',
    address: 'Jl. Raya Cileungsi-Setu RT 04 RW 01, Kel. Pasirangin, Kec. Cileungsi, Kab. Bogor, Jawa Barat 16820',
    phone: '021 890 84 303',
    website: 'nusatamabaja.com',
    logoBackground: 'dark', // latar ikon di aplikasi: dark | light
    letterheadLogo: true, // tampilkan ikon di kop laporan
    lowStock: 2, // stok <= angka ini dihitung menipis
    signerRole: 'Kepala Gudang', // "Mengetahui" di semua laporan selain Surat Jalan
    signerName: '', // kosong = garis untuk ditulis tangan
    // Template nomor otomatis (lihat numbering.js); kosong = tidak otomatis
    numberDelivery: 'SR(TAHUN)(BULAN)(TANGGAL)(NOMOR URUT)',
    numberInbound: 'BM(TAHUN)(BULAN)(TANGGAL)(NOMOR URUT)',
    numberOpname: 'SO(TAHUN)(BULAN)(TANGGAL)(NOMOR URUT)',
    deliveryNote: 'Barang diterima dalam keadaan baik dan jumlah sesuai. Periksa barang sebelum menandatangani.'
};

/** Baris kontak di kop laporan. */
const companyContact = () => [COMPANY.phone && `Telp. ${COMPANY.phone}`, COMPANY.website].filter(Boolean).join(' | ');

if (typeof module !== 'undefined') module.exports = Object.defineProperty(COMPANY, 'contactLine', { get: companyContact, enumerable: false });
