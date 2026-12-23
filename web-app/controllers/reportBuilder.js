/**
 * Isi semua cetakan. Pratinjau di browser dan PDF memakai hasil yang sama persis dari build():
 * { title, file, landscape, meta: [[kiri, kanan]], sections: [{ meta, rows, summary }] (pengganti rows kalau tabelnya lebih dari satu), parties: [{ label, name, address, phone }], columns: [{ label, width, align }], rows: [[teks]],
 *   empty, summary: [teks], notes: [teks], signs: [{ lead, role, name, signed }] }
 */
const { getPool, isDbConnected } = require('../config/database');
const { isValidDate, todayWIB, parseCount } = require('../utils/rules');
const COMPANY = require('../public/js/company');
const { withStocks, stockText } = require('../utils/stock');
const { stockPeriod } = require('../utils/stockReport');
const { nextNumber, withNumberLock } = require('../utils/docNumber');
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

/** Satu bulan sebelum hari ini; akhir bulan disesuaikan (31 Maret menjadi 28 Februari). */
function monthAgo(day) {
    const [y, m, d] = day.split('-').map(Number);
    const last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 2, Math.min(d, last))).toISOString().slice(0, 10);
}

/** query: from, to (bawaan: 1 bulan terakhir), location_id = "5,7" (kosong = semua gudang). */
async function stock(query) {
    requireDb();
    const today = todayWIB();
    const to = query.to || today;
    if (!isValidDate(to) || (query.from && !isValidDate(query.from))) throw new ReportError('Tanggal tidak valid!');
    const from = query.from || monthAgo(to);
    if (from > to) throw new ReportError('Tanggal awal tidak boleh setelah tanggal akhir!');
    if (to > today) throw new ReportError('Tanggal akhir tidak boleh setelah hari ini!');
    const ids = [...new Set(String(query.location_id || '').split(',').filter(Boolean).map(id => parseCount(id, 1)))];
    const { places, items } = await stockPeriod(from, to, ids);
    if (places.length !== ids.length) throw new ReportError('Gudang tidak ditemukan!');

    const onePlace = places.length === 1; // satu gudang: kolom Lokasi hanya mengulang judul
    const empty = items.filter(r => r.closing === 0).length;
    const closingDay = to === today ? 'sekarang' : `per ${formatDate(to)}`;
    return {
        title: 'LAPORAN STOK BARANG',
        file: 'laporan-stok-barang',
        meta: [[`Periode: ${from === to ? formatDate(from) : `${formatDate(from)} s/d ${formatDate(to)}`}`, `Gudang: ${places.map(l => l.name).join(', ') || 'Semua gudang'}`]],
        columns: [
            { label: 'Barcode', width: 13 }, { label: 'Nama Barang', width: onePlace ? 34 : 24 }, { label: 'Kategori', width: 13 },
            ...(onePlace ? [] : [{ label: 'Lokasi Stok Akhir', width: 18 }]),
            { label: 'Stok Awal', width: 7, align: 'right' }, { label: 'Masuk', width: 7, align: 'right' }, { label: 'Keluar', width: 7, align: 'right' },
            { label: 'Selisih Opname', width: 8, align: 'right' }, { label: 'Stok Akhir', width: 7, align: 'right' }, { label: 'Satuan', width: 8, align: 'center' }
        ],
        rows: items.map(r => [r.barcode_code, r.name, r.category_name, ...(onePlace ? [] : [r.stocks.length ? stockText(r) : '-']),
            r.opening, r.in, r.out, r.adjust ? signed(r.adjust) : 0, r.closing, r.unit]),
        empty: 'Tidak ada barang di gudang dan periode ini.',
        summary: items.length ? [`Jumlah: ${items.length} jenis barang. Stok ${closingDay}: ${items.length - empty} ada, ${empty} kosong.`] : [],
        notes: [
            `Stok akhir = stok awal + masuk - keluar + selisih opname. ${places.length ? 'Pindah gudang ke atau dari gudang terpilih dihitung sebagai masuk atau keluar.' : 'Pindah antar gudang tidak mengubah jumlah.'}`,
            ...(items.some(r => r.created_on > from) ? ['Barang yang didaftarkan di tengah periode memakai stok saat didaftarkan sebagai stok awal.'] : []),
            ...(items.some(r => r.opening < 0 || r.closing < 0) ? ['PERHATIAN: ada stok minus. Artinya ada transaksi bertanggal mundur atau catatan lama tanpa lokasi. Periksa dengan stock opname.'] : [])
        ]
    };
}

/* ---------- Kartu stok ---------- */

