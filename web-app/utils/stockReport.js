// Mutasi stok satu periode per lokasi. Stok sekarang adalah angka yang pasti, jadi stok akhir dan awal dihitung mundur dari sana.
const { isDbConnected, getPool } = require('../config/database');

/**
 * Semua perubahan stok sejak tanggal tertentu. Satu baris = satu perubahan: { asset_id, place, day, change, kind }.
 * place kosong = catatan lama tanpa lokasi, dianggap terjadi di lokasi utama barang.
 * partner = lokasi di ujung lain pada pindah gudang.
 */
const MOVES = `
    SELECT asset_id, location_id AS place, NULL AS partner, inbound_date AS day, quantity AS \`change\`, 'move' AS kind FROM inbounds WHERE inbound_date >= :from
    UNION ALL
    -- Stok berkurang saat dicatat, jadi pengiriman terjadwal dihitung di tanggal pencatatannya
    SELECT asset_id, origin_location_id, IF(origin_location_id IS NULL, NULL, location_id), LEAST(outbound_date, DATE(created_at)), -quantity, 'move'
      FROM outbounds WHERE LEAST(outbound_date, DATE(created_at)) >= :from
    UNION ALL
    SELECT asset_id, location_id, origin_location_id, LEAST(outbound_date, DATE(created_at)), quantity, 'move'
      FROM outbounds WHERE origin_location_id IS NOT NULL AND location_id IS NOT NULL AND LEAST(outbound_date, DATE(created_at)) >= :from
    UNION ALL
    SELECT asset_id, location_id, NULL, loan_date, -quantity, 'move' FROM loans WHERE loan_date >= :from
    UNION ALL
    SELECT asset_id, location_id, NULL, IFNULL(actual_return_date, loan_date), quantity, 'move' FROM loans
      WHERE status = 'Kembali' AND IFNULL(actual_return_date, loan_date) >= :from
    UNION ALL
    SELECT asset_id, location_id, NULL, DATE(created_at), physical_qty - system_qty - late_change, 'opname' FROM stock_opnames WHERE created_at >= :from`;

/** Baca semuanya dari satu keadaan database, supaya transaksi yang sedang disimpan tidak terhitung separuh. */
async function readAll(from) {
    if (!isDbConnected()) throw new Error('Database tidak terhubung');
    const conn = await getPool().getConnection();
    try {
        await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        const [assets] = await conn.query(
            `SELECT a.asset_id, a.barcode_code, a.name, a.unit, a.location_id, DATE(a.created_at) AS created_on, c.name AS category_name
             FROM assets a LEFT JOIN categories c ON a.category_id = c.category_id
             WHERE a.is_deleted = 0 ORDER BY c.name, a.name, a.asset_id`);
        const [locations] = await conn.query('SELECT location_id, name, is_office, is_deleted FROM locations ORDER BY is_office DESC, name');
        const [stocks] = await conn.query('SELECT asset_id, location_id, quantity FROM asset_stocks');
        const [moves] = await conn.query({ sql: MOVES, namedPlaceholders: true }, { from });
        return { assets, locations, stocks, moves };
    } finally {
        await conn.query('ROLLBACK').catch(() => {});
        conn.release();
    }
}

/**
 * @param places id lokasi yang dipilih; [] = semua
 * @returns { places: [lokasi terpilih], items: [{ ...barang, opening, in, out, adjust, closing, stocks: [{ name, quantity }] }] }
 */
async function stockPeriod(from, to, places = []) {
    const { assets, locations, stocks, moves } = await readAll(from);
    const byId = new Map(locations.map(l => [l.location_id, l]));
    const office = locations.find(l => l.is_office).location_id;
    const chosen = new Set(places);
    const included = id => chosen.size === 0 || chosen.has(id);

    const items = new Map(assets.map(a => {
        const own = byId.get(a.location_id);
        return [a.asset_id, { ...a, home: own && !own.is_deleted ? own.location_id : office, closingAt: new Map(), in: 0, out: 0, adjust: 0, moved: false }];
    }));
    const addAt = (item, place, change) => item.closingAt.set(place, (item.closingAt.get(place) || 0) + change);

    stocks.forEach(s => {
        const item = items.get(s.asset_id);
        if (item && included(s.location_id)) addAt(item, s.location_id, s.quantity);
    });
    moves.forEach(m => {
        const item = items.get(m.asset_id);
        const place = m.place ?? item?.home;
        if (!item || !included(place)) return;
        if (m.day > to) return addAt(item, place, -m.change); // terjadi setelah periode: dibatalkan dari stok sekarang
        item.moved = true;
        if (m.kind === 'opname') item.adjust += m.change;
        else if (m.partner !== null && included(m.partner)) return; // pindah di antara lokasi terpilih tidak mengubah jumlahnya
        else if (m.change > 0) item.in += m.change;
        else item.out -= m.change;
    });

    const result = [...items.values()].map(item => {
        const closing = [...item.closingAt.values()].reduce((sum, n) => sum + n, 0);
        const { closingAt, ...rest } = item;
        return {
            ...rest, closing, opening: closing - item.in + item.out - item.adjust,
            stocks: [...closingAt].filter(([, n]) => n !== 0).sort((x, y) => y[1] - x[1]).map(([id, quantity]) => ({ name: byId.get(id)?.name || '-', quantity }))
        };
    }).filter(i => (i.created_on <= to || i.moved)                       // belum terdaftar pada akhir periode
        && (included(i.home) || i.opening || i.closing || i.moved));      // tidak pernah ada di lokasi terpilih
    return { places: locations.filter(l => chosen.has(l.location_id)), items: result };
}

module.exports = { stockPeriod };
