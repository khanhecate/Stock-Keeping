const PDFDocument = require('pdfkit');
const { getPool, isDbConnected } = require('../config/database');
const { inspectImage } = require('../utils/image');
const { parseCount, todayWIB } = require('../utils/rules');
const { encodeCode128, LABEL_SHEET: SHEET, LABEL_SIZE, labelLayout } = require('../public/js/barcode');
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
   Label barcode (PDF A4; jumlah label per halaman mengikuti ukurannya)
   ========================================================================== */

/** Gambar satu label pada ukuran awal; pembesarannya diatur pemanggil lewat doc.scale(). */
function drawLabel(doc, item) {
    const { width: w, height: h, pad } = SHEET.label;
    const inner = w - pad * 2;
    doc.rect(0, 0, w, h).lineWidth(0.4).dash(2, { space: 2 }).stroke('#94a3b8').undash(); // garis potong
    doc.fillColor('#000000');

    // Kode di atas garis, supaya bisa diketik manual kalau barcode tidak terbaca
    doc.font('Helvetica-Bold').fontSize(SHEET.code.size);
    const codeWidth = doc.widthOfString(item.barcode_code);
    if (codeWidth > inner) doc.fontSize(SHEET.code.size * inner / codeWidth);
    doc.text(item.barcode_code, pad, SHEET.code.y, { width: inner, align: 'center', lineBreak: false });

    const { width, bars } = encodeCode128(item.barcode_code);
    const unit = inner / width;
    bars.forEach(b => doc.rect(pad + b.x * unit, SHEET.bars.y, b.w * unit, SHEET.bars.height));
    doc.fill('#000000');

    doc.font('Helvetica').fontSize(SHEET.name.size).text(item.name, pad, SHEET.name.y, { width: inner, height: 9, align: 'center', ellipsis: true, lineBreak: true });
    doc.fontSize(SHEET.company.size).fillColor('#475569').text(COMPANY.name, pad, SHEET.company.y, { width: inner, align: 'center', lineBreak: false });
}

/** GET /barcodes/pdf?asset_id=5&copies=3&size=50 (tanpa asset_id = semua barang; size = tinggi barcode dalam px) */
async function labelsPdf(req, res) {
    const copies = parseCount(req.query.copies ?? 1, 1);
    const assetId = req.query.asset_id ? parseCount(req.query.asset_id, 1) : undefined;
    if (copies === null || copies > 100) return res.status(400).json({ success: false, message: 'Jumlah label per barang harus 1 sampai 100!' });
    const size = parseCount(req.query.size ?? LABEL_SIZE.initial, LABEL_SIZE.min);
    if (size === null || size > LABEL_SIZE.max) return res.status(400).json({ success: false, message: `Tinggi barcode harus ${LABEL_SIZE.min} sampai ${LABEL_SIZE.max} px!` });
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
        if (printable.length * copies > SHEET.maxLabels) {
            return res.status(400).json({ success: false, message: `Terlalu banyak label (${printable.length * copies}). Maksimal ${SHEET.maxLabels} sekali cetak.` });
        }
        const layout = labelLayout(size);
        const pages = Math.ceil(printable.length * copies / layout.perPage);
        if (pages > SHEET.maxPages) {
            return res.status(400).json({ success: false, message: `Hasilnya ${pages} halaman, maksimal ${SHEET.maxPages}. Kecilkan barcode atau kurangi jumlah label.` });
        }

        const labels = printable.flatMap(i => Array(copies).fill(i));
        const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Label Barcode', Author: COMPANY.name } });

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="barcode-${assetId ? `barang-${assetId}` : 'semua-barang'}-${todayWIB()}.pdf"`);
        res.setHeader('X-Skipped-Items', String(items.length - printable.length));
        doc.pipe(res);
        labels.forEach((item, i) => {
            const slot = i % layout.perPage;
            if (i > 0 && slot === 0) doc.addPage();
            const { x, y } = layout.position(slot);
            doc.save().translate(x, y).scale(layout.scale);
            drawLabel(doc, item);
            doc.restore();
        });
        doc.end();
    } catch (err) {
        console.error('Label error:', err);
        if (!res.headersSent) res.status(500).json({ success: false, message: 'Gagal membuat label barcode.' });
        else res.end();
    }
}

module.exports = { getByCode, getImage, saveImage, removeImage, labelsPdf };