/** Kartu satu barang: semua mutasinya berurutan dengan saldo berjalan. Argumen kedua = baris transaksi milik barang ini. */
function stockCard(item, { inbounds, outbounds, borrowed, opnames }) {
    const join = (...parts) => parts.filter(Boolean).join(' - ');
    const recordedOn = r => String(r.created_at).slice(0, 10);
    const isScheduled = r => r.outbound_date > recordedOn(r);
    // Pindah antar gudang tidak mengubah total. Kiriman lama tanpa lokasi asal dulu mengurangi total.
    const isTransfer = r => r.origin_location_id && r.location_id;
    const events = [
        ...inbounds.map(r => ({
            date: r.inbound_date, at: r.created_at, change: r.quantity,
            text: join(`Barang masuk${r.supplier_name ? ` dari ${r.supplier_name}` : ''}${r.location_name ? ` ke ${r.location_name}` : ''}`, r.receipt_number && `No: ${r.receipt_number}`, r.doc_number && `Dok: ${r.doc_number}`, r.notes)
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
    events.forEach(e => { e.balance = balance += e.change; });
    return { item, events, opening, totalIn, totalOut, negative: opening < 0 || events.some(e => e.balance < 0), returned: borrowed.some(r => r.status === 'Kembali') };
}

const CARD_MOVES = {
    in: { label: 'Barang masuk', test: e => e.change > 0 },
    out: { label: 'Barang keluar', test: e => e.change < 0 }
};
const CARD_STOCK = {
    below: { label: 'di bawah', test: (n, limit) => n < limit },
    above: { label: 'di atas', test: (n, limit) => n > limit }
};

/** query: asset_id = "3,8" (kosong = semua barang), move = in|out, stock = below|above dengan qty (stok sekarang). */
async function card(query) {
    requireDb();
    const ids = [...new Set(String(query.asset_id || '').split(',').filter(Boolean).map(id => parseCount(id, 1)))];
    if (ids.includes(null)) throw new ReportError('Pilihan barang tidak valid!');
    if ((query.move && !Object.hasOwn(CARD_MOVES, query.move)) || (query.stock && !Object.hasOwn(CARD_STOCK, query.stock))) throw new ReportError('Filter tidak dikenal!');
    const move = CARD_MOVES[query.move];
    const level = CARD_STOCK[query.stock];
    const limit = level ? parseCount(query.qty, 0) : null;
    if (level && limit === null) throw new ReportError('Isi batas stok dengan bilangan bulat minimal 0!');

    const pool = getPool();
    const [found] = await pool.query(
        `SELECT a.*, c.name AS category_name, l.name AS location_name FROM assets a
         LEFT JOIN categories c ON a.category_id = c.category_id
         LEFT JOIN locations l ON a.location_id = l.location_id
         WHERE ${ids.length ? 'a.asset_id IN (?)' : 'a.is_deleted = 0'} ORDER BY a.name, a.asset_id`, ids.length ? [ids] : []);
    if (found.length < ids.length) throw new ReportError('Barang tidak ditemukan!', 404);
    const items = (await withStocks(pool, found)).filter(item => !level || level.test(item.quantity, limit));

    let cards = [];
    if (items.length) {
        const picked = items.map(item => item.asset_id);
        const [[inbounds], [outbounds], [borrowed], [opnames]] = await Promise.all([
            pool.query('SELECT i.*, s.name AS supplier_name, l.name AS location_name FROM inbounds i LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id LEFT JOIN locations l ON l.location_id = i.location_id WHERE i.asset_id IN (?)', [picked]),
            pool.query('SELECT o.*, l.name AS location_name, ol.name AS origin_location_name FROM outbounds o LEFT JOIN locations l ON o.location_id = l.location_id LEFT JOIN locations ol ON o.origin_location_id = ol.location_id WHERE o.asset_id IN (?)', [picked]),
            pool.query('SELECT * FROM loans WHERE asset_id IN (?)', [picked]),
            pool.query('SELECT so.*, l.name AS location_name FROM stock_opnames so LEFT JOIN locations l ON l.location_id = so.location_id WHERE so.asset_id IN (?)', [picked])
        ]);
        const byItem = rows => rows.reduce((map, r) => {
            if (!map.has(r.asset_id)) map.set(r.asset_id, []);
            map.get(r.asset_id).push(r);
            return map;
        }, new Map());
        const moves = { inbounds: byItem(inbounds), outbounds: byItem(outbounds), borrowed: byItem(borrowed), opnames: byItem(opnames) };
        cards = items.map(item => stockCard(item, Object.fromEntries(Object.entries(moves).map(([kind, rows]) => [kind, rows.get(item.asset_id) || []]))))
            .filter(c => !move || c.events.some(move.test));
    }

    const cardRows = c => [
        // Saldo awal hanya masuk akal kalau semua mutasinya ditampilkan
        ...(move ? [] : [['-', 'Saldo awal', '', '', c.opening]]),
        ...c.events.filter(e => !move || move.test(e)).map(e => [e.date, e.text, e.change > 0 ? e.change : '', e.change < 0 ? -e.change : '', e.balance])
    ];
    const cardSummary = c => `${[query.move !== 'out' && `Total masuk ${c.totalIn}`, query.move !== 'in' && `total keluar ${c.totalOut}`, `stok sekarang ${c.item.quantity} ${c.item.unit || 'pcs'}`]
        .filter(Boolean).join(', ').replace(/^t/, 'T')}.`;
    const cardMeta = c => [
        [`Barang: ${c.item.name}`, `Kode: ${c.item.barcode_code || '-'}`],
        [`Kategori: ${c.item.category_name || '-'}`, `Lokasi: ${stockText(c.item)}`]
    ];
    const filters = [move && `Mutasi: ${move.label}`, level && `Stok sekarang: ${level.label} ${limit}`].filter(Boolean);
    const single = cards.length === 1;
    const minus = cards.filter(c => c.negative);
    return {
        title: 'KARTU STOK BARANG',
        file: single ? `kartu-stok-${cards[0].item.asset_id}` : 'kartu-stok',
        meta: [
            ...(single ? cardMeta(cards[0]) : [[ids.length ? `Barang: ${ids.length} dipilih` : 'Barang: Semua barang', `Dicetak: ${cards.length} barang`]]),
            ...(filters.length ? [[filters[0], filters[1] || '']] : [])
        ],
        columns: [
            { label: 'Tanggal', width: 12, align: 'center' }, { label: 'Keterangan', width: 52 },
            { label: 'Masuk', width: 9, align: 'right' }, { label: 'Keluar', width: 9, align: 'right' }, { label: 'Saldo', width: 9, align: 'right' }
        ],
        rows: single ? cardRows(cards[0]) : [],
        sections: cards.length > 1 ? cards.map(c => ({ meta: cardMeta(c), rows: cardRows(c), summary: cardSummary(c) })) : [],
        empty: 'Tidak ada barang yang cocok dengan filter ini.',
        summary: single ? [cardSummary(cards[0])] : [],
        notes: cards.length ? [
            'Saldo adalah total semua lokasi dan dihitung mundur dari stok sekarang. Perpindahan antar gudang tidak mengubah saldo.',
            ...(move ? [`Hanya mutasi yang ${query.move === 'in' ? 'menambah' : 'mengurangi'} stok yang ditampilkan, termasuk peminjaman dan selisih stock opname. Saldo tetap menghitung semua mutasi.`] : []),
            ...(cards.some(c => c.returned) ? ['Pengembalian tidak menyimpan jam, jadi ditaruh di akhir harinya. Saldo di tengah hari itu bisa berbeda dari kejadian sebenarnya.'] : []),
            ...(minus.length ? [`PERHATIAN: ada saldo minus${single ? '' : ` pada ${minus.map(c => c.item.name).join(', ')}`}. Artinya ada transaksi bertanggal mundur atau perubahan stok yang tidak tercatat. Periksa dengan stock opname.`] : [])
        ] : []
    };
}

/* ---------- Berita acara stock opname ---------- */

/** Nomor berita acara satu periode: dibuat saat pertama dibuka, lalu tetap sama setiap dicetak ulang. */
async function opnameNumber(from, to) {
    const saved = async conn => (await conn.query('SELECT doc_number FROM opname_reports WHERE date_from = ? AND date_to = ?', [from, to]))[0][0]?.doc_number;
    return await saved(getPool()) || withNumberLock(async conn => {
        const existing = await saved(conn); // dibuka orang lain pada saat yang sama
        if (existing) return existing;
        await conn.beginTransaction();
        try {
            const number = await nextNumber(conn, 'opname', to);
            if (number) await conn.query('INSERT INTO opname_reports (date_from, date_to, doc_number) VALUES (?, ?, ?)', [from, to, number]);
            await conn.commit();
            return number;
        } catch (err) {
            await conn.rollback();
            throw err;
        }
    });
}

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
    const number = data.length ? await opnameNumber(from, to) : null;
    return {
        title: 'BERITA ACARA STOCK OPNAME',
        file: 'berita-acara-stock-opname',
        meta: [[`Periode pemeriksaan: ${from === to ? formatDate(from) : `${formatDate(from)} s/d ${formatDate(to)}`}`, number ? `Nomor: ${number}` : '']],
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
        meta: [[`Nomor: ${main.delivery_number || '____________________'}${main.revision ? ` (Revisi ${main.revision})` : ''}`, `Tanggal: ${dates.map(formatDate).join(', ')}`], ['No. Kendaraan: ________________', '']],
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
    const numbered = rows => rows.map((row, i) => [String(i + 1), ...row.map(text)]);
    return {
        landscape: true, sections: [], parties: [], empty: 'Belum ada data untuk laporan ini.', summary: [], notes: [],
        signs: [
            // Blok atasan sengaja kosong untuk tanda tangan basah; hanya operator yang memakai gambar tanda tangannya sendiri
            { lead: 'Mengetahui,', role: COMPANY.signerRole, name: COMPANY.signerName ? `( ${COMPANY.signerName} )` : BLANK },
            { lead: 'Dicetak Oleh,', role: 'Petugas Inventaris', name: `( ${user.name} )`, signed: true }
        ],
        ...report,
        meta: [...(report.meta || []), [`Tanggal Cetak: ${formatDate(todayWIB())}`, `Operator: ${user.name} (${user.divisi})`]],
        rows: numbered(report.rows),
        sections: (report.sections || []).map(s => ({ ...s, rows: numbered(s.rows) })),
        columns: [{ label: 'No', width: 5, align: 'center' }, ...report.columns]
    };
}

module.exports = { TYPES, build, ReportError };
