-- v0.1.4: 支持申请金额留空后按所选流水当前剩余可开票金额全额开票

SET @amount_mode_column_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_requests'
    AND COLUMN_NAME = 'amount_mode'
);

SET @add_amount_mode_sql = IF(
  @amount_mode_column_exists = 0,
  'ALTER TABLE `invoice_requests` ADD COLUMN `amount_mode` enum(''specified'',''full_available'') NOT NULL DEFAULT ''specified'' AFTER `reference_no`',
  'SELECT 1'
);

PREPARE add_amount_mode_statement FROM @add_amount_mode_sql;
EXECUTE add_amount_mode_statement;
DEALLOCATE PREPARE add_amount_mode_statement;
