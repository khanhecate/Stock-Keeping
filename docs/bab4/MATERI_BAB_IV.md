# Materi Bab IV: Implementasi Sistem StockKeeping (Versi Web)

Bahan untuk menjawab daftar pertanyaan penyusunan Bab IV. Semua isi diambil dari kode dan database aplikasi versi Web. Screenshot ada di `screenshots/`, diagram di `diagram/` (file `.png` siap dipakai, file `.mmd` adalah sumbernya).

Cakupan utama: **versi Web** (`web-app/`). Versi Desktop JavaFX (NetBeans/Maven) sudah menyamai fitur login, hak akses per divisi, manajemen user, dan Barang Masuk. Screenshot dan struktur kodenya ada di bagian 8.2.

---

## 1. Gambaran sistem

StockKeeping adalah sistem manajemen inventaris dan pemesanan ruang rapat kantor.

| Aspek | Keterangan |
|---|---|
| Platform | Aplikasi web, diakses lewat browser di jaringan LAN kantor |
| Server | Node.js 18+, Express 5 |
| Frontend | HTML, CSS, JavaScript (tanpa framework) |
| Database | MySQL/MariaDB, database `inventory_db`, 14 tabel |
| Ekspor | Excel (`.xlsx`) lewat ExcelJS, pratinjau cetak dengan kolom tanda tangan |
| Keamanan | Login, sesi cookie HttpOnly, password ter-hash (PBKDF2-SHA256), hak akses per divisi |

---

## 2. Daftar menu dan fungsi

| No | Kelompok | Menu | Fungsi |
|---|---|---|---|
| 1 | Ringkasan | Dashboard | Menampilkan total jenis aset, total stok, aset sedang dipinjam, rapat hari ini, stok menipis (qty ≤ 2), peminjaman terbaru, agenda ruang rapat, dan distribusi stok per kategori |
| 2 | Master Data | Data Aset (Barang) | Tambah, ubah, hapus, dan cari aset. Barcode dibuat otomatis berformat `AST-TAHUN-NNN`. Menyimpan kategori, supplier, lokasi, spesifikasi, status, jumlah, dan satuan |
| 3 | Master Data | Kategori Barang | Mengelompokkan barang menjadi tipe `ASET` atau `CONSUMABLE` (habis pakai) |
| 4 | Master Data | Ruang Rapat | Daftar ruangan yang bisa dipesan |
| 5 | Master Data | Lokasi Penyimpanan | Daftar gedung, lantai, atau ruang penyimpanan |
| 6 | Master Data | Status Inventaris | Label status ketersediaan barang |
| 7 | Master Data | Supplier / Vendor | Data penyedia barang (telepon, email, alamat) |
| 8 | Operasional | Peminjaman Aset | Mencatat peminjaman aset (stok berkurang) dan pengembalian (stok pulih) |
| 9 | Operasional | **Barang Masuk (Penerimaan)** | Mencatat penerimaan barang dari supplier beserta nomor dokumen. Stok bertambah otomatis |
| 10 | Operasional | Barang Keluar (Habis Pakai) | Mencatat pengeluaran barang habis pakai atau rusak. Stok berkurang otomatis |
| 11 | Operasional | Booking Ruang Rapat | Memesan ruang rapat dengan pengecekan jadwal bentrok. Status `Pending`, `Approved`, `Rejected` |
| 12 | Operasional | Stock Opname | Menyesuaikan stok sistem dengan hasil hitung fisik |
| 13 | Pelaporan | Laporan & Cetak Dokumen | Ekspor Excel (aset/stok, peminjaman, booking), cetak fisik, dan Log Sirkulasi (masuk, keluar, peminjaman) |
| 14 | Akses & Pengguna | List User | Kelola akun: tambah, ubah, nonaktifkan, atur password, pilih divisi |
| 15 | Akses & Pengguna | List Akses (Divisi) | **Policy akses:** mencentang modul yang boleh dipakai tiap divisi |

---

## 3. Daftar screenshot

Gambar diambil dari aplikasi yang berjalan dengan data contoh. Nama file berurutan sesuai usulan nomor gambar.

