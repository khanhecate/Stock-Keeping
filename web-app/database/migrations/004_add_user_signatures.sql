-- Migrasi 004: tanda tangan per user untuk laporan PDF. Aman dijalankan berulang.

CREATE TABLE IF NOT EXISTS user_signatures (
    user_id INT PRIMARY KEY,
    mime VARCHAR(20) NOT NULL,
    image MEDIUMBLOB NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;
