const { getPool, isDbConnected } = require('../config/database');
const { todayWIB, isValidDate, parseCount, LOANABLE_STATUSES } = require('../utils/rules');
const { lockStock, mockStock } = require('../utils/stock');
const { _mockLocations } = require('./locationController');
const { _mockAssets } = require('./assetController');

let mockLoans = [
    {
        loan_id: 1,
        pic_name: 'Budi Santoso',
        division: 'Marketing',
        asset_id: 1,
        asset_name: 'Laptop Dell Latitude 3420',
        barcode_code: 'AST-2026-001',
        location_destination: 'Ruang Rapat Garuda',
        loan_date: '2026-05-15',
        return_date_estimate: '2026-05-18',
        actual_return_date: null,
        purpose: 'Presentasi Proyek Klien',
        status: 'Dipinjam',
        quantity: 1,
        created_at: '2026-05-15 09:00:00'
    }
];

async function getAll(req, res) {
    const status = req.query.status || '';
    try {
        if (isDbConnected()) {
            const pool = getPool();
            let sql = `
                SELECT l.*, a.barcode_code, a.name AS asset_name, c.type AS category_type
                FROM loans l
                JOIN assets a ON l.asset_id = a.asset_id
                JOIN categories c ON a.category_id = c.category_id
            `;
            const params = [];
            if (status) {
                sql += ' WHERE l.status = ?';
                params.push(status);
            }
            sql += ' ORDER BY l.loan_id DESC';

            const [rows] = await pool.query(sql, params);
            return res.json({ success: true, data: rows });
        } else {
            let data = mockLoans;
            if (status) {
                data = data.filter(l => l.status === status);
            }
            return res.json({ success: true, data });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

/** Pinjaman diambil dari satu lokasi: lokasi utama bila cukup, kalau tidak lokasi lain yang cukup. */
function loanPlace(stock, assetId, qty) {
    return [stock.home(assetId), ...stock.qty.get(assetId).keys()].find(id => stock.at(assetId, id) >= qty);
}

async function create(req, res) {
    const { pic_name, division, asset_id, location_destination, loan_date, return_date_estimate, purpose, quantity } = req.body;

    if (!pic_name || !division || !asset_id || !loan_date) {
        return res.status(400).json({ success: false, message: 'Data peminjam, aset, dan tanggal pinjam wajib diisi!' });
    }

    const qty = parseCount(quantity ?? 1, 1);
    if (qty === null) {
        return res.status(400).json({ success: false, message: 'Jumlah peminjaman harus bilangan bulat minimal 1!' });
    }
    if (!isValidDate(loan_date) || (return_date_estimate && !isValidDate(return_date_estimate))) {
        return res.status(400).json({ success: false, message: 'Format tanggal tidak valid!' });
    }
    if (loan_date > todayWIB()) {
        return res.status(400).json({ success: false, message: 'Tanggal pinjam tidak boleh di masa depan!' });
    }
    if (return_date_estimate && return_date_estimate < loan_date) {
        return res.status(400).json({ success: false, message: 'Estimasi kembali tidak boleh sebelum tanggal pinjam!' });
    }

    try {
        if (isDbConnected()) {
            const pool = getPool();
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();

                // 1. Check asset availability & current stock
                const stock = await lockStock(conn, [Number(asset_id)]);
                const asset = stock.assets.get(Number(asset_id));
                if (!asset) {
                    await conn.rollback();
                    return res.status(404).json({ success: false, message: 'Aset tidak ditemukan!' });
                }

                if (!LOANABLE_STATUSES.includes(asset.status)) {
                    await conn.rollback();
                    return res.status(400).json({ success: false, message: `Aset berstatus "${asset.status}" tidak bisa dipinjam!` });
                }
                const place = loanPlace(stock, asset.asset_id, qty);
                if (!place) {
                    await conn.rollback();
                    return res.status(400).json({ success: false, message: `Stok aset tidak mencukupi di satu lokasi! ${stock.describe(asset.asset_id, stock.home(asset.asset_id))}.` });
                }

                // 2. Insert Loan
                const insertLoanSql = `
                    INSERT INTO loans (pic_name, division, asset_id, location_id, location_destination, loan_date, return_date_estimate, purpose, status, quantity)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Dipinjam', ?)
                `;
                const [loanResult] = await conn.query(insertLoanSql, [
                    pic_name,
                    division,
                    asset_id,
                    place,
                    location_destination || '',
                    loan_date,
                    return_date_estimate || null,
                    purpose || '',
                    qty
                ]);

                // 3. Deduct Asset Quantity & Update Status if needed
                stock.add(asset.asset_id, place, -qty);
                await stock.save(conn, { byLoan: true });

                await conn.commit();
                return res.json({ success: true, message: 'Peminjaman berhasil dicatat!', id: loanResult.insertId });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            // Mock mode
            const asset = _mockAssets.find(a => a.asset_id == asset_id);
            if (!asset || asset.quantity < qty) {
                return res.status(400).json({ success: false, message: 'Stok aset tidak mencukupi atau aset tidak ditemukan!' });
            }
            if (!LOANABLE_STATUSES.includes(asset.status)) {
                return res.status(400).json({ success: false, message: `Aset berstatus "${asset.status}" tidak bisa dipinjam!` });
            }
            const stock = mockStock(_mockAssets, _mockLocations);
            const place = loanPlace(stock, asset.asset_id, qty);
            if (!place) return res.status(400).json({ success: false, message: 'Stok aset tidak mencukupi di satu lokasi!' });
            stock.add(asset.asset_id, place, -qty);
            await stock.save(null, { byLoan: true });

            const newLoan = {
                loan_id: Date.now(),
                pic_name,
                division,
                asset_id: parseInt(asset_id, 10),
                location_id: place,
                asset_name: asset.name,
                barcode_code: asset.barcode_code,
                location_destination: location_destination || '',
                loan_date,
                return_date_estimate: return_date_estimate || null,
                actual_return_date: null,
                purpose: purpose || '',
                status: 'Dipinjam',
                quantity: qty,
                created_at: new Date().toISOString()
            };
            mockLoans.unshift(newLoan);
            return res.json({ success: true, message: 'Peminjaman berhasil dicatat (Demo)!', id: newLoan.loan_id });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Gagal mencatat peminjaman: ' + err.message });
    }
}

async function returnLoan(req, res) {
    const { id } = req.params;
    const today = todayWIB();

    try {
        if (isDbConnected()) {
            const pool = getPool();
            const conn = await pool.getConnection();
            try {
                await conn.beginTransaction();

                const [loans] = await conn.query('SELECT * FROM loans WHERE loan_id = ? FOR UPDATE', [id]);
                if (loans.length === 0) {
                    await conn.rollback();
                    return res.status(404).json({ success: false, message: 'Data peminjaman tidak ditemukan!' });
                }

                const loan = loans[0];
                if (loan.status === 'Kembali') {
                    await conn.rollback();
                    return res.status(400).json({ success: false, message: 'Barang ini sudah dikembalikan sebelumnya!' });
                }

                // 1. Update loan status and actual return date
                await conn.query('UPDATE loans SET status = ?, actual_return_date = ? WHERE loan_id = ?', ['Kembali', today, id]);

                // 2. Pulihkan stok; status kondisi (mis. Rusak) tidak ditimpa
                const stock = await lockStock(conn, [loan.asset_id], { withDeleted: true });
                stock.add(loan.asset_id, stock.active(loan.location_id || stock.home(loan.asset_id)), loan.quantity);
                await stock.save(conn);

                await conn.commit();
                return res.json({ success: true, message: 'Barang berhasil dikembalikan dan stok telah dipulihkan!' });
            } catch (txErr) {
                await conn.rollback();
                throw txErr;
            } finally {
                conn.release();
            }
        } else {
            const loan = mockLoans.find(l => l.loan_id == id);
            if (!loan) return res.status(404).json({ success: false, message: 'Data tidak ditemukan!' });
            if (loan.status === 'Kembali') return res.status(400).json({ success: false, message: 'Barang ini sudah dikembalikan sebelumnya!' });
            loan.status = 'Kembali';
            loan.actual_return_date = today;

            const asset = _mockAssets.find(a => a.asset_id == loan.asset_id);
            if (asset) {
                const stock = mockStock(_mockAssets, _mockLocations);
                stock.add(asset.asset_id, loan.location_id || stock.home(asset.asset_id), loan.quantity);
                await stock.save(null);
            }
            return res.json({ success: true, message: 'Barang berhasil dikembalikan (Demo)!' });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: 'Gagal memproses pengembalian: ' + err.message });
    }
}

module.exports = { getAll, create, returnLoan };