| Gambar | File | Keterangan |
|---|---|---|
| 4.1 | `01-login.png` | Halaman login |
| 4.2 | `02-login-validasi-gagal.png` | Validasi login: pesan "Username atau Password salah!" |
| 4.3 | `03-dashboard.png` | Halaman utama (Dashboard) |
| 4.4 | `04-data-aset.png` | Data aset |
| 4.5 | `05-form-tambah-aset.png` | Form tambah aset |
| 4.6 | `06-kategori.png` | Kategori barang |
| 4.7 | `07-ruang-rapat.png` | Master ruang rapat |
| 4.8 | `08-lokasi.png` | Lokasi penyimpanan |
| 4.9 | `09-status.png` | Status inventaris |
| 4.10 | `10-supplier.png` | Supplier |
| 4.11 | `11-peminjaman.png` | Daftar peminjaman |
| 4.12 | `12-form-peminjaman.png` | Form peminjaman |
| 4.13 | `13-barang-masuk.png` | Daftar barang masuk |
| 4.14 | `14-form-barang-masuk.png` | Form barang masuk |
| 4.15 | `15-validasi-barang-masuk.png` | Validasi: tanggal penerimaan di masa depan ditolak |
| 4.16 | `16-barang-keluar.png` | Daftar barang keluar |
| 4.17 | `17-form-barang-keluar.png` | Form barang keluar |
| 4.18 | `18-booking-ruang.png` | Daftar booking ruang rapat |
| 4.19 | `19-form-booking.png` | Form booking |
| 4.20 | `20-stock-opname.png` | Stock opname (stok) |
| 4.21 | `21-form-stock-opname.png` | Form penyesuaian stok |
| 4.22 | `22-laporan.png` | Halaman laporan dan log sirkulasi |
| 4.23 | `23-cetak-laporan-peminjaman.png` | Pratinjau cetak laporan peminjaman |
| 4.24 | `24-list-user.png` | Daftar pengguna |
| 4.25 | `25-form-user.png` | Form pengguna |
| 4.26 | `26-list-akses-divisi.png` | Daftar akses per divisi |
| 4.27 | `27-policy-checklist-operasional.png` | **Pengaturan policy:** checklist modul untuk divisi Operasional |
| 4.28 | `28-hak-akses-operasional-menu-terbatas.png` | **Hasil policy:** user Operasional hanya melihat Dashboard, Peminjaman, dan Booking |

---

## 4. Alur proses

Setiap alur tersedia sebagai gambar di `diagram/`.

| Alur | Gambar |
|---|---|
| Login dan hak akses (sisi pengguna) | `diagram/alur-login-policy.png` |
| Mengatur policy akses dan user (sisi admin) | `diagram/alur-atur-policy-admin.png` |
| Pengelolaan barang dan **barang masuk** | `diagram/alur-barang-masuk.png` |
| Peminjaman dan pengembalian | `diagram/alur-peminjaman.png` |
| **Barang keluar** | `diagram/alur-barang-keluar.png` |
| Booking ruang rapat | `diagram/alur-booking-ruang.png` |
| Stock opname dan **laporan** | `diagram/alur-stock-opname-laporan.png` |

### Ringkasan alur pengelolaan barang

1. **Master data.** Admin mengisi kategori, lokasi, supplier, dan status. Barang baru didaftarkan di *Data Aset* dengan stok awal. Barcode dibuat otomatis.
2. **Barang masuk.** Setiap penerimaan dari supplier dicatat di menu *Barang Masuk* (barang, supplier, jumlah, tanggal, nomor dokumen). Stok bertambah dan status `Habis` kembali `Tersedia`.
3. **Barang keluar.** Pemakaian atau pembuangan barang habis pakai dicatat di menu *Barang Keluar*. Stok berkurang. Jika stok menjadi 0, status berubah `Habis`.
4. **Peminjaman.** Aset yang dipinjam mengurangi stok. Saat dikembalikan, stok dipulihkan.
5. **Stock opname.** Stok sistem disesuaikan dengan hasil hitung fisik.
6. **Laporan.** Semua mutasi muncul di *Log Sirkulasi*. Laporan bisa diekspor ke Excel atau dicetak.

---

