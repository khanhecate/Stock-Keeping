const PDFDocument = require('pdfkit');
const { getPool, isDbConnected } = require('../config/database');
const { inspectImage } = require('../utils/image');
const { parseCount, todayWIB } = require('../utils/rules');
const { encodeCode128, LABEL_SHEET: SHEET } = require('../public/js/barcode');
const COMPANY = require('../public/js/company');
const { withStocks } = require('../utils/stock');
const { _mockAssets } = require('./assetController');
const { _mockLocations } = require('./locationController');

const demoImages = new Map(); // mode demo tanpa database

/** Detail satu barang berdasarkan kode barcode (popup saat barcode diklik). */
async function getByCode(req, res) {
    const { code } = req.params;
    try {
        let item;
        if (isDbConnected()) {
            const [rows] = await getPool().query(
                `SELECT a.asset_id, a.barcode_code, a.name, a.specification, a.status, a.quantity, a.unit, a.is_deleted,
                        c.name AS category_name, s.name AS supplier_name, l.name AS location_name,
                        i.asset_id IS NOT NULL AS has_image
                 FROM assets a
                 LEFT JOIN categories c ON a.category_id = c.category_id
                 LEFT JOIN suppliers s ON a.supplier_id = s.supplier_id
                 LEFT JOIN locations l ON a.location_id = l.location_id
                 LEFT JOIN asset_images i ON i.asset_id = a.asset_id
                 WHERE a.barcode_code = ?`, [code]);
            item = rows[0];
        } else {
            const a = _mockAssets.find(x => x.barcode_code === code);
            item = a && { ...a, has_image: demoImages.has(a.asset_id) ? 1 : 0 };
        }
        if (!item) return res.status(404).json({ success: false, message: 'Barang tidak ditemukan!' });
        const [data] = await withStocks(isDbConnected() ? getPool() : null, [item], _mockLocations);
        return res.json({ success: true, data });
    } catch (err) {
        console.error('Item error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memuat detail barang.' });
    }
}

async function getImage(req, res) {
    try {
        const id = Number(req.params.id);
        let img = demoImages.get(id);
        if (isDbConnected()) [[img]] = await getPool().query('SELECT mime, image FROM asset_images WHERE asset_id = ?', [id]);
        if (!img) return res.status(404).json({ success: false, message: 'Belum ada gambar.' });
        res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
        return res.send(img.image);
    } catch (err) {
        console.error('Item error:', err);
        return res.status(500).json({ success: false, message: 'Gagal memuat gambar.' });
    }
}

async function saveImage(req, res) {
    const id = Number(req.params.id);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ success: false, message: 'File harus berupa gambar PNG atau JPG.' });
    }
    let mime;
    try {
        mime = inspectImage(req.body);
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }
    try {
        if (isDbConnected()) {
            const [rows] = await getPool().query('SELECT asset_id FROM assets WHERE asset_id = ? AND is_deleted = 0', [id]);
            if (rows.length === 0) return res.status(404).json({ success: false, message: 'Barang tidak ditemukan!' });
            await getPool().query(
                'INSERT INTO asset_images (asset_id, mime, image) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE mime = VALUES(mime), image = VALUES(image)',
                [id, mime, req.body]);
        } else {
            if (!_mockAssets.some(a => a.asset_id === id && a.is_deleted === 0)) return res.status(404).json({ success: false, message: 'Barang tidak ditemukan!' });
            demoImages.set(id, { mime, image: req.body });
        }
        return res.json({ success: true, message: 'Gambar barang berhasil disimpan.' });
    } catch (err) {
        console.error('Item error:', err);
        return res.status(500).json({ success: false, message: 'Gagal menyimpan gambar.' });
    }
}

async function removeImage(req, res) {
    try {
        const id = Number(req.params.id);
        if (isDbConnected()) await getPool().query('DELETE FROM asset_images WHERE asset_id = ?', [id]);
        else demoImages.delete(id);
        return res.json({ success: true, message: 'Gambar barang dihapus.' });
    } catch (err) {
        console.error('Item error:', err);
        return res.status(500).json({ success: false, message: 'Gagal menghapus gambar.' });
    }
}

