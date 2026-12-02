CREATE TABLE IF NOT EXISTS `invoice_request_daily_sequences` (
  `request_date` char(8) NOT NULL,
  `last_sequence` int unsigned NOT NULL,
  PRIMARY KEY (`request_date`)
) ENGINE=InnoDB;
