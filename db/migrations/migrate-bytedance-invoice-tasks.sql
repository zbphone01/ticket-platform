ALTER TABLE invoice_requests
  MODIFY invoice_method ENUM('bank_flow','order','meituan','bytedance') NOT NULL DEFAULT 'bank_flow';

CREATE TABLE IF NOT EXISTS bytedance_invoice_bill_details (
  bill_id VARCHAR(128) NOT NULL PRIMARY KEY,
  request_id BIGINT UNSIGNED NULL,
  tax_no VARCHAR(18) NOT NULL,
  donations JSON NOT NULL,
  INDEX idx_bytedance_bill_request (request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
