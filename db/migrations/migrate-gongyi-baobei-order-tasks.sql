ALTER TABLE invoice_requests
  MODIFY invoice_method ENUM('bank_flow','order','meituan','bytedance','gongyi_baobei') NOT NULL DEFAULT 'bank_flow';
ALTER TABLE gongyi_baobei_invoice_uploads ADD request_id BIGINT UNSIGNED NULL, ADD UNIQUE KEY uq_gongyi_request (request_id);
CREATE TABLE gongyi_baobei_order_lines (
  request_id BIGINT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  main_no VARCHAR(100) NOT NULL,
  child_no VARCHAR(100) NOT NULL,
  amount DECIMAL(18,2) NOT NULL,
  lookup_reason VARCHAR(200) NULL,
  PRIMARY KEY (request_id, line_no),
  UNIQUE KEY uq_gongyi_line_child (request_id, child_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
