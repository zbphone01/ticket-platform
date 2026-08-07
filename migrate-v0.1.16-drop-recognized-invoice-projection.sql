-- v0.1.16: 删除原票据认账投影热表和月归档表。
-- 仅当旧 TICKET_DATABASE_URL 与 DATABASE_URL 指向不同数据库时，才需要在旧票据库额外执行本脚本。
-- 本操作不可逆，执行前必须备份；同库场景已由 migrate-v0.1.16-order-fact-lookup.sql 完成。

DROP PROCEDURE IF EXISTS `drop_recognized_invoice_order_projection`;
DELIMITER //
CREATE PROCEDURE `drop_recognized_invoice_order_projection`()
BEGIN
  DECLARE finished INT DEFAULT 0;
  DECLARE projection_table_name VARCHAR(64);
  DECLARE projection_tables CURSOR FOR
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND (
        table_name = 'recognized_invoice_orders'
        OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
      );
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET finished = 1;

  OPEN projection_tables;
  projection_loop: LOOP
    FETCH projection_tables INTO projection_table_name;
    IF finished = 1 THEN LEAVE projection_loop; END IF;
    SET @drop_projection_sql = CONCAT('DROP TABLE `', projection_table_name, '`');
    PREPARE drop_projection_statement FROM @drop_projection_sql;
    EXECUTE drop_projection_statement;
    DEALLOCATE PREPARE drop_projection_statement;
  END LOOP;
  CLOSE projection_tables;
END//
DELIMITER ;
CALL `drop_recognized_invoice_order_projection`();
DROP PROCEDURE `drop_recognized_invoice_order_projection`;
