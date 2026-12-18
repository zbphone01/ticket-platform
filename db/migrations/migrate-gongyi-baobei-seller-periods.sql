ALTER TABLE gongyi_baobei_invoice_uploads
  ADD COLUMN seller_id VARCHAR(255) COLLATE utf8mb4_bin NULL,
  ADD COLUMN requested_by_year JSON NULL,
  MODIFY COLUMN status ENUM('passed', 'duplicate_child', 'amount_mismatch', 'multiple_application_ids', 'multiple_seller_ids') NOT NULL;
