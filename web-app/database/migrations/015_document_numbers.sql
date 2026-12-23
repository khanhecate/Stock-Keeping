-- Nomor surat otomatis. Dijalankan otomatis saat server Web menyala (config/database.js); file ini untuk dijalankan manual.
-- Aman diulang.
ALTER TABLE inbounds ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(100) DEFAULT NULL AFTER doc_number;

CREATE TABLE IF NOT EXISTS document_counters (
    doc_type VARCHAR(20) NOT NULL,
    series VARCHAR(100) NOT NULL,
    last_number INT NOT NULL,
    PRIMARY KEY (doc_type, series)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS opname_reports (
    date_from DATE NOT NULL,
    date_to DATE NOT NULL,
    doc_number VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (date_from, date_to)
) ENGINE=InnoDB;

-- Revisi surat jalan: memakai nomor yang sudah ada berarti mengganti isinya
ALTER TABLE outbounds
    ADD COLUMN IF NOT EXISTS revision INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS revised_by VARCHAR(100) DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS revised_at DATETIME DEFAULT NULL;

CREATE TABLE IF NOT EXISTS outbound_revisions (
    revision_id INT AUTO_INCREMENT PRIMARY KEY,
    delivery_number VARCHAR(100) NOT NULL,
    revision INT NOT NULL,
    content MEDIUMTEXT NOT NULL,
    revised_by VARCHAR(100) DEFAULT NULL,
    revised_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_outbound_revisions_number (delivery_number)
) ENGINE=InnoDB;
