-- v0.1.5: 流水开票增加按月份和到账户名关键字的模糊查找，并支持确认页补录票据申请信息

SET @lookup_mode_column_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_requests'
    AND COLUMN_NAME = 'lookup_mode'
);

SET @add_lookup_mode_sql = IF(
  @lookup_mode_column_exists = 0,
  'ALTER TABLE `invoice_requests` ADD COLUMN `lookup_mode` enum(''exact'',''fuzzy'') NOT NULL DEFAULT ''exact'' AFTER `invoice_method`',
  'SELECT 1'
);

PREPARE add_lookup_mode_statement FROM @add_lookup_mode_sql;
EXECUTE add_lookup_mode_statement;
DEALLOCATE PREPARE add_lookup_mode_statement;

SET @arrival_month_column_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_requests'
    AND COLUMN_NAME = 'arrival_month'
);

SET @add_arrival_month_sql = IF(
  @arrival_month_column_exists = 0,
  'ALTER TABLE `invoice_requests` ADD COLUMN `arrival_month` varchar(7) NULL AFTER `arrival_date`',
  'SELECT 1'
);

PREPARE add_arrival_month_statement FROM @add_arrival_month_sql;
EXECUTE add_arrival_month_statement;
DEALLOCATE PREPARE add_arrival_month_statement;

ALTER TABLE `invoice_requests`
  MODIFY COLUMN `lookup_method` enum(
    'account_name_date',
    'bank_reference',
    'account_name_month_keyword'
  ) NOT NULL,
  MODIFY COLUMN `amount_mode` enum(
    'specified',
    'full_available',
    'unspecified'
  ) NOT NULL DEFAULT 'specified',
  MODIFY COLUMN `title` varchar(200) NULL,
  MODIFY COLUMN `tax_no` varchar(18) NULL,
  MODIFY COLUMN `applicant_phone` varchar(20) NULL;
