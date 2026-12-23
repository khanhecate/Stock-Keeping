const express = require('express');
const router = express.Router();

const { requireAuth, requireAny } = require('../middleware/auth');

const authController = require('../controllers/authController');
const assetController = require('../controllers/assetController');
const categoryController = require('../controllers/categoryController');
const roomController = require('../controllers/roomController');
const locationController = require('../controllers/locationController');
const statusController = require('../controllers/statusController');
const supplierController = require('../controllers/supplierController');
const loanController = require('../controllers/loanController');
const inboundController = require('../controllers/inboundController');
const outboundController = require('../controllers/outboundController');
const bookingController = require('../controllers/bookingController');
const stockOpnameController = require('../controllers/stockOpnameController');
const reportController = require('../controllers/reportController');
const pdfController = require('../controllers/pdfController');
const signatureController = require('../controllers/signatureController');
const statsController = require('../controllers/statsController');
const userController = require('../controllers/userController');
const accessController = require('../controllers/accessController');
const moduleController = require('../controllers/moduleController');
const itemController = require('../controllers/itemController');
const settingsController = require('../controllers/settingsController');
const syncController = require('../controllers/syncController');

/* ==========================================================================
   Rute publik (tanpa login)
   ========================================================================== */
router.post('/auth/login', authController.login);
router.post('/auth/logout', authController.logout);
router.get('/auth/profile', authController.getProfile); // status server/DB
router.get('/settings', settingsController.get); // nama dan ikon tampil di halaman login
router.get('/settings/logo', settingsController.getLogoFile);

/* ==========================================================================
   Semua rute di bawah ini wajib login. Izin (policy) dicek per endpoint
   berdasarkan kunci modul di tabel access_roles.
   ========================================================================== */
router.use(requireAuth);

router.get('/auth/me', authController.me);

// Tanda tangan milik sendiri (semua user yang login). Body = file gambar mentah, maks 1 MB.
const rawImage = express.raw({ type: ['image/png', 'image/jpeg'], limit: '1mb' });
const imageBody = (req, res, next) => rawImage(req, res, err => err
    ? res.status(err.status || 400).json({ success: false, message: err.status === 413 ? 'Ukuran file maksimal 1 MB.' : 'File tidak bisa dibaca.' })
    : next());
router.get('/auth/signature', signatureController.get);
router.put('/auth/signature', imageBody, signatureController.save);
router.delete('/auth/signature', signatureController.remove);

// Data referensi (dropdown) boleh dibaca semua user yang login; ubah data butuh izin modul
const ref = (key) => ({ write: requireAny(key) });

// 1. Dashboard
router.get('/stats/dashboard', requireAny('menu_dashboard'), statsController.getDashboardStats);

// 2. Assets (dibaca juga oleh modul transaksi dan laporan untuk pilihan barang)
const canReadItems = requireAny('sub_asset', 'sub_loan', 'sub_inbound', 'sub_outbound', 'sub_stock_opname', 'sub_report_history', 'sub_report_loan');
router.get('/assets', canReadItems, assetController.getAllAssets);
router.get('/assets/available-for-loan', requireAny('sub_loan'), assetController.getAvailableForLoan);
router.get('/assets/next-code', requireAny('sub_asset'), assetController.getNextCode);
router.post('/assets', requireAny('sub_asset'), assetController.createAsset);
router.put('/assets/:id', requireAny('sub_asset'), assetController.updateAsset);
router.delete('/assets/:id', requireAny('sub_asset'), assetController.deleteAsset);

// Popup barang: detail, gambar, dan label barcode
router.get('/assets/by-code/:code', canReadItems, itemController.getByCode);
router.get('/assets/:id/image', canReadItems, itemController.getImage);
router.put('/assets/:id/image', requireAny('sub_asset'), imageBody, itemController.saveImage);
router.delete('/assets/:id/image', requireAny('sub_asset'), itemController.removeImage);
router.get('/barcodes/pdf', canReadItems, itemController.labelsPdf);

// 3-7. Master data
[
    ['/categories', categoryController, 'sub_category'],
    ['/rooms', roomController, 'sub_room'],
    ['/locations', locationController, 'sub_location'],
    ['/statuses', statusController, 'sub_status'],
    ['/suppliers', supplierController, 'sub_supplier']
].forEach(([path, controller, key]) => {
    const { write } = ref(key);
    router.get(path, controller.getAll);
    router.post(path, write, controller.create);
    router.put(`${path}/:id`, write, controller.update);
    router.delete(`${path}/:id`, write, controller.remove);
});

