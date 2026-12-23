// Stok per lokasi. Semua perubahan stok wajib lewat sini supaya rincian per lokasi dan totalnya (assets.quantity) selalu cocok.
const { isDbConnected } = require('../config/database');
const { InputError } = require('./items');
const { syncStatus } = require('./rules');

/** Stok barang yang sedang dikunci dalam satu transaksi database (atau data contoh di mode demo). */
class Stock {
    constructor(assets, locations, rows) {
        this.assets = new Map(assets.map(a => [a.asset_id, a]));
        this.locations = new Map(locations.map(l => [l.location_id, l]));
        this.office = locations.find(l => l.is_office);
        this.qty = new Map(assets.map(a => [a.asset_id, new Map()]));
        rows.forEach(r => this.qty.get(r.asset_id).set(r.location_id, r.quantity));
        this.touched = new Map();
    }

    at(assetId, locationId) { return this.qty.get(assetId).get(locationId) || 0; }

    total(assetId) { return [...this.qty.get(assetId).values()].reduce((sum, n) => sum + n, 0); }

    /** Lokasi yang masih dipakai; yang kosong atau sudah dihapus diganti kantor. */
    active(locationId) {
        const l = this.locations.get(locationId);
        return l && !l.is_deleted ? locationId : this.office.location_id;
    }

    /** Lokasi utama barang, untuk catatan lama yang belum menyimpan lokasi. */
    home(assetId) { return this.active(this.assets.get(assetId).location_id); }

    name(locationId) { return this.locations.get(locationId)?.name || 'Lokasi terhapus'; }

    add(assetId, locationId, change) {
        this.qty.get(assetId).set(locationId, this.at(assetId, locationId) + change);
        if (!this.touched.has(assetId)) this.touched.set(assetId, new Set());
        this.touched.get(assetId).add(locationId);
    }

    /** "Genteng tersisa 2 lembar di Kantor (HO), ada 50 di Gudang Material" */
    describe(assetId, locationId) {
        const a = this.assets.get(assetId);
        const others = [...this.qty.get(assetId)].filter(([id, n]) => id !== locationId && n > 0).map(([id, n]) => `${n} di ${this.name(id)}`);
        return `${a.name} tersisa ${this.at(assetId, locationId)} ${a.unit || 'pcs'} di ${this.name(locationId)}` + (others.length ? `, ada ${others.join(' dan ')}` : '');
    }

    async save(conn, options) {
        for (const [assetId, places] of this.touched) {
            for (const locationId of places) {
                const quantity = this.at(assetId, locationId);
                if (quantity < 0) throw new Error(`Stok minus: barang ${assetId}, lokasi ${locationId}`);
                if (conn) {
                    await conn.query(
                        'INSERT INTO asset_stocks (asset_id, location_id, quantity) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)',
                        [assetId, locationId, quantity]);
                }
            }
            const asset = this.assets.get(assetId);
            const total = this.total(assetId);
            const status = syncStatus(asset.status, total, options);
            if (conn) await conn.query('UPDATE assets SET quantity = ?, status = ? WHERE asset_id = ?', [total, status, assetId]);
            else Object.assign(asset, { quantity: total, status, stocks: Object.fromEntries(this.qty.get(assetId)) });
        }
        this.touched.clear();
    }
}

/**
 * Kunci barang (urutan tetap, supaya dua transaksi tidak saling menunggu) dan baca stoknya.
 * Dibaca dengan kunci, jadi perubahan yang baru saja disimpan transaksi lain ikut terlihat.
 */
async function lockStock(conn, assetIds, { withDeleted = false } = {}) {
    const ids = [...new Set(assetIds)].sort((a, b) => a - b);
    const [assets] = await conn.query(
        `SELECT asset_id, name, unit, quantity, status, location_id, is_deleted FROM assets WHERE asset_id IN (?) ${withDeleted ? '' : 'AND is_deleted = 0'} ORDER BY asset_id FOR UPDATE`, [ids]);
    const [locations] = await conn.query('SELECT location_id, name, is_office, is_deleted FROM locations LOCK IN SHARE MODE');
    const found = assets.map(a => a.asset_id);
    const [rows] = found.length
        ? await conn.query('SELECT asset_id, location_id, quantity FROM asset_stocks WHERE asset_id IN (?) ORDER BY asset_id, location_id FOR UPDATE', [found]) : [[]];
    return new Stock(assets, locations, rows);
}

/** Mode demo: stok disimpan di memori pada tiap barang contoh. */
const mockStocks = a => a.stocks || { [a.location_id || 5]: a.quantity };
function mockStock(mockAssets, mockLocations) {
    const assets = mockAssets.filter(a => a.is_deleted === 0);
    return new Stock(assets, mockLocations, assets.flatMap(a =>
        Object.entries(mockStocks(a)).map(([id, quantity]) => ({ asset_id: a.asset_id, location_id: Number(id), quantity }))));
}

/** Tambahkan stocks: [{ location_id, name, quantity }] (terbanyak dulu) ke tiap barang. */
async function withStocks(db, assets, mockLocations = []) {
    if (!isDbConnected()) {
        return assets.map(a => ({
            ...a, location_name: mockLocations.find(l => l.location_id === a.location_id)?.name,
            stocks: Object.entries(mockStocks(a)).filter(([, quantity]) => quantity > 0)
                .map(([id, quantity]) => ({ location_id: Number(id), name: mockLocations.find(l => l.location_id === Number(id))?.name || '-', quantity }))
        }));
    }
    if (assets.length === 0) return assets;
    const [rows] = await db.query(
        `SELECT s.asset_id, s.location_id, l.name, s.quantity FROM asset_stocks s JOIN locations l ON l.location_id = s.location_id
         WHERE s.quantity > 0 AND s.asset_id IN (?) ORDER BY s.quantity DESC, l.name`, [assets.map(a => a.asset_id)]);
    const byAsset = new Map(assets.map(a => [a.asset_id, []]));
    rows.forEach(({ asset_id: id, ...stock }) => byAsset.get(id).push(stock));
    return assets.map(a => ({ ...a, stocks: byAsset.get(a.asset_id) }));
}

/** Teks lokasi untuk laporan: satu lokasi cukup namanya, lebih dari satu disertai jumlahnya. */
function stockText(asset) {
    if (asset.stocks.length === 0) return asset.location_name || '-';
    if (asset.stocks.length === 1) return asset.stocks[0].name;
    return asset.stocks.map(s => `${s.name}: ${s.quantity}`).join(', ');
}

/** Lokasi dari isian pengguna; pesan kesalahan bila tidak ada atau sudah dihapus. */
function requireLocation(stock, id, message) {
    const l = stock.locations.get(Number(id));
    if (!l || l.is_deleted) throw new InputError(message);
    return l.location_id;
}

module.exports = { lockStock, mockStock, withStocks, stockText, requireLocation };
