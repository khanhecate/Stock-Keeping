const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'inventory_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    dateStrings: true
};

let pool = null;
let isConnected = false;

function getPool() {
    if (!pool) {
        pool = mysql.createPool(dbConfig);
    }
    return pool;
}

/**
 * Database lama (dibuat sebelum modul Barang Masuk ada) belum punya tabel inbounds.
 * Dibuat otomatis agar aplikasi tetap jalan; izin sub_inbound diberikan lewat migrations/003_add_inbounds.sql.
 */
async function ensureInboundsTable(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS inbounds (
                inbound_id INT AUTO_INCREMENT PRIMARY KEY,
                asset_id INT NOT NULL,
                supplier_id INT DEFAULT NULL,
                quantity INT NOT NULL,
                inbound_date DATE NOT NULL,
                doc_number VARCHAR(100) DEFAULT NULL,
                notes TEXT,
                received_by VARCHAR(100) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
                FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id) ON DELETE SET NULL
            ) ENGINE=InnoDB`);
    } catch (e) {
        console.warn('[Database Warning] Gagal memastikan tabel inbounds:', e.message);
    }
}

/** Tabel tanda tangan dibuat otomatis untuk database lama (sama dengan migrations/004). */
async function ensureSignatureTable(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS user_signatures (
                user_id INT PRIMARY KEY,
                mime VARCHAR(20) NOT NULL,
                image MEDIUMBLOB NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            ) ENGINE=InnoDB`);
    } catch (e) {
        console.warn('[Database Warning] Gagal memastikan tabel user_signatures:', e.message);
    }
}

/** Tabel riwayat stock opname dibuat otomatis untuk database lama (sama dengan migrations/005). */
async function ensureOpnameTable(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS stock_opnames (
                opname_id INT AUTO_INCREMENT PRIMARY KEY,
                asset_id INT NOT NULL,
                system_qty INT NOT NULL,
                physical_qty INT NOT NULL,
                notes TEXT,
                opname_by VARCHAR(100) DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT
            ) ENGINE=InnoDB`);
    } catch (e) {
        console.warn('[Database Warning] Gagal memastikan tabel stock_opnames:', e.message);
    }
}

/** Kolom pelanggan/surat jalan dan tabel pengaturan modul untuk database lama (sama dengan migrations/007). */
async function ensureStockFocus(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS module_settings (
                module_key VARCHAR(50) PRIMARY KEY,
                is_enabled TINYINT(1) NOT NULL DEFAULT 1,
                updated_by VARCHAR(100) DEFAULT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB`);
        const [cols] = await p.query("SHOW COLUMNS FROM outbounds LIKE 'customer_name'");
        if (cols.length === 0) {
            await p.query(`ALTER TABLE outbounds
                MODIFY location_id INT NULL,
                ADD COLUMN customer_name VARCHAR(150) DEFAULT NULL AFTER location_id,
                ADD COLUMN delivery_number VARCHAR(100) DEFAULT NULL AFTER customer_name`);
        }
        const [dest] = await p.query("SHOW COLUMNS FROM outbounds LIKE 'destination'"); // migrations/009
        if (dest.length === 0) await p.query('ALTER TABLE outbounds ADD COLUMN destination VARCHAR(255) DEFAULT NULL AFTER customer_name');
    } catch (e) {
        console.warn('[Database Warning] Gagal menyiapkan pengaturan modul / kolom pelanggan:', e.message);
    }
}

/** Tabel gambar barang dibuat otomatis untuk database lama (sama dengan migrations/008). */
async function ensureAssetImages(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS asset_images (
                asset_id INT PRIMARY KEY,
                mime VARCHAR(20) NOT NULL,
                image MEDIUMBLOB NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE CASCADE
            ) ENGINE=InnoDB`);
    } catch (e) {
        console.warn('[Database Warning] Gagal memastikan tabel asset_images:', e.message);
    }
}

/** Alamat lokasi serta pengelompokan barang masuk dan keluar untuk database lama (sama dengan migrations/010 dan 011). */
async function ensureShipmentColumns(p) {
    try {
        const missing = async (table, column) => (await p.query(`SHOW COLUMNS FROM ${table} LIKE '${column}'`))[0].length === 0;
        if (await missing('locations', 'address')) await p.query('ALTER TABLE locations ADD COLUMN address VARCHAR(255) DEFAULT NULL AFTER description');
        if (await missing('inbounds', 'batch_id')) {
            await p.query('ALTER TABLE inbounds ADD COLUMN batch_id INT DEFAULT NULL AFTER inbound_id, ADD INDEX idx_inbounds_batch (batch_id)');
        }
        if (await missing('outbounds', 'batch_id')) {
            await p.query(`ALTER TABLE outbounds
                ADD COLUMN batch_id INT DEFAULT NULL AFTER outbound_id,
                ADD COLUMN origin_name VARCHAR(150) DEFAULT NULL AFTER batch_id,
                ADD COLUMN origin_address VARCHAR(255) DEFAULT NULL AFTER origin_name,
                ADD INDEX idx_outbounds_batch (batch_id)`);
        }
    } catch (e) {
        console.warn('[Database Warning] Gagal menyiapkan kolom pengiriman:', e.message);
    }
}

/** Pengaturan aplikasi (sama dengan migrations/012). */
async function ensureAppSettings(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS app_settings (
                setting_key VARCHAR(50) PRIMARY KEY,
                setting_value TEXT NOT NULL,
                updated_by VARCHAR(100) DEFAULT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB`);
        await p.query(`
            CREATE TABLE IF NOT EXISTS app_logo (
                id TINYINT PRIMARY KEY,
                mime VARCHAR(20) NOT NULL,
                image MEDIUMBLOB NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB`);
    } catch (e) {
        console.warn('[Database Warning] Gagal memastikan tabel pengaturan aplikasi:', e.message);
    }
}

