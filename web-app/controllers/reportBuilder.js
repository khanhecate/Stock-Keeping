/**
 * Isi semua cetakan. Pratinjau di browser dan PDF memakai hasil yang sama persis dari build():
 * { title, file, landscape, meta: [[kiri, kanan]], parties: [{ label, name, address, phone }], columns: [{ label, width, align }], rows: [[teks]],
 *   empty, summary: [teks], notes: [teks], signs: [{ lead, role, name, signed }] }
 */
const { getPool, isDbConnected } = require('../config/database');
const { isValidDate, todayWIB, parseCount } = require('../utils/rules');
const COMPANY = require('../public/js/company');
const { withStocks, stockText } = require('../utils/stock');
const loanController = require('./loanController');
const bookingController = require('./bookingController');
const reportController = require('./reportController');

/** Kesalahan yang pesannya boleh ditampilkan ke pengguna. */
class ReportError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}

const BLANK = '( ______________________ )';

/** Jalankan handler daftar yang sudah ada dan ambil datanya (query dan mode demo jadi satu sumber). */
async function collect(handler) {
    let body = null;
    const res = {
        status() { return this; },
        json(payload) { body = payload; return this; }
    };
    await handler({ query: {} }, res);
    if (!body || !body.success) throw new Error((body && body.message) || 'Gagal mengambil data laporan');
    return body.data || [];
}

function requireDb() {
    if (!isDbConnected()) throw new ReportError('Cetakan ini membutuhkan database dan tidak tersedia di mode demo.', 503);
}

const formatDate = value => {
    const day = String(value || '').slice(0, 10);
    if (!isValidDate(day)) return '-';
    return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
};
const signed = n => (n > 0 ? `+${n}` : String(n));
const timeRange = b => `${String(b.start_time).substring(0, 16)} s/d ${String(b.end_time).substring(11, 16)}`;

/* ---------- Laporan daftar ---------- */

async function loans() {
    const data = await collect(loanController.getAll);
    return {
        title: 'LAPORAN REKAPITULASI PEMINJAMAN ASET',
        file: 'laporan-peminjaman',
        columns: [
            { label: 'PIC Peminjam', width: 16 }, { label: 'Divisi', width: 15 }, { label: 'Barcode & Aset', width: 29 },
            { label: 'Qty', width: 6, align: 'center' }, { label: 'Tgl Pinjam', width: 11, align: 'center' },
            { label: 'Est. Kembali', width: 11, align: 'center' }, { label: 'Status', width: 9, align: 'center' }
        ],
        rows: data.map(r => [r.pic_name, r.division, `[${r.barcode_code}] ${r.asset_name}`, r.quantity, r.loan_date, r.return_date_estimate, r.status])
    };
}

async function bookings() {
    const data = await collect(bookingController.getAll);
    return {
        title: 'LAPORAN REKAPITULASI PENGGUNAAN RUANG RAPAT',
        file: 'laporan-ruang-rapat',
        columns: [
            { label: 'Nama Ruangan', width: 18 }, { label: 'Waktu Pelaksanaan', width: 21 }, { label: 'PIC & Divisi', width: 20 },
            { label: 'Peserta', width: 8, align: 'center' }, { label: 'Keperluan', width: 23 }, { label: 'Status', width: 10, align: 'center' }
        ],
        rows: data.map(r => [r.room_name, timeRange(r), `${r.pic_name} (${r.division || '-'})`, r.participants, r.purpose, r.status])
    };
}

async function history() {
    const data = await collect(reportController.getAssetHistory);
    return {
        title: 'LAPORAN LOG RIWAYAT SIRKULASI INVENTARIS',
        file: 'laporan-sirkulasi-inventaris',
        columns: [
            { label: 'Tanggal', width: 10, align: 'center' }, { label: 'Barcode', width: 12 }, { label: 'Nama Barang', width: 24 },
            { label: 'Jenis Mutasi', width: 14 }, { label: 'Qty', width: 6, align: 'center' }, { label: 'Keterangan', width: 34 }
        ],
        rows: data.map(r => [r.trans_date, r.barcode_code, r.asset_name, r.trans_type, r.quantity, r.purpose]),
        notes: data.length >= 200 ? ['Hanya menampilkan 200 mutasi terbaru.'] : []
    };
}

/* ---------- Laporan stok barang ---------- */

