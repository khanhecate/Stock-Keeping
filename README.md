# StockKeeping

Sistem manajemen inventaris dan ruang rapat kantor. Satu database MySQL/MariaDB (`inventory_db`) dipakai oleh dua antarmuka:

| Antarmuka | Teknologi | Folder |
|---|---|---|
| **Desktop** | Java 17+, JavaFX 21, JDBC, JasperReports, Apache POI | `src/` |
| **Web** | Node.js 18+, Express 5, vanilla JS | `web-app/` |

## Daftar isi
- [Fitur](#fitur)
- [Perbandingan fitur Web vs Desktop](#perbandingan-fitur-web-vs-desktop)
- [Instalasi](#instalasi)
- [Konfigurasi](#konfigurasi)
- [Struktur project](#struktur-project)
- [Catatan keamanan](#catatan-keamanan)

---

## Fitur

Fitur yang tersedia di Web dan Desktop:

- **Login** dengan username dan password. Password disimpan sebagai hash PBKDF2-SHA256 (format sama di Web dan Desktop).
- **Hak akses per divisi (policy):** admin mencentang modul yang boleh dipakai tiap divisi. Menu yang tidak dicentang tidak tampil. Di Web, server juga menolak (403) akses ke modul yang tidak dicentang.
- **Manajemen user:** lihat, tambah, ubah, dan nonaktifkan user; ubah password sendiri.
- **Master data:** aset/barang, kategori, lokasi penyimpanan, status, supplier, ruang rapat (tambah, ubah, hapus).
- **Barcode aset otomatis** dengan format `AST-YYYY-XXX`.
- **Stok per lokasi:** tiap barang punya stok di Kantor (HO) dan di setiap gudang. Formulir pengiriman menampilkan stok di lokasi asal, dan menolak bila kurang.
- **Barang masuk (penerimaan)** dari supplier dengan nomor dokumen. Stok bertambah di lokasi yang dipilih.
- **Barang keluar** ke pelanggan mengurangi stok di lokasi asal. Barang keluar ke gudang sendiri memindahkan stok, totalnya tetap.
- **Peminjaman aset** dengan pengurangan stok otomatis dan **pengembalian** yang mengembalikan stok.
- **Booking ruang rapat** dengan pengecekan bentrok jadwal.
- **Stock opname:** penyesuaian stok sistem terhadap stok fisik, per lokasi.
- **Laporan** ke Excel (`.xlsx`) dan log sirkulasi (masuk, keluar, peminjaman).

## Perbandingan fitur Web vs Desktop

Fitur yang **tidak sama** di dua antarmuka. Daftar ini berdasarkan pembacaan kode dan pengujian logika, bukan uji klik manual di semua halaman.

### Hanya ada di Web, belum ada di Desktop

| Fitur | Di Web | Di Desktop |
|---|---|---|
| Dashboard statistik | Total aset, total stok, pinjaman aktif, booking hari ini, stok menipis (qty ≤ 2), pinjaman dan booking terbaru, stok per kategori | Hanya halaman sambutan |
| Persetujuan booking | Status `Pending` lalu `Approved` atau `Rejected` | Booking langsung `Approved` |
| Akses banyak pengguna | Dibuka dari browser lewat LAN kantor | Satu mesin per instalasi |
| Mode gelap dan terang | Ada | Tidak ada |
| Mode demo tanpa database | Memakai data contoh di memori kalau DB mati | Gagal dengan pesan koneksi |
| Pembatasan akses di sisi server | Setiap endpoint API memeriksa izin | Aplikasi lokal: izin hanya menentukan menu yang tampil |
| Pembatas percobaan login | 5 kali gagal = dikunci 10 menit | Tidak ada |

### Hanya ada di Desktop, belum ada di Web

| Fitur | Di Desktop | Di Web |
|---|---|---|
| Cetak PDF | Laporan aset, peminjaman, ruang rapat, dan stock opname lewat JasperReports (`src/main/resources/reports/*.jrxml`) | Pratinjau cetak HTML dari browser (bisa disimpan sebagai PDF lewat dialog cetak) |
| Selesaikan booking | Tombol di *List Room Booking* mengubah status jadi `Completed` | Tidak ada status `Completed` |
| Ekspor Excel stock opname dan riwayat aset | Ada | Ekspor Excel hanya untuk aset/stok, peminjaman, dan booking |

### Ketidakcocokan yang perlu diperbaiki

- **Booking `Completed` masih memblokir jadwal di Web.** Pengecekan bentrok di Web hanya mengabaikan status `Rejected`. Booking yang sudah diselesaikan lewat Desktop tetap dianggap bentrok.
- **Skema `departments` dan `department_permissions`** ada di `schema.sql` tapi tidak dipakai Web maupun Desktop. Hak akses sebenarnya memakai `access_roles`.
- **Menu *Log User* tidak ada di Desktop** karena belum ada tabel pencatat aktivitas pengguna.
- **Stock opname tidak menyimpan riwayat selisih.** Stok hanya diganti dengan hasil hitung fisik.

---

## Instalasi

### Yang dibutuhkan

| Komponen | Versi | Dipakai untuk |
|---|---|---|
| JDK | 17 atau lebih baru | Desktop |
| Maven | 3.9 atau lebih baru | Desktop (JavaFX diunduh Maven, tidak perlu pasang manual) |
| Node.js dan npm | Node 18 atau lebih baru | Web |
| MySQL 8 atau MariaDB 10.5+ | | Database bersama |

Bagian Web atau Desktop boleh dipasang salah satu, tapi database wajib ada.

> Langkah macOS sudah diuji di mesin pengembang. Langkah Windows dan Linux disusun dari dokumentasi masing-masing tool dan belum diuji. Nama paket bisa berbeda antar versi OS.

### 1. macOS

```bash
# Homebrew: https://brew.sh
brew install openjdk@21 maven node mariadb
brew services start mariadb

# Agar JDK 21 dikenali
sudo ln -sfn "$(brew --prefix openjdk@21)/libexec/openjdk.jdk" /Library/Java/JavaVirtualMachines/openjdk-21.jdk
export JAVA_HOME="$(/usr/libexec/java_home -v 21)"

java -version && mvn -v && node -v
```

Tanpa Homebrew, Maven bisa dipasang ke `~/tools` dengan `./scripts/install-maven.sh` (butuh JDK 17+ yang sudah terpasang).

### 2. Linux (Debian/Ubuntu)

```bash
sudo apt update
sudo apt install -y openjdk-21-jdk maven mariadb-server libgtk-3-0
sudo systemctl enable --now mariadb

# Node.js 18+ (versi dari apt di Ubuntu lama bisa terlalu tua)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

java -version && mvn -v && node -v
```

Fedora: `sudo dnf install java-21-openjdk-devel maven nodejs mariadb-server gtk3` lalu `sudo systemctl enable --now mariadb`.

`libgtk-3-0` dibutuhkan JavaFX untuk menampilkan jendela. Di server tanpa layar, hanya Web yang bisa dijalankan.

### 3. Windows 10/11

Buka PowerShell sebagai pengguna biasa:

```powershell
winget install EclipseAdoptium.Temurin.21.JDK
winget install OpenJS.NodeJS.LTS
winget install MariaDB.Server
```

Maven tidak selalu ada di winget. Pasang manual:

1. Unduh `apache-maven-3.9.x-bin.zip` dari <https://maven.apache.org/download.cgi>.
2. Ekstrak ke `C:\tools\apache-maven-3.9.x`.
3. Tambahkan `C:\tools\apache-maven-3.9.x\bin` ke **PATH** (Settings, System, About, Advanced system settings, Environment Variables).
4. Pastikan `JAVA_HOME` menunjuk ke folder JDK, misalnya `C:\Program Files\Eclipse Adoptium\jdk-21...`.

Buka PowerShell baru lalu cek:

```powershell
java -version; mvn -v; node -v
```

Alternatif: XAMPP (menyediakan MariaDB) boleh dipakai sebagai pengganti `MariaDB.Server`.

### 4. Siapkan database (semua OS)

Skema dan data awal ada di `web-app/database/schema.sql`. File ini membuat database `inventory_db`, 13 tabel, 10 divisi akses, dan 3 user contoh. Impor **sekali** saja:

```bash
mysql -u root -p < web-app/database/schema.sql
```

Windows PowerShell tidak mendukung `<`. Pakai:

```powershell
cmd /c "mysql -u root -p < web-app\database\schema.sql"
```

Buat user khusus aplikasi, jangan memakai `root`:

```sql
CREATE USER 'stockkeeping'@'localhost' IDENTIFIED BY 'GANTI_PASSWORD_INI';
GRANT ALL PRIVILEGES ON inventory_db.* TO 'stockkeeping'@'localhost';
FLUSH PRIVILEGES;
```

Kalau database lama kamu sudah ada dari versi sebelumnya, jalankan migrasi berurutan tanpa menghapus data:

- `web-app/database/migrations/002_unify_access_roles.sql` (MariaDB): tabel `access_roles` dan kolom `users.access_id`, `divisi`, `level`.
- `web-app/database/migrations/003_add_inbounds.sql`: tabel `inbounds` (Barang Masuk) dan izin `sub_inbound` untuk divisi yang sudah boleh Barang Keluar.
- `web-app/database/migrations/014_stock_per_location.sql`: tabel `asset_stocks` (stok per lokasi) dan lokasi Kantor (HO). Dijalankan otomatis setiap server Web menyala. Stok lama masuk ke lokasi utama barangnya.

### 5. Jalankan Web

```bash
cd web-app
cp .env.example .env        # Windows: copy .env.example .env
# edit .env: isi DB_USER, DB_PASSWORD
npm install
npm start
```

Buka <http://localhost:3000>. Dari komputer lain di jaringan yang sama: `http://IP-KOMPUTER-SERVER:3000`. Izinkan port 3000 di firewall jika perlu.

### 6. Jalankan Desktop

```bash
mvn javafx:run              # atau: ./scripts/run-desktop.sh
```

Saat pertama kali dibuka, layar login meminta alamat database, nama database, username, password, dan alamat server Web. Isiannya dites dulu, lalu disimpan di komputer itu. Password hanya bisa dilihat saat diketik; setelah tersimpan cuma bisa diganti lewat **Pengaturan server** di layar login.

Build pertama mengunduh dependensi dan butuh beberapa menit.

### Login awal

| Username | Password | Divisi |
|---|---|---|
| `admin` | `admin123` | Information Technology (Administrator) |
| `staff_ga` | `staff123` | HR & GA |
| `staff_opr` | `staff123` | Operasional |

Password di database seed masih teks biasa. Setiap akun otomatis di-hash saat pertama kali login berhasil (di Web maupun Desktop). Ganti password ini sebelum dipakai di luar uji coba.

### Masalah umum

| Gejala | Penyebab dan solusi |
|---|---|
| `mvn: command not found` | Maven belum ada di PATH. Buka terminal baru setelah memasangnya. |
| `release version 17 not supported` | `mvn -v` menunjukkan JDK lama. Set `JAVA_HOME` ke JDK 17+. |
| `Gagal Koneksi Ke Database` (Desktop) | MySQL belum jalan, atau pengaturannya salah. Buka **Pengaturan server** di layar login. |
| `Access denied for user` | User DB belum dibuat atau tidak punya hak ke `inventory_db`. |
| Web menampilkan `Table '...access_roles' doesn't exist` | Database dibuat dari schema lama. Jalankan migrasi 002. |
| Jendela JavaFX tidak muncul di Linux | `libgtk-3-0` belum terpasang, atau tidak ada display. |
| Web: `Gagal terhubung ke MySQL` | Cek `web-app/.env`. Web tetap jalan dengan data contoh di memori, tapi data tidak tersimpan. |

---

## Konfigurasi

**Desktop**: diisi dari layar login dan disimpan di folder data pengguna (macOS: `~/Library/Application Support/StockKeeping`, Windows: `%APPDATA%\StockKeeping`). Password dienkripsi; kuncinya di folder yang sama, jadi jangan bagikan folder ini.

Environment variable `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, dan `WEB_URL` hanya dipakai kalau belum ada pengaturan tersimpan.

**Web** (`web-app/.env`):

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port server |
| `DB_HOST` | `localhost` | |
| `DB_PORT` | `3306` | |
| `DB_USER` | `root` | |
| `DB_PASSWORD` | kosong | |
| `DB_NAME` | `inventory_db` | |
| `SESSION_SECRET` | acak sementara | Kunci penanda tangan sesi login. Isi string acak minimal 32 karakter (lihat `.env.example`). Tanpa nilai ini, semua sesi logout setiap server restart |
| `APP_NAME` | | Nama aplikasi |

`web-app/.env` sudah masuk `.gitignore`. Jangan di-commit.

## Struktur project

```
.
├── pom.xml                      # Build Desktop (Maven, JavaFX 21)
├── src/main/java/
│   ├── com/mycompany/inventorymanagement/   # MainApp (entry point)
│   └── com/inventory/{config,controller,dao,database,model,tools,view}/
├── src/main/resources/{fxml,reports,styles}/
├── scripts/                     # install-maven.sh, run-desktop.sh
├── web-app/
│   ├── server.js                # Entry point Web
│   ├── routes/ controllers/ config/ middleware/   # middleware/auth.js: login, sesi, izin
│   ├── public/                  # Frontend (HTML, CSS, JS)
│   └── database/{schema.sql,migrations/}
└── BERKAS_KKP_DAN_PANDUAN/      # Manual dan presentasi
```

Nama package Java (`com.mycompany.inventorymanagement`, `com.inventory`) dan nama database (`inventory_db`) masih memakai nama lama.

## Catatan keamanan

- **Web:** semua `/api/*` kecuali login dan cek status server wajib login (cookie sesi HttpOnly, berlaku 8 jam). Setiap endpoint memeriksa izin modul divisi pengguna di server, jadi menyembunyikan menu bukan satu-satunya penjagaan. CORS dimatikan karena frontend disajikan dari server yang sama.
- **Password** di-hash PBKDF2-SHA256 dengan salt acak (210.000 iterasi), format `pbkdf2$iterasi$salt$hash`. Password lama yang masih polos di-hash otomatis saat login berhasil.
- **Desktop** adalah aplikasi lokal yang terhubung langsung ke database. Izin divisi hanya menentukan menu yang tampil. Siapa pun yang memegang kredensial database tetap bisa membaca data langsung.
- Sesi dan pembatas login Web disimpan di memori server, jadi menjalankan lebih dari satu proses server belum didukung.
- Jangan memakai `root` MySQL untuk aplikasi.
- Jangan membuka port 3000 ke internet tanpa reverse proxy dan HTTPS (cookie sesi dikirim lewat HTTP biasa di LAN).
