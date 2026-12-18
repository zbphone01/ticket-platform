ALTER TABLE gongyi_baobei_invoice_uploads
  ADD COLUMN application_id MEDIUMTEXT NULL,
  MODIFY COLUMN status ENUM('passed', 'duplicate_child', 'amount_mismatch', 'multiple_application_ids') NOT NULL;
