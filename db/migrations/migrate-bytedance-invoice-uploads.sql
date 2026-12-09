CREATE TABLE IF NOT EXISTS bytedance_invoice_uploads (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  bill_id VARCHAR(128) NOT NULL UNIQUE,
  merchant_name VARCHAR(255) NOT NULL,
  uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  request_key CHAR(36) NOT NULL,
  declared_count INT UNSIGNED NOT NULL,
  declared_amount DECIMAL(18,2) NOT NULL,
  actual_count INT UNSIGNED NOT NULL,
  actual_amount DECIMAL(18,2) NOT NULL,
  INDEX idx_bytedance_upload_time (uploaded_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
