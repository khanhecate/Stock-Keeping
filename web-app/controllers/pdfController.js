const PDFDocument = require('pdfkit');
const { todayWIB } = require('../utils/rules');
const COMPANY = require('../public/js/company');
const signatureController = require('./signatureController');
const { getLogo } = require('./settingsController');
const { TYPES, build, ReportError } = require('./reportBuilder');

const MARGIN = 40;
const PADDING = 5;
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#cbd5e1';

function drawRow(doc, cells, widths, y, { header = false, shaded = false, aligns = [] } = {}) {
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const height = Math.max(...cells.map((text, i) =>
        doc.heightOfString(text, { width: widths[i] - PADDING * 2 }))) + PADDING * 2;

    let x = MARGIN;
    const total = widths.reduce((a, b) => a + b, 0);
    if (header || shaded) doc.rect(x, y, total, height).fill(header ? '#e2e8f0' : '#f8fafc');

    cells.forEach((text, i) => {
        doc.rect(x, y, widths[i], height).lineWidth(0.5).stroke(LINE);
        doc.fillColor(INK).text(text, x + PADDING, y + PADDING, {
            width: widths[i] - PADDING * 2,
            align: header ? 'center' : (aligns[i] || 'left')
        });
        x += widths[i];
    });
    return height;
}

function rowHeight(doc, cells, widths) {
    doc.font('Helvetica').fontSize(9);
    return Math.max(...cells.map((t, i) => doc.heightOfString(t, { width: widths[i] - PADDING * 2 }))) + PADDING * 2;
}

function render(doc, report, signature) {
    const width = doc.page.width - MARGIN * 2;
    const bottom = () => doc.page.height - MARGIN - 20; // sisakan ruang nomor halaman
    let y;
    const ensureSpace = needed => {
        if (y + needed <= bottom()) return;
        doc.addPage();
        y = MARGIN;
    };

    // Kop laporan
    // Ikon di kiri; teks tetap di tengah halaman dengan ruang yang sama di kedua sisi
    const logoSize = 52;
    const side = COMPANY.letterheadLogo ? logoSize : 0;
    const head = { width: width - side * 2, align: 'center' };
    if (COMPANY.letterheadLogo) doc.image(getLogo().image, MARGIN, MARGIN - 4, { fit: [logoSize, logoSize] });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(16).text(COMPANY.name.toUpperCase(), MARGIN + side, MARGIN, head);
    doc.fillColor(MUTED).font('Helvetica').fontSize(9);
    [COMPANY.tagline, COMPANY.address, COMPANY.contactLine].filter(Boolean).forEach(line => doc.text(line, head));
    y = Math.max(doc.y, MARGIN + (side ? logoSize - 4 : 0)) + 8;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(1.5).stroke(INK);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(report.title, MARGIN, y + 10, { width, align: 'center' });
    y = doc.y + 10;

    doc.fillColor(INK).font('Helvetica').fontSize(9.5);
    const half = width / 2 - 6;
    const metaHeight = ([left, right]) => Math.max(doc.heightOfString(left || ' ', { width: right ? half : width }), doc.heightOfString(right || ' ', { width: half }));
    const drawMeta = pair => {
        const [left, right] = pair;
        const leftWidth = right ? half : width;
        const height = metaHeight(pair);
        doc.text(left || '', MARGIN, y, { width: leftWidth });
        doc.text(right || '', MARGIN + width / 2 + 6, y, { width: half, align: 'right' });
        y += height + 4;
    };
    report.meta.forEach(drawMeta);
    y += 6;

    // Kotak Dari / Kepada (surat jalan)
    if (report.parties.length) {
        const gap = 12;
        const box = (width - gap * (report.parties.length - 1)) / report.parties.length;
        const inner = box - 20;
        const lines = p => [
            [p.label, 'Helvetica', 8.5, MUTED],
            [p.name, 'Helvetica-Bold', 10.5, INK],
            [p.address || 'Alamat: ____________________________', 'Helvetica', 9.5, INK],
            ...(p.phone ? [[`Telp. ${p.phone}`, 'Helvetica', 9.5, INK]] : [])
        ];
        const measure = p => lines(p).reduce((sum, [t, f, sz]) => sum + doc.font(f).fontSize(sz).heightOfString(t, { width: inner }) + 3, 0);
        const height = Math.max(...report.parties.map(measure)) + 14;
        report.parties.forEach((p, i) => {
            const x = MARGIN + i * (box + gap);
            doc.rect(x, y, box, height).lineWidth(0.8).stroke(LINE);
            let ty = y + 8;
            lines(p).forEach(([t, f, sz, color]) => {
                doc.font(f).fontSize(sz).fillColor(color).text(t, x + 10, ty, { width: inner });
                ty += doc.heightOfString(t, { width: inner }) + 3;
            });
        });
        y += height + 12;
    }

    // Tabel
    const totalUnits = report.columns.reduce((a, c) => a + c.width, 0);
    const widths = report.columns.map(c => c.width / totalUnits * width);
    const aligns = report.columns.map(c => c.align);
    const headers = report.columns.map(c => c.label);
    const drawTable = rows => {
        y += drawRow(doc, headers, widths, y, { header: true });
        if (rows.length === 0) y += drawRow(doc, [report.empty], [width], y, { aligns: ['center'] });
        rows.forEach((cells, index) => {
            if (y + rowHeight(doc, cells, widths) > bottom()) {
                doc.addPage();
                y = MARGIN;
                y += drawRow(doc, headers, widths, y, { header: true });
            }
            y += drawRow(doc, cells, widths, y, { shaded: index % 2 === 1, aligns });
        });
        y += 8;
    };
    const paragraph = (text, font, size, color) => {
        doc.font(font).fontSize(size);
        const height = doc.heightOfString(text, { width });
        ensureSpace(height);
        doc.fillColor(color).font(font).fontSize(size).text(text, MARGIN, y, { width });
        y += height + 3;
    };

    if (report.sections.length === 0) drawTable(report.rows);
    report.sections.forEach((section, i) => {
        if (i > 0) y += 12;
        // Judul bagian tidak boleh tertinggal di bawah halaman tanpa tabelnya
        doc.font('Helvetica-Bold').fontSize(9.5);
        const heading = section.meta.reduce((sum, pair) => sum + metaHeight(pair) + 4, 0);
        ensureSpace(heading + 2 + rowHeight(doc, headers, widths) + (section.rows.length ? rowHeight(doc, section.rows[0], widths) : 0));
        section.meta.forEach((pair, line) => {
            doc.fillColor(INK).font(line === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5);
            drawMeta(pair);
        });
        y += 2;
        drawTable(section.rows);
        paragraph(section.summary, 'Helvetica-Bold', 9.5, INK);
    });
    if (report.sections.length) y += 6;

    // Ringkasan dan catatan
    report.summary.forEach(t => paragraph(t, 'Helvetica-Bold', 9.5, INK));
    report.notes.forEach(t => paragraph(t, 'Helvetica', 8.5, MUTED));

    // Tanda tangan: tidak boleh terpotong antar halaman
    ensureSpace(122);
    y += 18;
    const block = Math.min(200, width / report.signs.length - 8);
    const gap = report.signs.length > 1 ? (width - block * report.signs.length) / (report.signs.length - 1) : 0;
    report.signs.forEach((s, i) => {
        const x = MARGIN + i * (block + gap);
        doc.fillColor(INK).font('Helvetica').fontSize(10).text(s.lead, x, y, { width: block, align: 'center' });
        doc.font('Helvetica-Bold').text(s.role, x, y + 14, { width: block, align: 'center' });
        doc.font('Helvetica').text(s.name, x, y + 84, { width: block, align: 'center' });
        if (!s.signed || !signature) return;
        try {
            doc.image(signature.image, x + 20, y + 31, { fit: [block - 40, 50], align: 'center', valign: 'bottom' });
        } catch (err) {
            console.warn('Tanda tangan tidak bisa disisipkan:', err.message);
        }
    });

    // Nomor halaman
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        const keep = doc.page.margins.bottom;
        doc.page.margins.bottom = 0; // agar teks di kaki halaman tidak memicu halaman baru
        doc.fillColor(MUTED).font('Helvetica').fontSize(8)
            .text(`Halaman ${i + 1} dari ${range.count}`, MARGIN, doc.page.height - 30, { width, align: 'right' });
        doc.page.margins.bottom = keep;
    }
}

