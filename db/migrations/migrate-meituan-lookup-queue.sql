-- 现有待确认批次继续使用已保存明细，首次送审时按最新分摊复核。
CREATE TABLE IF NOT EXISTS meituan_lookup_tasks (
  request_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT meituan_lookup_request_fk FOREIGN KEY (request_id) REFERENCES invoice_requests(id)
) ENGINE=InnoDB;