async function stock() {
    requireDb();
    const [rows] = await getPool().query(
        `SELECT a.asset_id, a.barcode_code, a.name, a.quantity, a.unit, a.status, c.name AS category_name, l.name AS location_name
         FROM assets a
         LEFT JOIN categories c ON a.category_id = c.category_id
         LEFT JOIN locations l ON a.location_id = l.location_id
         WHERE a.is_deleted = 0
         ORDER BY c.name, a.name, a.asset_id`);
    const data = await withStocks(getPool(), rows);
    const empty = data.filter(r => r.quantity === 0).length;
    return {
        title: 'LAPORAN STOK BARANG',
        file: 'laporan-stok-barang',
        meta: [[`Posisi stok per: ${formatDate(todayWIB())}`, '']],
        columns: [
            { label: 'Barcode', width: 12 }, { label: 'Nama Barang', width: 26 }, { label: 'Kategori', width: 15 }, { label: 'Lokasi', width: 20 },
            { label: 'Stok', width: 7, align: 'right' }, { label: 'Satuan', width: 8, align: 'center' }, { label: 'Status', width: 10, align: 'center' }
        ],
        rows: data.map(r => [r.barcode_code, r.name, r.category_name, stockText(r), r.quantity, r.unit, r.status]),
        summary: [`Jumlah: ${data.length} jenis barang, ${data.length - empty} ada stoknya, ${empty} kosong.`]
    };
}

/* ---------- Kartu stok ---------- */

async function card(query) {
    requireDb();
    const id = parseCount(query.asset_id, 1);
    if (id === null) throw new ReportError('Pilih barang yang akan dicetak kartu stoknya!');
    const pool = getPool();
    const [found] = await pool.query(
        `SELECT a.*, c.name AS category_name, l.name AS location_name FROM assets a
         LEFT JOIN categories c ON a.category_id = c.category_id
         LEFT JOIN locations l ON a.location_id = l.location_id
         WHERE a.asset_id = ?`, [id]);
    if (!found.length) throw new ReportError('Barang tidak ditemukan!', 404);
    const [item] = await withStocks(pool, found);

    const [[inbounds], [outbounds], [borrowed], [opnames]] = await Promise.all([
        pool.query('SELECT i.*, s.name AS supplier_name, l.name AS location_name FROM inbounds i LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id LEFT JOIN locations l ON l.location_id = i.location_id WHERE i.asset_id = ?', [id]),
        pool.query('SELECT o.*, l.name AS location_name, ol.name AS origin_location_name FROM outbounds o LEFT JOIN locations l ON o.location_id = l.location_id LEFT JOIN locations ol ON o.origin_location_id = ol.location_id WHERE o.asset_id = ?', [id]),
        pool.query('SELECT * FROM loans WHERE asset_id = ?', [id]),
        pool.query('SELECT so.*, l.name AS location_name FROM stock_opnames so LEFT JOIN locations l ON l.location_id = so.location_id WHERE so.asset_id = ?', [id])
    ]);

    const join = (...parts) => parts.filter(Boolean).join(' - ');
    const recordedOn = r => String(r.created_at).slice(0, 10);
    const isScheduled = r => r.outbound_date > recordedOn(r);
    // Pindah antar gudang tidak mengubah total. Kiriman lama tanpa lokasi asal dulu mengurangi total.
    const isTransfer = r => r.origin_location_id && r.location_id;
    const events = [
        ...inbounds.map(r => ({
            date: r.inbound_date, at: r.created_at, change: r.quantity,
            text: join(`Barang masuk${r.supplier_name ? ` dari ${r.supplier_name}` : ''}${r.location_name ? ` ke ${r.location_name}` : ''}`, r.doc_number && `Dok: ${r.doc_number}`, r.notes)
        })),
        ...outbounds.map(r => ({
            // Stok berkurang saat dicatat, jadi pengiriman terjadwal ditaruh di tanggal pencatatannya
            date: isScheduled(r) ? recordedOn(r) : r.outbound_date, at: r.created_at, change: isTransfer(r) ? 0 : -r.quantity,
            text: join(isTransfer(r) ? `Pindah ${r.quantity} ${item.unit || 'pcs'} dari ${r.origin_location_name} ke ${r.location_name}`
                : `Barang keluar${r.origin_location_name ? ` dari ${r.origin_location_name}` : ''} ke ${r.customer_name || r.location_name || r.destination || '-'}`, isScheduled(r) && `Jadwal kirim: ${formatDate(r.outbound_date)}`, r.delivery_number && `SJ: ${r.delivery_number}`, r.purpose)
        })),
        ...borrowed.map(r => ({ date: r.loan_date, at: r.created_at, change: -r.quantity, text: join(`Dipinjam ${r.pic_name} (${r.division})`, r.purpose) })),
        ...borrowed.filter(r => r.status === 'Kembali').map(r => ({
            date: r.actual_return_date || r.loan_date, at: '9999', change: r.quantity, text: `Dikembalikan ${r.pic_name} (${r.division})`
        })),
        ...opnames.map(r => ({
            date: String(r.created_at).slice(0, 10), at: r.created_at, change: r.physical_qty - r.system_qty - r.late_change,
            text: join(`Stock opname${r.location_name ? ` di ${r.location_name}` : ''}: sistem ${r.system_qty}, fisik ${r.physical_qty}`, r.late_change && `Transaksi menyusul: ${signed(r.late_change)}`, r.notes)
        }))
    ].sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.at).localeCompare(String(b.at)));

    // Stok sekarang adalah angka yang pasti, jadi saldo awal dihitung mundur dari sana
    const totalIn = events.reduce((sum, e) => sum + Math.max(e.change, 0), 0);
    const totalOut = events.reduce((sum, e) => sum + Math.max(-e.change, 0), 0);
    const opening = item.quantity - totalIn + totalOut;
    let balance = opening;
    let negative = opening < 0;
    const rows = [['-', 'Saldo awal', '', '', opening], ...events.map(e => {
        balance += e.change;
        negative = negative || balance < 0;
        return [e.date, e.text, e.change > 0 ? e.change : '', e.change < 0 ? -e.change : '', balance];
    })];

    return {
        title: 'KARTU STOK BARANG',
        file: `kartu-stok-${id}`,
        meta: [
            [`Barang: ${item.name}`, `Kode: ${item.barcode_code || '-'}`],
            [`Kategori: ${item.category_name || '-'}`, `Lokasi: ${stockText(item)}`]
        ],
        columns: [
            { label: 'Tanggal', width: 12, align: 'center' }, { label: 'Keterangan', width: 52 },
            { label: 'Masuk', width: 9, align: 'right' }, { label: 'Keluar', width: 9, align: 'right' }, { label: 'Saldo', width: 9, align: 'right' }
        ],
        rows,
        summary: [`Total masuk ${totalIn}, total keluar ${totalOut}, stok sekarang ${item.quantity} ${item.unit || 'pcs'}.`],
        notes: [
            'Saldo adalah total semua lokasi dan dihitung mundur dari stok sekarang. Perpindahan antar gudang tidak mengubah saldo.',
            ...(borrowed.some(r => r.status === 'Kembali') ? ['Pengembalian tidak menyimpan jam, jadi ditaruh di akhir harinya. Saldo di tengah hari itu bisa berbeda dari kejadian sebenarnya.'] : []),
            ...(negative ? ['PERHATIAN: ada saldo minus. Artinya ada transaksi bertanggal mundur atau perubahan stok yang tidak tercatat. Periksa dengan stock opname.'] : [])
        ]
    };
}

