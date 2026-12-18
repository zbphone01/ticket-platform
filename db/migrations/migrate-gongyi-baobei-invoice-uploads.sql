CREATE TABLE IF NOT EXISTS gongyi_baobei_invoice_uploads (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  request_key CHAR(36) NOT NULL,
  invoice_title VARCHAR(200) NOT NULL,
  tax_no CHAR(18) NOT NULL,
  shop_name VARCHAR(200) NOT NULL,
  rule_ids JSON NOT NULL,
  main_count INT UNSIGNED NOT NULL,
  child_count INT UNSIGNED NOT NULL,
  requested_amount DECIMAL(18, 2) NOT NULL,
  actual_amount DECIMAL(24, 2) NOT NULL,
  status ENUM('passed', 'duplicate_child', 'amount_mismatch') NOT NULL,
  UNIQUE KEY uq_gongyi_upload_request (uploaded_by, request_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