## 5. Aturan dan validasi

### 5.1 Validasi di sisi server (berlaku walau form dilewati)

| Modul | Aturan | Pesan yang ditampilkan |
|---|---|---|
| Login | Username dan password wajib diisi | Username dan Password wajib diisi! |
| Login | Akun harus ada, aktif, dan password cocok | Username atau Password salah! |
| Login | Setelah 5 kali gagal (per IP dan username), dikunci 10 menit | Terlalu banyak percobaan gagal. Coba lagi dalam 10 menit. |
| Semua API | Harus login | Sesi berakhir. Silakan login kembali. (401) |
| Semua API | Harus punya izin modul | Anda tidak memiliki hak akses untuk fitur ini. (403) |
| Aset | Nama dan kategori wajib. Barcode kosong dibuat otomatis | Nama aset dan kategori wajib diisi! |
| Barang masuk | Barang, jumlah, tanggal wajib | Barang, jumlah, dan tanggal penerimaan wajib diisi! |
| Barang masuk | Jumlah bilangan bulat ≥ 1 | Jumlah barang masuk harus bilangan bulat minimal 1! |
| Barang masuk | Format tanggal valid dan tidak di masa depan | Tanggal penerimaan tidak boleh di masa depan! |
| Barang masuk | Aset dan supplier harus ada | Aset tidak ditemukan! / Supplier tidak ditemukan! |
| Barang keluar | Aset, lokasi, jumlah, tanggal wajib | Aset, lokasi tujuan, jumlah, dan tanggal keluar wajib diisi! |
| Barang keluar | Stok harus mencukupi | Stok tidak mencukupi! Sisa stok saat ini: N |
| Peminjaman | Peminjam, divisi, aset, tanggal wajib. Jumlah ≥ 1 | Data peminjam, aset, dan tanggal pinjam wajib diisi! |
| Peminjaman | Stok harus mencukupi | Stok aset tidak mencukupi! Tersedia: N |
| Pengembalian | Peminjaman tidak boleh dikembalikan dua kali | Barang ini sudah dikembalikan sebelumnya! |
| Booking | Ruangan, waktu, PIC wajib | Ruangan, waktu, dan PIC wajib diisi! |
| Booking | Waktu selesai harus setelah waktu mulai | Waktu selesai harus lebih besar dari waktu mulai! |
| Booking | Tidak boleh bentrok jadwal di ruangan yang sama | Jadwal bentrok! Ruangan sudah dibooking oleh PIC lain pada rentang jam tersebut. |
| Stock opname | Jumlah fisik bilangan bulat ≥ 0 | Jumlah fisik harus berupa bilangan bulat >= 0! |
| User | Username, password, nama wajib. Password minimal 6 karakter. Username unik | Password minimal 6 karakter! / Username sudah digunakan, silakan pilih username lain! |
| User | Admin utama (ID 1) tidak boleh dinonaktifkan | User Administrator utama tidak boleh dinonaktifkan/dihapus! |

### 5.2 Validasi di sisi form (browser)

Field bertanda `*` memakai atribut `required`. Field jumlah memakai `type="number"` dengan batas `min` (peminjaman, barang masuk, barang keluar `min=1`; stok aset dan stock opname `min=0`). Tanggal memakai `type="date"` atau `datetime-local`.

### 5.3 Aturan transaksi stok

- Transaksi stok (barang masuk, barang keluar, peminjaman) memakai transaksi database: baris dikunci (`FOR UPDATE`), lalu catatan dan perubahan stok disimpan bersama atau dibatalkan bersama.
- Penghapusan data master bersifat *soft delete* (`is_deleted = 1`), data tidak hilang dari database.

---

## 6. Pengguna sistem dan hak akses

### 6.1 Mekanisme

