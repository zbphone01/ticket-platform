ALTER TABLE invoice_requests
  MODIFY invoice_method ENUM('bank_flow','order','meituan') NOT NULL DEFAULT 'bank_flow',
  MODIFY lookup_method ENUM('account_name_date','bank_reference','account_name_month_keyword','order_numbers','meituan_file') NOT NULL;

ALTER TABLE meituan_invoice_uploads
  ADD COLUMN details JSON NULL,
  ADD COLUMN invoice_request_id BIGINT UNSIGNED NULL,
  ADD UNIQUE KEY miu_request_unique (invoice_request_id),
  ADD CONSTRAINT miu_request_fk FOREIGN KEY (invoice_request_id) REFERENCES invoice_requests(id);
