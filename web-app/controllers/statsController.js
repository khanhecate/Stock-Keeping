const COMPANY = require('../public/js/company');
const { getPool, isDbConnected } = require('../config/database');
const { _mockAssets } = require('./assetController');

/** Buang data peminjaman bila modulnya nonaktif atau user tidak punya izinnya. */
function redact(user, payload) {
    const allowed = (moduleKey, reportKey) => user.permissions.includes(moduleKey)
        || (user.permissions.includes(reportKey) && !user.disabledModules.includes(moduleKey));
    if (!allowed('sub_loan', 'sub_report_loan')) {
        payload.stats.activeLoans = null;
        payload.recentLoans = null;
    }
    return payload;
}

async function getDashboardStats(req, res) {
    const send = payload => res.json(redact(req.user, payload));
    try {
        if (isDbConnected()) {
            const pool = getPool();

            // 1. Total Assets
            const [assetRows] = await pool.query('SELECT COUNT(*) AS total, SUM(quantity) AS total_qty FROM assets WHERE is_deleted = 0');
            const totalAssets = assetRows[0].total || 0;
            const totalQuantity = assetRows[0].total_qty || 0;

            // 2. Active Loans (Dipinjam)
            const [loanRows] = await pool.query("SELECT COUNT(*) AS active_loans FROM loans WHERE status = 'Dipinjam'");
            const activeLoans = loanRows[0].active_loans || 0;

            // 3. Low/Empty Stock (batas dari Pengaturan Aplikasi)
            const [lowStockRows] = await pool.query('SELECT COUNT(*) AS low_stock FROM assets WHERE is_deleted = 0 AND quantity <= ?', [COMPANY.lowStock]);
            const lowStock = lowStockRows[0].low_stock || 0;

            // 4. Recent Loans
            const [recentLoans] = await pool.query(`
                SELECT l.loan_id, l.pic_name, l.division, l.loan_date, l.status, a.name AS asset_name, a.barcode_code
                FROM loans l JOIN assets a ON l.asset_id = a.asset_id
                ORDER BY l.loan_id DESC LIMIT 5
            `);

            // 5. Categories breakdown
            const [categoryStats] = await pool.query(`
                SELECT c.name, COUNT(a.asset_id) AS asset_count, IFNULL(SUM(a.quantity), 0) AS total_stock
                FROM categories c
                LEFT JOIN assets a ON c.category_id = a.category_id AND a.is_deleted = 0
                WHERE c.is_deleted = 0
                GROUP BY c.category_id, c.name
                ORDER BY asset_count DESC
            `);

            return send({
                success: true,
                stats: {
                    totalAssets,
                    totalQuantity,
                    activeLoans,
                    lowStock
                },
                recentLoans,
                categoryStats
            });
        } else {
            // Mock stats for demo
            return send({
                success: true,
                stats: {
                    totalAssets: _mockAssets.filter(a => a.is_deleted === 0).length,
                    totalQuantity: _mockAssets.reduce((acc, a) => acc + a.quantity, 0),
                    activeLoans: 1,
                    lowStock: _mockAssets.filter(a => a.quantity <= COMPANY.lowStock).length
                },
                recentLoans: [
                    { loan_id: 1, pic_name: 'Budi Santoso', division: 'Marketing', loan_date: '2026-05-15', status: 'Dipinjam', asset_name: 'Laptop Dell Latitude 3420', barcode_code: 'AST-2026-001' }
                ],
                categoryStats: [
                    { name: 'Elektronik & IT', asset_count: 2, total_stock: 7 },
                    { name: 'Alat Tulis Kantor (ATK)', asset_count: 1, total_stock: 35 },
                    { name: 'Furniture & Kantor', asset_count: 1, total_stock: 12 }
                ]
            });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = { getDashboardStats };