1. Pengguna login dengan username dan password.
2. Password disimpan sebagai hash PBKDF2-SHA256 dengan salt acak (210.000 iterasi), bukan teks asli.
3. Server membuat sesi berupa cookie bertanda tangan (HttpOnly, SameSite=Lax) yang berlaku 8 jam.
4. Setiap pengguna terhubung ke satu **divisi** (tabel `access_roles`). Divisi menyimpan daftar kunci modul yang diizinkan.
5. Admin mengatur izin lewat menu **List Akses (Divisi)** dengan mencentang modul. Perubahan berlaku pada permintaan berikutnya.
6. Hak akses dijaga di dua tempat: menu yang tidak diizinkan disembunyikan, dan server menolak (403) setiap permintaan ke modul yang tidak dicentang.
7. Divisi dengan level `Administrator` atau nama Information Technology otomatis mendapat semua izin.

### 6.2 Matriks hak akses awal (data contoh)

Kolom: ✔ = boleh, – = tidak.

| Divisi | Level | Dashboard | Aset | Kategori | Ruang | Lokasi | Status | Supplier | Pinjam | Masuk | Keluar | Booking | Opname | Log | Lap.Pinjam | Lap.Booking | User | Akses |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Information Technology | Administrator | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| HR & GA | Staff | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | – | – |
| Operasional | Staff | ✔ | – | – | – | – | – | – | ✔ | – | – | ✔ | – | – | – | – | – | – |
| Accounting, FI & MIS | Staff | ✔ | ✔ | ✔ | – | – | – | – | – | – | – | – | – | ✔ | ✔ | – | – | – |
| Dewan Komisaris | Staff | ✔ | – | – | – | – | – | – | – | – | – | – | – | ✔ | ✔ | ✔ | – | – |
| Direktur Utama | Staff | ✔ | – | – | – | – | – | – | – | – | – | ✔ | – | ✔ | ✔ | ✔ | – | – |
| Audit Intern | Staff | ✔ | – | – | – | – | – | – | – | – | – | – | ✔ | ✔ | ✔ | – | – | – |
| Collection & Remedial | Staff | ✔ | – | – | – | – | – | – | – | – | – | ✔ | – | – | – | – | – | – |
| Kepatuhan & Manajemen Risiko | Staff | ✔ | – | – | – | – | – | – | – | – | – | – | – | ✔ | – | – | – | – |
| Marketing Funding | Staff | ✔ | – | – | – | – | – | – | – | – | – | ✔ | – | – | – | – | – | – |

### 6.3 Akun contoh untuk uji coba

| Username | Divisi |
|---|---|
| `admin` | Information Technology (Administrator) |
| `staff_ga` | HR & GA |
| `staff_opr` | Operasional |

Password awal tertera di `README.md`. Ganti sebelum dipakai nyata.

---

## 7. Database

Database `inventory_db` terdiri dari 14 tabel. Skrip lengkap: `web-app/database/schema.sql`. Migrasi untuk database lama: `web-app/database/migrations/`.

ERD: `diagram/erd.png` (sumber `diagram/erd.mmd`).

| Tabel | Fungsi | Kunci asing |
|---|---|---|
| `access_roles` | Divisi, level, dan daftar izin modul (JSON) | – |
| `users` | Akun pengguna | `access_id` (ke `access_roles`, relasi logis), `department_id` (lama) |
| `categories` | Kategori barang (`ASET`/`CONSUMABLE`) | – |
| `locations` | Lokasi penyimpanan | – |
| `statuses` | Label status inventaris | – |
| `suppliers` | Data supplier | – |
| `meeting_rooms` | Ruang rapat | – |
| `assets` | Data aset dan stok | `category_id`, `supplier_id`, `location_id` |
| `inbounds` | **Barang masuk (penerimaan)** | `asset_id`, `supplier_id` |
| `outbounds` | Barang keluar | `asset_id`, `location_id` |
| `loans` | Peminjaman dan pengembalian | `asset_id` |
| `meeting_bookings` | Pemesanan ruang rapat | `room_id` |
| `departments` | Tabel lama (tidak dipakai Web) | – |
| `department_permissions` | Tabel lama (tidak dipakai Web) | `department_id` |

Relasi utama: satu aset punya banyak catatan masuk, keluar, dan peminjaman. Satu ruang rapat punya banyak booking. Satu divisi (`access_roles`) punya banyak user.

---

## 8. Struktur source code

### 8.1 Versi Web (`web-app/`)