/* ---------- Berita acara stock opname ---------- */

async function opname(query) {
    requireDb();
    const today = todayWIB();
    const from = query.from || today;
    const to = query.to || from;
    if (!isValidDate(from) || !isValidDate(to)) throw new ReportError('Tanggal tidak valid!');
    if (from > to) throw new ReportError('Tanggal awal tidak boleh setelah tanggal akhir!');
    const [data] = await getPool().query(
        `SELECT so.*, a.barcode_code, a.name, a.unit, l.name AS location_name FROM stock_opnames so JOIN assets a ON so.asset_id = a.asset_id
         LEFT JOIN locations l ON l.location_id = so.location_id
         WHERE so.created_at >= ? AND so.created_at < DATE_ADD(?, INTERVAL 1 DAY) ORDER BY so.created_at, so.opname_id`, [from, to]);
    const different = data.filter(r => r.physical_qty !== r.system_qty).length;
    return {
        title: 'BERITA ACARA STOCK OPNAME',
        file: 'berita-acara-stock-opname',
        meta: [[`Periode pemeriksaan: ${from === to ? formatDate(from) : `${formatDate(from)} s/d ${formatDate(to)}`}`, '']],
        columns: [
            { label: 'Waktu', width: 13, align: 'center' }, { label: 'Barcode', width: 12 }, { label: 'Nama Barang', width: 21 }, { label: 'Lokasi', width: 13 }, { label: 'Satuan', width: 7, align: 'center' },
            { label: 'Stok Sistem', width: 8, align: 'right' }, { label: 'Stok Fisik', width: 8, align: 'right' }, { label: 'Selisih', width: 7, align: 'right' },
            { label: 'Catatan', width: 15 }, { label: 'Petugas', width: 11 }
        ],
        rows: data.map(r => [String(r.created_at).slice(0, 16), r.barcode_code, r.name, r.location_name || 'Semua', r.unit, r.system_qty, r.physical_qty, signed(r.physical_qty - r.system_qty), r.notes, r.opname_by]),
        empty: 'Tidak ada stock opname pada periode ini.',
        summary: data.length ? [`${data.length} pemeriksaan: ${data.length - different} cocok, ${different} selisih.`] : []
    };
}

/* ---------- Surat jalan ---------- */