/* ==========================================================================
   Label barcode (PDF A4, 3 x 8 label per halaman)
   ========================================================================== */

const { cols: COLS, rows: ROWS, margin: MARGIN, maxLabels: MAX_LABELS } = SHEET;

function drawLabel(doc, item, x, y, w, h) {
    const pad = SHEET.pad;
    const inner = w - pad * 2;
    doc.rect(x, y, w, h).lineWidth(0.4).dash(2, { space: 2 }).stroke('#94a3b8').undash(); // garis potong
    doc.fillColor('#000000');

    // Kode di atas garis, supaya bisa diketik manual kalau barcode tidak terbaca
    doc.font('Helvetica-Bold').fontSize(SHEET.code.size);
    const codeWidth = doc.widthOfString(item.barcode_code);
    if (codeWidth > inner) doc.fontSize(SHEET.code.size * inner / codeWidth);
    doc.text(item.barcode_code, x + pad, y + SHEET.code.y, { width: inner, align: 'center', lineBreak: false });

    const { width, bars } = encodeCode128(item.barcode_code);
    const unit = inner / width;
    bars.forEach(b => doc.rect(x + pad + b.x * unit, y + SHEET.bars.y, b.w * unit, SHEET.bars.height));
    doc.fill('#000000');

    doc.font('Helvetica').fontSize(SHEET.name.size).text(item.name, x + pad, y + SHEET.name.y, { width: inner, height: 9, align: 'center', ellipsis: true, lineBreak: true });
    doc.fontSize(SHEET.company.size).fillColor('#475569').text(COMPANY.name, x + pad, y + SHEET.company.y, { width: inner, align: 'center', lineBreak: false });
}

/** GET /barcodes/pdf?asset_id=5&copies=3 (tanpa asset_id = semua barang) */
async function labelsPdf(req, res) {
    const copies = parseCount(req.query.copies ?? 1, 1);
    const assetId = req.query.asset_id ? parseCount(req.query.asset_id, 1) : undefined;
    if (copies === null || copies > 100) return res.status(400).json({ success: false, message: 'Jumlah label per barang harus 1 sampai 100!' });
    if (assetId === null) return res.status(400).json({ success: false, message: 'Barang tidak valid!' });

    try {
        let items;
        if (isDbConnected()) {
            [items] = await getPool().query(
                `SELECT asset_id, barcode_code, name FROM assets WHERE is_deleted = 0 ${assetId ? 'AND asset_id = ?' : ''} ORDER BY name, asset_id`,
                assetId ? [assetId] : []);
        } else {
            items = _mockAssets.filter(a => a.is_deleted === 0 && (!assetId || a.asset_id === assetId));
        }
        const printable = items.filter(i => encodeCode128(i.barcode_code));
        if (printable.length === 0) return res.status(404).json({ success: false, message: 'Tidak ada barang dengan kode barcode yang bisa dicetak!' });
        if (printable.length * copies > MAX_LABELS) {
            return res.status(400).json({ success: false, message: `Terlalu banyak label (${printable.length * copies}). Maksimal ${MAX_LABELS} sekali cetak.` });
        }

        const labels = printable.flatMap(i => Array(copies).fill(i));
        const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Label Barcode', Author: COMPANY.name } });
        const w = (doc.page.width - MARGIN * 2) / COLS;
        const h = (doc.page.height - MARGIN * 2) / ROWS;

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="barcode-${assetId ? `barang-${assetId}` : 'semua-barang'}-${todayWIB()}.pdf"`);
        res.setHeader('X-Skipped-Items', String(items.length - printable.length));
        doc.pipe(res);
        labels.forEach((item, i) => {
            const slot = i % (COLS * ROWS);
            if (i > 0 && slot === 0) doc.addPage();
            drawLabel(doc, item, MARGIN + (slot % COLS) * w, MARGIN + Math.floor(slot / COLS) * h, w, h);
        });
        doc.end();
    } catch (err) {
        console.error('Label error:', err);
        if (!res.headersSent) res.status(500).json({ success: false, message: 'Gagal membuat label barcode.' });
        else res.end();
    }
}

module.exports = { getByCode, getImage, saveImage, removeImage, labelsPdf };
