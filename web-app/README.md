# StockKeeping (Versi Web)

Antarmuka web untuk manajemen inventaris kantor, peminjaman aset, barang keluar, dan booking ruang rapat. Ini versi lengkapnya. Aplikasi Desktop adalah versi lite untuk komputer berspesifikasi rendah dan koneksi yang lambat atau sering terputus (bisa offline sampai 3 hari), dengan database yang sama.

Instalasi lengkap (macOS, Linux, Windows), konfigurasi, dan perbandingan fitur Web vs Desktop ada di [README utama](../README.md).

## Fitur
- Dashboard: total aset, total stok, pinjaman aktif, booking hari ini, stok menipis, pinjaman dan booking terbaru, stok per kategori.
- Master data: aset (barcode otomatis `AST-YYYY-XXX`), kategori, ruang rapat, lokasi, status, supplier.
- Peminjaman dan pengembalian aset dengan pengurangan dan pengembalian stok otomatis.
- Barang keluar (barang habis pakai).
- Booking ruang rapat dengan pengecekan bentrok jadwal dan persetujuan (`Pending`, `Approved`, `Rejected`).
- Stok per lokasi (Kantor dan gudang) untuk barang masuk, barang keluar, pindah gudang, dan stock opname.
- Barang masuk (penerimaan) dari supplier dengan nomor dokumen.
- Nomor surat otomatis untuk Surat Jalan, Penerimaan Barang, dan Berita Acara Stock Opname. Templatenya diatur di Pengaturan Aplikasi, misalnya `SR(TAHUN)(BULAN)(TANGGAL)(NOMOR URUT)` menjadi `SR20261223001`.
- Revisi surat jalan: nomor berikutnya sudah terisi di formulir Barang Keluar dan boleh diganti. Mengisi nomor yang sudah ada berarti merevisi surat itu: isinya diganti, stoknya disesuaikan, dan isi lamanya disimpan di tabel `outbound_revisions`.
- Laporan Stok Barang per periode (1 bulan, 2 bulan, 1 tahun, atau tanggal sendiri) untuk semua atau gudang tertentu: stok awal, masuk, keluar, selisih opname, dan stok akhir. Bisa dicetak atau diunduh sebagai Excel.
- Kartu stok untuk semua atau beberapa barang sekaligus, bisa disaring barang masuk atau keluar saja, dan stok di bawah atau di atas jumlah tertentu.
- Label barcode (PDF A4): tinggi barcode diatur dengan penggeser atau angka px di pratinjau (30 sampai 150 px), lebarnya mengikuti.
- Login, manajemen user, dan hak akses per divisi (checklist modul).
- Ekspor Excel (aset/stok, peminjaman, booking) dan pratinjau cetak dengan kolom tanda tangan.
- Mode gelap dan terang.

## Menjalankan

```bash
cd web-app
cp .env.example .env     # Windows: copy .env.example .env
npm install
npm start
```

Isi `DB_USER` dan `DB_PASSWORD` di `.env`. Impor database sekali: `mysql -u root -p < database/schema.sql`.

- Lokal: <http://localhost:3000>
- Dari komputer lain di LAN: `http://IP-KOMPUTER-SERVER:3000`

Login awal: `admin` / `admin123`. Ganti sebelum dipakai di luar uji coba.

## Struktur

| Folder | Isi |
|---|---|
| `server.js` | Entry point Express |
| `routes/api.js` | Daftar endpoint `/api/*` |
| `controllers/` | Logika tiap modul |
| `config/database.js` | Koneksi dan inisialisasi DB |
| `public/` | Frontend (HTML, CSS, JS) |
| `database/schema.sql` | Skema dan data awal |
| `database/migrations/` | Migrasi untuk database yang sudah ada |
| `scripts/` | Pembuat presentasi `.pptx` (`npm run generate-ppt`) |

## Keamanan
Login dan hak akses per divisi dijaga di sisi server. Isi `SESSION_SECRET` di `.env`. Detail di [README utama](../README.md#catatan-keamanan).

## Dokumen
- Buku panduan web: `../Manual_Book_Web.html` (buka langsung sebagai file).
- Dokumen KKP dan presentasi: `../BERKAS_KKP_DAN_PANDUAN/`.
