-- v0.1.13: 已认账订单窄表收敛为订单号、其他单号1、其他单号2。
-- 本迁移不保留旧单号字段兼容，并同步处理已存在的月归档窄表。

DROP PROCEDURE IF EXISTS `migrate_v013_generic_order_no_fields`;

DELIMITER //

CREATE PROCEDURE `migrate_v013_generic_order_no_fields`()
BEGIN
  DECLARE finished INT DEFAULT 0;
  DECLARE projection_table_name VARCHAR(64);
  DECLARE old_column_count INT DEFAULT 0;
  DECLARE new_column_count INT DEFAULT 0;
  DECLARE migration_error VARCHAR(128);
  DECLARE projection_tables CURSOR FOR
    SELECT `table_name`
    FROM `information_schema`.`tables`
    WHERE `table_schema` = DATABASE()
      AND (
        `table_name` = 'recognized_invoice_orders'
        OR `table_name` REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
      )
    ORDER BY `table_name`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET finished = 1;

  OPEN projection_tables;
  projection_loop: LOOP
    FETCH projection_tables INTO projection_table_name;
    IF finished = 1 THEN
      LEAVE projection_loop;
    END IF;

    SELECT
      SUM(`column_name` IN (
        'primary_order_no',
        'financial_flow_no',
        'business_flow_no',
        'merchant_order_no'
      )),
      SUM(`column_name` IN ('order_no', 'other_order_no_1', 'other_order_no_2'))
    INTO old_column_count, new_column_count
    FROM `information_schema`.`columns`
    WHERE `table_schema` = DATABASE()
      AND `table_name` = projection_table_name;

    IF old_column_count = 4 AND new_column_count = 0 THEN
      SET @projection_alter_sql = CONCAT(
        'ALTER TABLE `', projection_table_name, '` ',
        'CHANGE COLUMN `primary_order_no` `order_no` VARCHAR(100) ',
        'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL, ',
        'CHANGE COLUMN `financial_flow_no` `other_order_no_1` VARCHAR(100) ',
        'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL, ',
        'CHANGE COLUMN `business_flow_no` `other_order_no_2` VARCHAR(100) ',
        'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL, ',
        'DROP COLUMN `merchant_order_no`'
      );
      PREPARE projection_alter_statement FROM @projection_alter_sql;
      EXECUTE projection_alter_statement;
      DEALLOCATE PREPARE projection_alter_statement;
    ELSEIF NOT (old_column_count = 0 AND new_column_count = 3) THEN
      SET migration_error = CONCAT('窄表字段状态异常：', projection_table_name);
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = migration_error;
    END IF;
  END LOOP;
  CLOSE projection_tables;
END//

DELIMITER ;

CALL `migrate_v013_generic_order_no_fields`();
DROP PROCEDURE `migrate_v013_generic_order_no_fields`;
