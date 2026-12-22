/**
 * Lengkapi 26 produk Nusatama beserta gambarnya dari https://nusatamabaja.com.
 * Pakai: npm run import-products
 * Aman diulang: barang yang sudah ada (nama sama) dan gambar yang sudah ada tidak diubah.
 * Stok barang baru = 0, isi lewat menu Barang Masuk. Satuan adalah perkiraan, situs tidak mencantumkannya.
 */
const { initDatabase, getPool, isDbConnected } = require('../config/database');
const { inspectImage } = require('../utils/image');
const { todayWIB } = require('../utils/rules');

const BASE = 'https://nusatamabaja.com/wp-content/uploads/';
const PRODUCTS = {
    'Rangka Baja Ringan': [
        ['Kanal C Baja Ringan Kencana', 'batang', '2024/09/baja-ringan-kencana.jpg'],
        ['Kanal C Baja Ringan Taso', 'batang', '2024/09/baja-ringan-taso.jpg'],
        ['Hollow Plafon 4 x 4 dan 2 x 4', 'batang', '2026/04/hollow-plafon.jpg'],
        ['Kanal C Baja Ringan RIL TRUSS', 'batang', '2025/06/harga-baja-ringan-ril-truss-Rajawali-Inti-Logam.jpg'],
        ['Kanal C Baja Ringan Prima Inti Truss PIT', 'batang', '2024/09/baja-ringan-prima-inti-truss.jpg'],
        ['Kanal C Baja Ringan Aplus', 'batang', '2024/09/baja-ringan-aplus.jpg']
    ],
    'Atap': [
        ['Atap Spandek Lapis Pasir', 'lembar', '2024/08/Spandek-Pasir-1.jpg'],
        ['Genteng Metal Pasir', 'lembar', '2025/05/Genteng-Metal-Pasir.jpg'],
        ['Bondek Kencana', 'lembar', '2025/06/bondek-kencana.jpg'],
        ['Alderon Double Layer R830', 'lembar', '2025/09/atap-alderon-double-layer-Nusatama-Baja.jpg'],
        ['Atap Alderon Translucent', 'lembar', '2026/04/ALDERON-TC-TRANSLUCENT-SEMI-TRANSPARAN.jpg'],
        ['Atap Alderon TP Bahan Polycarbonate', 'lembar', '2026/04/ALDERON-TP-POLYCARBONATE.jpg'],
        ['Atap Alderon Single Layer RS 1000', 'lembar', '2026/04/ALDERON-RS-1000.jpg'],
        ['Atap Alderon Single Layer RS Trimdeck', 'lembar', '2026/04/ALDERON-RS-TRIMDECK.jpg'],
        ['Atap Alderon Single Layer RS Roma', 'lembar', '2026/04/ALDERON-RS-ROMA.jpg'],
        ['Atap Alderon Single Layer RS Greca', 'lembar', '2026/04/ALDERON-RS-GRECA.jpg'],
        ['Bondek Floordeck', 'lembar', '2025/06/BONDEK-FLOORDECK.jpg'],
        ['Atap Spandek Polos', 'lembar', '2024/09/Spandek-Polos.jpg'],
        ['Atap Spandek Warna', 'lembar', '2024/08/Spandek-Warna.jpg'],
        ['Atap Spandek Peredam', 'lembar', '2024/09/Spandek-Lapis-Peredam-Aluminium-Foil.jpg'],
        ['Atap Spandek Kliplok', 'lembar', '2024/09/Spandek-Kliplok.jpg'],
        ['Atap Spandek Lengkung', 'lembar', '2024/09/Spandek-Lengkung.jpg'],
        ['Atap Spandek Transparan Fiberglass', 'lembar', '2024/09/Spandek-Fiber-Transparan.jpg']
    ],
    'Aksesoris Atap': [
        ['Baut Baja Ringan Isi 1000 Pcs', 'box', '2025/06/baut-baja-ringan-isi-1000.png'],
        ['Peredam Spandek Aluminium Bubble Foil', 'roll', '2026/04/aluminium-foil-bubble.jpg'],
        ['Seng Galvalum Flat Sheet Roll', 'roll', '2025/06/flat-sheet-gulungan-roll.jpg']
    ]
};

async function fetchImage(path) {
    const res = await fetch(BASE + path, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const image = Buffer.from(await res.arrayBuffer());
    return { image, mime: inspectImage(image) };
}

/** Nomor urut barcode berikutnya untuk tahun ini, mis. AST-2026-013. */
async function nextCode(pool) {
    const prefix = `AST-${todayWIB().slice(0, 4)}-`;
    const [rows] = await pool.query('SELECT barcode_code FROM assets WHERE barcode_code LIKE ?', [`${prefix}%`]);
    const last = Math.max(0, ...rows.map(r => Number(r.barcode_code.slice(prefix.length))).filter(Number.isInteger));
    return prefix + String(last + 1).padStart(3, '0');
}

(async () => {
    await initDatabase();
    if (!isDbConnected()) throw new Error('Database tidak terhubung.');
    const pool = getPool();
    const [[location]] = await pool.query("SELECT location_id FROM locations WHERE name = 'Gudang Material' AND is_deleted = 0 LIMIT 1");
    let added = 0, pictures = 0;

    for (const [category, products] of Object.entries(PRODUCTS)) {
        const [[cat]] = await pool.query('SELECT category_id FROM categories WHERE name = ? AND is_deleted = 0 LIMIT 1', [category]);
        if (!cat) throw new Error(`Kategori "${category}" belum ada. Jalankan migrations/006 dan 007 dulu.`);

        for (const [name, unit, path] of products) {
            // Termasuk barang yang sudah dihapus, supaya penghapusan oleh user tidak dibatalkan
            let [[asset]] = await pool.query('SELECT asset_id, is_deleted FROM assets WHERE name = ? ORDER BY is_deleted LIMIT 1', [name]);
            if (asset && asset.is_deleted) continue;
            if (!asset) {
                const code = await nextCode(pool);
                const [r] = await pool.query(
                    "INSERT INTO assets (barcode_code, name, category_id, location_id, specification, status, quantity, unit) VALUES (?, ?, ?, ?, '', 'Habis', 0, ?)",
                    [code, name, cat.category_id, location ? location.location_id : null, unit]);
                asset = { asset_id: r.insertId };
                added++;
                console.log(`+ ${code} ${name}`);
            }
            const [has] = await pool.query('SELECT 1 FROM asset_images WHERE asset_id = ?', [asset.asset_id]);
            if (has.length) continue;
            try {
                const { image, mime } = await fetchImage(path);
                await pool.query('INSERT INTO asset_images (asset_id, mime, image) VALUES (?, ?, ?)', [asset.asset_id, mime, image]);
                pictures++;
            } catch (err) {
                console.log(`! gambar ${name} gagal: ${err.message}`);
            }
        }
    }
    console.log(`Selesai: ${added} barang dan ${pictures} gambar ditambahkan.`);
    await pool.end();
})().catch(err => { console.error(err.message); process.exit(1); });