/** Transaksi dari Desktop dan koreksi opname (sama dengan migrations/013). */
async function ensureSync(p) {
    try {
        await p.query(`
            CREATE TABLE IF NOT EXISTS sync_transactions (
                sync_id INT AUTO_INCREMENT PRIMARY KEY,
                client_code VARCHAR(64) NOT NULL,
                type ENUM('inbound','outbound') NOT NULL,
                payload TEXT NOT NULL,
                payload_hash CHAR(64) NOT NULL,
                status ENUM('applied','review','rejected') NOT NULL,
                reason VARCHAR(1000) DEFAULT NULL,
                batch_id INT DEFAULT NULL,
                user_id INT NOT NULL,
                user_name VARCHAR(100) NOT NULL,
                recorded_at DATETIME NOT NULL,
                received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                reviewed_by VARCHAR(100) DEFAULT NULL,
                reviewed_at DATETIME DEFAULT NULL,
                review_note VARCHAR(500) DEFAULT NULL,
                UNIQUE KEY uq_sync_code (client_code),
                INDEX idx_sync_status (status)
            ) ENGINE=InnoDB`);
        await p.query('ALTER TABLE stock_opnames ADD COLUMN IF NOT EXISTS late_change INT NOT NULL DEFAULT 0 AFTER physical_qty');
    } catch (e) {
        console.warn('[Database Warning] Gagal menyiapkan tabel sinkronisasi:', e.message);
    }
}

/** Jalankan satu file migrasi yang isinya aman diulang. */
async function runMigration(p, file) {
    const sql = fs.readFileSync(path.join(__dirname, '../database/migrations', file), 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map(s => s.trim()).filter(Boolean)) await p.query(statement);
}

async function ensureDocumentNumbers(p) {
    try {
        await runMigration(p, '015_document_numbers.sql');
    } catch (e) {
        // Tanpa tabel ini barang masuk dan keluar tidak bisa disimpan
        throw new Error(`Penyiapan nomor surat otomatis gagal: ${e.message}`);
    }
}

/** Stok per lokasi (migrations/014), dijalankan tiap server menyala. */
async function ensureStockLocations(p) {
    try {
        await runMigration(p, '014_stock_per_location.sql');
    } catch (e) {
        // Tanpa tabel ini stok tidak bisa dicatat dengan benar, jadi server tidak boleh lanjut memakai database
        throw new Error(`Penyiapan stok per lokasi gagal: ${e.message}`);
    }
}

/**
 * Test database connection and auto-initialize tables if needed
 */
async function initDatabase() {
    try {
        // First try connecting to MySQL server directly (without selecting DB) in case DB doesn't exist
        const rootConnection = await mysql.createConnection({
            host: dbConfig.host,
            port: dbConfig.port,
            user: dbConfig.user,
            password: dbConfig.password
        });

        await rootConnection.query(`CREATE DATABASE IF NOT EXISTS \`${dbConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await rootConnection.end();

        // Now test the pool connection with the actual database
        const p = getPool();
        const [rows] = await p.query('SHOW TABLES');
        isConnected = true;
        console.log(`[Database] Terhubung ke MySQL ${dbConfig.host}:${dbConfig.port} (database: ${dbConfig.database})`);

        // If database is empty, run schema.sql
        if (rows.length === 0) {
            console.log('[Database] Database masih kosong. Menjalankan migrasi awal dari schema.sql...');
            const schemaPath = path.join(__dirname, '../database/schema.sql');
            if (fs.existsSync(schemaPath)) {
                const schemaSql = fs.readFileSync(schemaPath, 'utf8');
                // Split statements safely
                const statements = schemaSql
                    .split(/;\s*$/m)
                    .map(s => s.trim())
                    .filter(s => s.length > 0 && !s.startsWith('--') && !s.toLowerCase().startsWith('use '));

                for (const statement of statements) {
                    try {
                        await p.query(statement);
                    } catch (stmtErr) {
                        // ignore minor seed duplications
                    }
                }
                console.log('[Database] Migrasi schema dan seed data berhasil dijalankan!');
            }
        }
        await ensureInboundsTable(p);
        await ensureSignatureTable(p);
        await ensureOpnameTable(p);
        await ensureStockFocus(p);
        await ensureAssetImages(p);
        await ensureShipmentColumns(p);
        await ensureAppSettings(p);
        await ensureSync(p);
        await ensureStockLocations(p);
        await ensureDocumentNumbers(p);
        return true;
    } catch (err) {
        isConnected = false;
        console.warn(`[Database Warning] Gagal terhubung ke MySQL (${err.code || err.message}).`);
        console.warn(`[Database Info] Pastikan service MySQL/XAMPP sudah dinyalakan pada port ${dbConfig.port}.`);
        return false;
    }
}

module.exports = {
    getPool,
    initDatabase,
    isDbConnected: () => isConnected,
    dbConfig
};