async function delivery(query) {
    requireDb();
    const id = parseCount(query.outbound_id, 1);
    if (id === null) throw new ReportError('Pilih pengiriman yang akan dibuatkan surat jalan!');
    const pool = getPool();
    const [[main]] = await pool.query(
        'SELECT o.*, l.name AS location_name, l.address AS location_address, l.is_office FROM outbounds o LEFT JOIN locations l ON o.location_id = l.location_id WHERE o.outbound_id = ?', [id]);
    if (!main) throw new ReportError('Data barang keluar tidak ditemukan!', 404);

    // Satu pengiriman = satu batch. Catatan lama tanpa batch digabung berdasarkan nomor surat jalan dan pelanggan.
    let where = ['o.outbound_id = ?', [id]];
    if (main.batch_id) where = ['o.batch_id = ?', [main.batch_id]];
    else if (main.delivery_number && main.customer_name) where = ['o.batch_id IS NULL AND o.delivery_number = ? AND o.customer_name = ?', [main.delivery_number, main.customer_name]];
    const [items] = await pool.query(
        `SELECT o.*, a.barcode_code, a.name, a.unit FROM outbounds o JOIN assets a ON o.asset_id = a.asset_id WHERE ${where[0]} ORDER BY o.outbound_id`, where[1]);
    const dates = [...new Set(items.map(r => r.outbound_date))].sort();
    const addresses = [...new Set(items.map(r => r.destination).filter(Boolean))];
    const toName = main.customer_name || (main.location_name ? `${COMPANY.name} - ${main.location_name}` : main.destination);

    return {
        title: 'SURAT JALAN',
        file: `surat-jalan-${String(main.delivery_number || id).replace(/[^\w-]+/g, '-')}`,
        landscape: false,
        meta: [[`Nomor: ${main.delivery_number || '____________________'}`, `Tanggal: ${dates.map(formatDate).join(', ')}`], ['No. Kendaraan: ________________', '']],
        parties: [
            {
                label: 'Dari',
                name: main.origin_name || COMPANY.name,
                // Catatan lama tidak punya asal; anggap dari kantor
                address: main.origin_name ? main.origin_address : COMPANY.address,
                phone: COMPANY.phone
            },
            { label: 'Kepada', name: toName || '-', address: addresses.join(' / ') || (main.is_office ? COMPANY.address : main.location_address) || null }
        ],
        columns: [
            { label: 'Barcode', width: 18 }, { label: 'Nama Barang', width: 34 }, { label: 'Jumlah', width: 10, align: 'right' },
            { label: 'Satuan', width: 10, align: 'center' }, { label: 'Keterangan', width: 24 }
        ],
        rows: items.map(r => [r.barcode_code, r.name, r.quantity, r.unit, r.purpose]),
        notes: COMPANY.deliveryNote ? [COMPANY.deliveryNote] : [],
        signs: [
            { lead: 'Hormat kami,', role: 'Pengirim', name: BLANK },
            { lead: 'Dibawa oleh,', role: 'Sopir', name: BLANK },
            { lead: 'Diterima oleh,', role: 'Penerima', name: BLANK }
        ]
    };
}

/** Jenis cetakan dan izin yang dibutuhkan (salah satu). */
const TYPES = {
    loans: { build: loans, permissions: ['sub_report_loan'] },
    bookings: { build: bookings, permissions: ['sub_report_booking'] },
    history: { build: history, permissions: ['sub_report_history'] },
    stock: { build: stock, permissions: ['sub_report_history'] },
    card: { build: card, permissions: ['sub_report_history'] },
    opname: { build: opname, permissions: ['sub_stock_opname'] },
    delivery: { build: delivery, permissions: ['sub_outbound'] }
};

async function build(type, query, user) {
    const report = await TYPES[type].build(query);
    const text = v => (v === null || v === undefined ? '-' : String(v));
    return {
        landscape: true, parties: [], empty: 'Belum ada data untuk laporan ini.', summary: [], notes: [],
        signs: [
            // Blok atasan sengaja kosong untuk tanda tangan basah; hanya operator yang memakai gambar tanda tangannya sendiri
            { lead: 'Mengetahui,', role: COMPANY.signerRole, name: COMPANY.signerName ? `( ${COMPANY.signerName} )` : BLANK },
            { lead: 'Dicetak Oleh,', role: 'Petugas Inventaris', name: `( ${user.name} )`, signed: true }
        ],
        ...report,
        meta: [...(report.meta || []), [`Tanggal Cetak: ${formatDate(todayWIB())}`, `Operator: ${user.name} (${user.divisi})`]],
        rows: report.rows.map((row, i) => [String(i + 1), ...row.map(text)]),
        columns: [{ label: 'No', width: 5, align: 'center' }, ...report.columns]
    };
}

module.exports = { TYPES, build, ReportError };