```
web-app/
├── server.js                  # Entry point Express
├── config/database.js         # Koneksi MySQL (connection pool)
├── middleware/auth.js         # Hash password, sesi, cek login dan izin modul
├── routes/api.js              # Daftar endpoint /api/* beserta izin tiap endpoint
├── controllers/               # Logika bisnis per modul
│   ├── authController.js      #   login, logout, sesi
│   ├── assetController.js     #   aset dan barcode otomatis
│   ├── inboundController.js   #   barang masuk
│   ├── outboundController.js  #   barang keluar
│   ├── loanController.js      #   peminjaman dan pengembalian
│   ├── bookingController.js   #   booking ruang dan cek bentrok
│   ├── stockOpnameController.js
│   ├── reportController.js    #   log sirkulasi dan ekspor Excel
│   ├── userController.js, accessController.js
│   └── category/room/location/status/supplier Controller.js
├── public/                    # Frontend
│   ├── index.html             #   halaman tunggal (login, menu, modal form)
│   ├── css/style.css, print.css
│   └── js/api.js, app.js      #   klien API dan logika tampilan
└── database/schema.sql, migrations/
```

Pola: **MVC sederhana.** Route menerima permintaan, middleware memeriksa login dan izin, controller menjalankan logika dan query SQL, frontend menampilkan hasilnya.

### 8.2 Versi Desktop (NetBeans/Maven, folder `src/`)

```
src/main/
├── java/com/mycompany/inventorymanagement/MainApp.java   # Entry point (membuka Login)
├── java/com/inventory/
│   ├── config/DBConnection.java     # Koneksi JDBC (host, user, password dari environment)
│   ├── model/                       # Entitas: Asset, Category, Supplier, Loan, Outbound, Inbound,
│   │                                #   Room, RoomBooking, User, AccessRole, ...
│   ├── dao/                         # Akses data JDBC per entitas (UserDAO, AccessRoleDAO, InboundDAO, ...)
│   ├── controller/                  # Pengendali layar JavaFX (satu per layar)
│   └── util/                        # PasswordUtil (hash), Session (user+izin), Navigator, IconView/Icons
└── resources/
    ├── fxml/                        # Tampilan layar (Login, MainDashboard, TransactionInbound, Permission, ...)
    ├── reports/*.jrxml              # Templat laporan PDF (JasperReports)
    └── styles/Styles.css
```

Pola: **MVC dengan DAO.** FXML sebagai tampilan, controller menangani aksi pengguna, DAO menjalankan SQL, model membawa data. Teknologi: Java 17+, JavaFX 21, JDBC MySQL, JasperReports, Apache POI.

Kelas penting untuk pembahasan:

| Kelas | Peran |
|---|---|
| `LoginController`, `UserDAO` | Verifikasi login (hash PBKDF2), lalu memuat izin divisi ke `Session` |
| `MainDashboardController` | Kerangka menu. Menyembunyikan menu yang izinnya tidak dicentang, sidebar bisa diciutkan jadi ikon |
| `TransactionInboundController`, `InboundDAO` | Barang masuk: simpan catatan dan tambah stok dalam satu transaksi database |
| `PermissionController`, `AccessRoleDAO` | Checklist hak akses menu per divisi |
| `ListUserController`, `RegisterUserController`, `ChangePasswordController` | Manajemen user dan ubah password |

Screenshot versi Desktop ada di `screenshots-desktop/` (diberi awalan `D`).

---

## 9. Batasan sistem (jujur untuk bagian pembahasan)

- Stock opname hanya mengganti jumlah stok, tidak menyimpan riwayat selisih.
- Stok awal di Log Sirkulasi dihitung ulang dari stok sekarang, sehingga penyesuaian stock opname ikut memengaruhi angkanya.
- Hak akses bersifat per divisi, belum per tombol (lihat/tambah/ubah/hapus).
- Versi Desktop belum memiliki dashboard statistik, persetujuan booking, dan pembatasan akses di sisi server (aplikasi lokal: izin hanya menentukan menu yang tampil). Menu Log User tidak tersedia karena belum ada tabel pencatat aktivitas.
- Sesi memakai kunci di memori server dan pembatas login di memori, jadi menjalankan beberapa server sekaligus belum didukung.