function fail(res, err) {
    if (err instanceof ReportError) return res.status(err.status).json({ success: false, message: err.message });
    console.error('Report error:', err);
    if (res.headersSent) return res.end();
    return res.status(500).json({ success: false, message: 'Gagal menyiapkan cetakan.' });
}

/** Izin mengikuti jenis cetakan. */
function guard(req, res, next) {
    const type = Object.hasOwn(TYPES, req.query.type || '') ? TYPES[req.query.type] : null;
    if (!type) return res.status(400).json({ success: false, message: 'Jenis laporan tidak dikenal.' });
    if (type.permissions.some(k => req.user.permissions.includes(k))) return next();
    return res.status(403).json({ success: false, code: 'FORBIDDEN', message: 'Anda tidak memiliki hak akses untuk cetakan ini.' });
}

async function preview(req, res) {
    try {
        return res.json({ success: true, data: await build(req.query.type, req.query, req.user) });
    } catch (err) {
        return fail(res, err);
    }
}

async function exportPdf(req, res) {
    try {
        const report = await build(req.query.type, req.query, req.user);
        const signature = report.signs.some(s => s.signed) ? await signatureController.findByUser(req.user.userId) : null;
        const doc = new PDFDocument({
            size: 'A4', layout: report.landscape ? 'landscape' : 'portrait', margin: MARGIN, bufferPages: true,
            info: { Title: report.title, Author: COMPANY.name }
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${report.file}-${todayWIB()}.pdf"`);
        doc.pipe(res);
        render(doc, report, signature);
        doc.end();
    } catch (err) {
        fail(res, err);
    }
}

module.exports = { guard, preview, exportPdf };
