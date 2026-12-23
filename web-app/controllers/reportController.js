const { getPool, isDbConnected } = require('../config/database');
const { todayWIB } = require('../utils/rules');
const COMPANY = require('../public/js/company');
const { withStocks, stockText } = require('../utils/stock');
const ExcelJS = require('exceljs');

async function getAssetHistory(req, res) {
    const { start_date, end_date } = req.query;
    try {
        if (isDbConnected()) {
            const pool = getPool();
            let sql = `
                SELECT DATE(a.created_at) AS trans_date, a.barcode_code, a.name AS asset_name,
                       'Barang Masuk' AS trans_type,
                       -- Pindah antar gudang tidak mengubah total. Stok awal = stok sekarang + keluar + masih dipinjam - diterima - selisih stock opname
                       GREATEST(0, a.quantity
                           + IFNULL((SELECT SUM(o2.quantity) FROM outbounds o2 WHERE o2.asset_id = a.asset_id AND (o2.origin_location_id IS NULL OR o2.location_id IS NULL)), 0)
                           + IFNULL((SELECT SUM(l2.quantity) FROM loans l2 WHERE l2.asset_id = a.asset_id AND l2.status = 'Dipinjam'), 0)
                           - IFNULL((SELECT SUM(i2.quantity) FROM inbounds i2 WHERE i2.asset_id = a.asset_id), 0)
                           - IFNULL((SELECT SUM(so2.physical_qty - so2.system_qty - so2.late_change) FROM stock_opnames so2 WHERE so2.asset_id = a.asset_id), 0)) AS quantity,
                       IFNULL(l.name, '-') AS location, 'Stok Awal / Registrasi' AS purpose
                FROM assets a
                LEFT JOIN locations l ON a.location_id = l.location_id
                WHERE a.is_deleted = 0

                UNION ALL

                SELECT i.inbound_date AS trans_date, a.barcode_code, a.name AS asset_name,
                       'Barang Masuk' AS trans_type, i.quantity, IFNULL(l.name, '-') AS location,
                       CONCAT('Penerimaan', IF(s.name IS NULL, '', CONCAT(' dari ', s.name)), IF(i.receipt_number IS NULL, '', CONCAT(' - No: ', i.receipt_number)), IF(i.doc_number IS NULL, '', CONCAT(' - Dok: ', i.doc_number))) AS purpose
                FROM inbounds i
                JOIN assets a ON i.asset_id = a.asset_id
                LEFT JOIN locations l ON l.location_id = IFNULL(i.location_id, a.location_id)
                LEFT JOIN suppliers s ON i.supplier_id = s.supplier_id

                UNION ALL

                SELECT DATE(so.created_at) AS trans_date, a.barcode_code, a.name AS asset_name,
                       'Stock Opname' AS trans_type, so.physical_qty - so.system_qty - so.late_change AS quantity, IFNULL(l.name, '-') AS location,
                       CONCAT('Stok sistem ', so.system_qty, ', fisik ', so.physical_qty, IF(so.late_change = 0, '', CONCAT(' (transaksi menyusul ', IF(so.late_change > 0, '+', ''), so.late_change, ')')), IF(so.notes IS NULL, '', CONCAT(' - ', so.notes))) AS purpose
                FROM stock_opnames so
                JOIN assets a ON so.asset_id = a.asset_id
                LEFT JOIN locations l ON l.location_id = IFNULL(so.location_id, a.location_id)

                UNION ALL

                SELECT o.outbound_date AS trans_date, a.barcode_code, a.name AS asset_name,
                       IF(o.origin_location_id IS NOT NULL AND o.location_id IS NOT NULL, 'Pindah Gudang', 'Barang Keluar') AS trans_type, o.quantity,
                       IFNULL(CONCAT_WS(' ke ', ol.name, l.name), '-') AS location,
                       CONCAT_WS(' - ', CONCAT('Pelanggan: ', o.customer_name), CONCAT('Tujuan: ', o.destination), CONCAT('SJ: ', o.delivery_number), NULLIF(o.purpose, '')) AS purpose
                FROM outbounds o
                JOIN assets a ON o.asset_id = a.asset_id
                LEFT JOIN locations l ON o.location_id = l.location_id
                LEFT JOIN locations ol ON o.origin_location_id = ol.location_id

                UNION ALL

                SELECT ln.loan_date AS trans_date, a.barcode_code, a.name AS asset_name,
                       CONCAT('Peminjaman (', ln.status, ')') AS trans_type, ln.quantity, IFNULL(ln.location_destination, '-') AS location,
                       CONCAT(ln.pic_name, ' (', ln.division, ') - ', IFNULL(ln.purpose, '')) AS purpose
                FROM loans ln
                JOIN assets a ON ln.asset_id = a.asset_id
            `;

            if (start_date && end_date) {
                sql = `SELECT * FROM (${sql}) AS history WHERE NOT (purpose = 'Stok Awal / Registrasi' AND quantity = 0) AND trans_date BETWEEN ? AND ? ORDER BY trans_date DESC`;
                const [rows] = await pool.query(sql, [start_date, end_date]);
                return res.json({ success: true, data: rows });
            } else {
                sql = `SELECT * FROM (${sql}) AS history WHERE NOT (purpose = 'Stok Awal / Registrasi' AND quantity = 0) ORDER BY trans_date DESC LIMIT 200`;
                const [rows] = await pool.query(sql);
                return res.json({ success: true, data: rows });
            }
        } else {
            // Mock sample
            const sampleHistory = [
                { trans_date: '2026-05-16', barcode_code: 'AST-2026-003', asset_name: 'Kertas HVS A4 80gr PaperOne', trans_type: 'Barang Keluar', quantity: 5, location: 'Ruang Staff Lantai 2', purpose: 'Kebutuhan cetak operasional' },
                { trans_date: '2026-05-15', barcode_code: 'AST-2026-001', asset_name: 'Laptop Dell Latitude 3420', trans_type: 'Peminjaman (Dipinjam)', quantity: 1, location: 'Ruang Rapat Garuda', purpose: 'Budi Santoso (Marketing) - Presentasi' },
                { trans_date: '2026-05-12', barcode_code: 'AST-2026-003', asset_name: 'Kertas HVS A4 80gr PaperOne', trans_type: 'Barang Masuk', quantity: 40, location: 'Gudang Utama Lantai 1', purpose: 'Stok Awal' },
                { trans_date: '2026-05-10', barcode_code: 'AST-2026-001', asset_name: 'Laptop Dell Latitude 3420', trans_type: 'Barang Masuk', quantity: 5, location: 'Ruang Server / IT', purpose: 'Stok Awal' }
            ];
            return res.json({ success: true, data: sampleHistory });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/** Laporan stok per gudang dan periode: isi dan angkanya sama persis dengan cetakannya. */
async function addStockReport(sheet, req) {
    const { build } = require('./reportBuilder'); // di sini karena reportBuilder juga memuat file ini
    const report = await build('stock', req.query, req.user);
    sheet.addRow([report.title]).font = { bold: true, size: 14 };
    report.meta.forEach(pair => pair.filter(Boolean).forEach(text => sheet.addRow([text])));
    sheet.addRow([]);

    const header = sheet.addRow(report.columns.map(c => c.label));
    report.rows.forEach(row => sheet.addRow(row.map((text, i) => (i === 0 || report.columns[i].align === 'right' ? Number(text) : text))));
    report.columns.forEach((c, i) => { sheet.getColumn(i + 1).width = Math.max(c.width * 1.3, 7); });
    sheet.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number + report.rows.length, column: report.columns.length } };
    sheet.views = [{ state: 'frozen', ySplit: header.number }];

    sheet.addRow([]);
    (report.rows.length ? [...report.summary, ...report.notes] : [report.empty]).forEach(text => sheet.addRow([text]));
    return header;
}

async function exportExcel(req, res) {
    const { type } = req.query; // 'asset' (laporan stok per periode), 'loan', 'booking', 'stock' (stok saat ini)
    try {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = COMPANY.name;
        workbook.created = new Date();

        const sheet = workbook.addWorksheet('Laporan');
        let headerRow = null;

        if (type === 'asset') {
            headerRow = await addStockReport(sheet, req);
        } else if (type === 'loan') {
            sheet.columns = [
                { header: 'No', key: 'no', width: 6 },
                { header: 'Nama Peminjam (PIC)', key: 'pic', width: 22 },
                { header: 'Divisi', key: 'division', width: 18 },
                { header: 'Barcode', key: 'barcode', width: 16 },
                { header: 'Nama Aset', key: 'asset', width: 28 },
                { header: 'Qty', key: 'qty', width: 8 },
                { header: 'Lokasi Tujuan', key: 'loc', width: 22 },
                { header: 'Tgl Pinjam', key: 'date_loan', width: 14 },
                { header: 'Estimasi Kembali', key: 'date_return', width: 16 },
                { header: 'Status', key: 'status', width: 12 }
            ];

            if (isDbConnected()) {
                const pool = getPool();
                const [rows] = await pool.query(`
                    SELECT l.*, a.barcode_code, a.name AS asset_name 
                    FROM loans l JOIN assets a ON l.asset_id = a.asset_id 
                    ORDER BY l.loan_id DESC
                `);
                rows.forEach((r, idx) => {
                    sheet.addRow({
                        no: idx + 1,
                        pic: r.pic_name,
                        division: r.division,
                        barcode: r.barcode_code,
                        asset: r.asset_name,
                        qty: r.quantity,
                        loc: r.location_destination,
                        date_loan: r.loan_date,
                        date_return: r.return_date_estimate,
                        status: r.status
                    });
                });
            }
        } else if (type === 'booking') {
            sheet.columns = [
                { header: 'No', key: 'no', width: 6 },
                { header: 'Nama Ruangan', key: 'room', width: 24 },
                { header: 'Waktu Mulai', key: 'start', width: 20 },
                { header: 'Waktu Selesai', key: 'end', width: 20 },
                { header: 'PIC', key: 'pic', width: 20 },
                { header: 'Divisi', key: 'division', width: 18 },
                { header: 'Peserta', key: 'participants', width: 10 },
                { header: 'Keperluan', key: 'purpose', width: 30 },
                { header: 'Status', key: 'status', width: 14 }
            ];

            if (isDbConnected()) {
                const pool = getPool();
                const [rows] = await pool.query(`
                    SELECT b.*, r.name AS room_name 
                    FROM meeting_bookings b JOIN meeting_rooms r ON b.room_id = r.room_id 
                    ORDER BY b.start_time DESC
                `);
                rows.forEach((r, idx) => {
                    sheet.addRow({
                        no: idx + 1,
                        room: r.room_name,
                        start: r.start_time,
                        end: r.end_time,
                        pic: r.pic_name,
                        division: r.division,
                        participants: r.participants,
                        purpose: r.purpose,
                        status: r.status
                    });
                });
            }
        } else {
            // Stok saat ini (halaman Stock Opname)
            sheet.columns = [
                { header: 'No', key: 'no', width: 6 },
                { header: 'Barcode', key: 'barcode', width: 16 },
                { header: 'Nama Aset / Barang', key: 'name', width: 30 },
                { header: 'Kategori', key: 'category', width: 20 },
                { header: 'Stok', key: 'qty', width: 10 },
                { header: 'Satuan', key: 'unit', width: 10 },
                { header: 'Status', key: 'status', width: 14 },
                { header: 'Lokasi', key: 'location', width: 40 }
            ];

            if (isDbConnected()) {
                const pool = getPool();
                const [rows] = await pool.query(`
                    SELECT a.*, c.name AS category_name, l.name AS location_name 
                    FROM assets a 
                    LEFT JOIN categories c ON a.category_id = c.category_id 
                    LEFT JOIN locations l ON a.location_id = l.location_id 
                    WHERE a.is_deleted = 0 
                    ORDER BY a.name ASC
                `);
                (await withStocks(pool, rows)).forEach((r, idx) => {
                    sheet.addRow({
                        no: idx + 1,
                        barcode: r.barcode_code,
                        name: r.name,
                        category: r.category_name,
                        qty: r.quantity,
                        unit: r.unit,
                        status: r.status,
                        location: stockText(r)
                    });
                });
            }
        }

        // Style header row
        headerRow ??= sheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E293B' }
        };
        headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="Laporan_${type === 'asset' ? 'Stok_Barang' : type || 'Inventory'}_${todayWIB()}.xlsx"`);

        await workbook.xlsx.write(res);
        res.end();
    } catch (err) {
        if (err.status) return res.status(err.status).json({ success: false, message: err.message });
        console.error('Excel Export error:', err);
        res.status(500).json({ success: false, message: 'Gagal mengekspor Excel: ' + err.message });
    }
}

module.exports = { getAssetHistory, exportExcel };
