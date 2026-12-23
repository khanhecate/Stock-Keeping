const { getPool, isDbConnected } = require('../config/database');
const COMPANY = require('../public/js/company');

let mockLocations = [
    { location_id: 1, name: 'Gudang Utama Lantai 1', description: 'Pusat penyimpanan barang dan aset', is_deleted: 0 },
    { location_id: 2, name: 'Ruang Server / IT', description: 'Tempat perangkat jaringan dan IT', is_deleted: 0 },
    { location_id: 3, name: 'Ruang Staff Lantai 2', description: 'Area kerja operasional', is_deleted: 0 },
    { location_id: 4, name: 'Ruang Rapat Utama', description: 'Meeting room lantai 2', is_deleted: 0 },
    { location_id: 5, name: 'Kantor (HO)', description: 'Kantor pusat', is_office: 1, is_deleted: 0 }
];

/** Alamat kantor mengikuti Pengaturan Aplikasi. */
const withAddress = rows => rows.map(l => (l.is_office ? { ...l, address: COMPANY.address } : l));

async function getAll(req, res) {
    try {
        if (isDbConnected()) {
            const pool = getPool();
            const [rows] = await pool.query(
                `SELECT l.*, (SELECT COUNT(*) FROM asset_stocks s JOIN assets a ON a.asset_id = s.asset_id
                              WHERE s.location_id = l.location_id AND s.quantity > 0 AND a.is_deleted = 0) AS item_count
                 FROM locations l WHERE l.is_deleted = 0 ORDER BY l.is_office DESC, l.location_id DESC`);
            return res.json({ success: true, data: withAddress(rows) });
        } else {
            return res.json({ success: true, data: withAddress(mockLocations.filter(l => l.is_deleted === 0)) });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function create(req, res) {
    const { name, description } = req.body;
    const address = String(req.body.address || '').trim() || null;
    if (!name) return res.status(400).json({ success: false, message: 'Nama lokasi wajib diisi!' });
    if ((address || '').length > 255) return res.status(400).json({ success: false, message: 'Alamat maksimal 255 karakter!' });

    try {
        if (isDbConnected()) {
            const pool = getPool();
            const [result] = await pool.query('INSERT INTO locations (name, description, address, is_deleted) VALUES (?, ?, ?, 0)', [name, description || '', address]);
            return res.json({ success: true, message: 'Lokasi berhasil ditambahkan!', id: result.insertId });
        } else {
            const item = { location_id: Date.now(), name, description: description || '', address, is_deleted: 0 };
            mockLocations.unshift(item);
            return res.json({ success: true, message: 'Lokasi berhasil ditambahkan (Demo)!', id: item.location_id });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function update(req, res) {
    const { id } = req.params;
    const { name, description } = req.body;
    const address = String(req.body.address || '').trim() || null;
    if (!name) return res.status(400).json({ success: false, message: 'Nama lokasi wajib diisi!' });
    if ((address || '').length > 255) return res.status(400).json({ success: false, message: 'Alamat maksimal 255 karakter!' });

    try {
        if (isDbConnected()) {
            const pool = getPool();
            await pool.query('UPDATE locations SET name = ?, description = ?, address = IF(is_office = 1, NULL, ?) WHERE location_id = ?', [name, description || '', address, id]);
            return res.json({ success: true, message: 'Lokasi berhasil diperbarui!' });
        } else {
            const item = mockLocations.find(l => l.location_id == id);
            if (item) {
                item.name = name;
                item.description = description || '';
                item.address = address;
            }
            return res.json({ success: true, message: 'Lokasi berhasil diperbarui (Demo)!' });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

async function remove(req, res) {
    const { id } = req.params;
    try {
        if (isDbConnected()) {
            // Satu perintah, supaya barang yang masuk di saat yang sama tidak ikut hilang bersama lokasinya
            const [result] = await getPool().query(
                `UPDATE locations SET is_deleted = 1 WHERE location_id = ? AND is_office = 0 AND location_id NOT IN (
                    SELECT s.location_id FROM asset_stocks s JOIN assets a ON a.asset_id = s.asset_id WHERE s.quantity > 0 AND a.is_deleted = 0)`, [id]);
            if (!result.affectedRows) {
                return res.status(400).json({ success: false, message: 'Lokasi ini tidak bisa dihapus karena masih menyimpan stok atau merupakan kantor. Pindahkan dulu barangnya lewat Barang Keluar ke gudang sendiri.' });
            }
            return res.json({ success: true, message: 'Lokasi berhasil dihapus!' });
        } else {
            const item = mockLocations.find(l => l.location_id == id);
            if (item?.is_office) return res.status(400).json({ success: false, message: 'Kantor tidak bisa dihapus!' });
            if (item) item.is_deleted = 1;
            return res.json({ success: true, message: 'Lokasi berhasil dihapus (Demo)!' });
        }
    } catch (err) {
        return res.status(500).json({ success: false, message: err.message });
    }
}

module.exports = { getAll, create, update, remove, _mockLocations: mockLocations };