// 8. Loans (Peminjaman & Pengembalian)
router.get('/loans', requireAny('sub_loan', 'sub_report_loan'), loanController.getAll);
router.post('/loans', requireAny('sub_loan'), loanController.create);
router.put('/loans/:id/return', requireAny('sub_loan'), loanController.returnLoan);

// 8b. Inbounds (Barang Masuk / Penerimaan)
router.get('/inbounds', requireAny('sub_inbound'), inboundController.getAll);
router.post('/inbounds', requireAny('sub_inbound'), inboundController.create);
router.delete('/inbounds/:id', requireAny('sub_inbound'), requireAny('admin_modules'), inboundController.remove);

// 9. Outbounds (Barang Keluar)
router.get('/outbounds', requireAny('sub_outbound'), outboundController.getAll);
router.get('/outbounds/destinations', requireAny('sub_outbound'), outboundController.getDestinations);
router.get('/outbounds/next-number', requireAny('sub_outbound'), outboundController.getNextNumber);
router.get('/outbounds/by-number', requireAny('sub_outbound'), outboundController.getByNumber);
router.post('/outbounds', requireAny('sub_outbound'), outboundController.create);
router.delete('/outbounds/:id', requireAny('sub_outbound'), requireAny('admin_modules'), outboundController.remove);

// 9b. Transaksi dari Desktop (izin per jenis dicek di controller) dan pemeriksaannya oleh admin
router.get('/sync/ping', syncController.requireDb, syncController.ping);
router.post('/sync/transactions', syncController.requireDb, syncController.receive);
router.get('/sync/review', requireAny('admin_modules'), syncController.getReview);
router.post('/sync/review/:id/process', requireAny('admin_modules'), syncController.requireDb, syncController.process);
router.post('/sync/review/:id/reject', requireAny('admin_modules'), syncController.requireDb, syncController.reject);

// 10. Meeting Bookings (Pemesanan Ruangan)
router.get('/bookings', requireAny('sub_booking', 'sub_report_booking'), bookingController.getAll);
router.get('/bookings/check', requireAny('sub_booking'), bookingController.checkAvailability);
router.post('/bookings', requireAny('sub_booking'), bookingController.create);
router.put('/bookings/:id/status', requireAny('sub_booking'), bookingController.updateStatus);

// 11. Stock Opname
router.get('/stock-opname', requireAny('sub_stock_opname'), stockOpnameController.getStockList);
router.post('/stock-opname/adjust', requireAny('sub_stock_opname'), stockOpnameController.adjustStock);

// 12. Reports & Export (izin mengikuti jenis laporan)
const exportPermissions = {
    asset: ['sub_report_history'],
    loan: ['sub_report_loan'],
    booking: ['sub_report_booking'],
    stock: ['sub_stock_opname', 'sub_report_history']
};
function guardExport(req, res, next) {
    const keys = exportPermissions[req.query.type] || exportPermissions.asset;
    return requireAny(...keys)(req, res, next);
}
router.get('/reports/history', requireAny('sub_report_history'), reportController.getAssetHistory);
router.get('/reports/export', guardExport, reportController.exportExcel);

// Pratinjau dan PDF memakai isi yang sama; izin per jenis ada di controllers/reportBuilder.js
router.get('/reports/preview', pdfController.guard, pdfController.preview);
router.get('/reports/pdf', pdfController.guard, pdfController.exportPdf);

// 13. User Management
router.get('/users', requireAny('sub_user_list'), userController.getAllUsers);
router.post('/users', requireAny('sub_user_list'), userController.createUser);
router.put('/users/:id', requireAny('sub_user_list'), userController.updateUser);
router.delete('/users/:id', requireAny('sub_user_list'), userController.deleteUser);

// 14. Access Roles & Permissions (Divisi & Level)
// Daftar divisi juga dibutuhkan form user untuk memilih divisi
router.get('/access', requireAny('sub_access_list', 'sub_user_list'), accessController.getAllAccess);
router.get('/access/:id', requireAny('sub_access_list', 'sub_user_list'), accessController.getAccessById);
router.post('/access', requireAny('sub_access_list'), accessController.createAccess);
router.put('/access/:id', requireAny('sub_access_list'), accessController.updateAccess);
router.delete('/access/:id', requireAny('sub_access_list'), accessController.deleteAccess);

// 15. Pengaturan modul (hanya admin)
router.get('/modules', requireAny('admin_modules'), moduleController.getAll);
router.put('/modules/:key', requireAny('admin_modules'), moduleController.update);

// Pengaturan aplikasi (khusus admin)
router.put('/settings', requireAny('admin_modules'), settingsController.update);
router.put('/settings/logo', requireAny('admin_modules'), imageBody, settingsController.saveLogo);
router.delete('/settings/logo', requireAny('admin_modules'), settingsController.resetLogo);

module.exports = router;
