-- v0.1.23: 订单开票候选、分配和全局占用增加明细来源类型。
-- recognition_order 对应 bill_details 及其月归档；invoice_only 对应 invoice_only_order_details。
-- 两类明细的自增 ID 可以相同，因此所有唯一约束和占用主键均使用 (source_type, bill_detail_id)。

DROP PROCEDURE IF EXISTS `migrate_v0123_invoice_only_order_source`;

DELIMITER //

CREATE PROCEDURE `migrate_v0123_invoice_only_order_source`()
BEGIN
  DECLARE finished INT DEFAULT 0;
  DECLARE claim_table_name VARCHAR(64);
  DECLARE column_count INT DEFAULT 0;
  DECLARE index_count INT DEFAULT 0;
  DECLARE pk_column_count INT DEFAULT 0;
  DECLARE pk_has_source_type INT DEFAULT 0;
  DECLARE claim_tables CURSOR FOR
    SELECT `table_name`
    FROM `information_schema`.`tables`
    WHERE `table_schema` = DATABASE()
      AND (
        `table_name` = 'invoice_order_claims'
        OR `table_name` REGEXP '^invoice_order_claims_archive_[0-9]{6}$'
      )
    ORDER BY `table_name`;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET finished = 1;

  SELECT COUNT(*) INTO column_count
  FROM `information_schema`.`columns`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_candidates'
    AND `column_name` = 'source_type';
  IF column_count = 0 THEN
    ALTER TABLE `invoice_order_candidates`
      ADD COLUMN `source_type` varchar(32) NOT NULL DEFAULT 'recognition_order'
      AFTER `source_table`;
  END IF;
  UPDATE `invoice_order_candidates`
  SET `source_type` = IF(`source_table` = 'invoice_only_order_details', 'invoice_only', 'recognition_order');

  SELECT COUNT(*) INTO index_count
  FROM `information_schema`.`statistics`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_candidates'
    AND `index_name` = 'ioc_request_input_detail_uq';
  IF index_count > 0 THEN
    ALTER TABLE `invoice_order_candidates` DROP INDEX `ioc_request_input_detail_uq`;
  END IF;
  SELECT COUNT(*) INTO index_count
  FROM `information_schema`.`statistics`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_candidates'
    AND `index_name` = 'ioc_detail_request_idx';
  IF index_count > 0 THEN
    ALTER TABLE `invoice_order_candidates` DROP INDEX `ioc_detail_request_idx`;
  END IF;
  ALTER TABLE `invoice_order_candidates`
    ADD UNIQUE KEY `ioc_request_input_detail_uq`
      (`request_id`, `request_input_id`, `source_type`, `bill_detail_id`),
    ADD KEY `ioc_detail_request_idx` (`source_type`, `bill_detail_id`, `request_id`);

  SELECT COUNT(*) INTO column_count
  FROM `information_schema`.`columns`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_allocations'
    AND `column_name` = 'source_type';
  IF column_count = 0 THEN
    ALTER TABLE `invoice_order_allocations`
      ADD COLUMN `source_type` varchar(32) NOT NULL DEFAULT 'recognition_order'
      AFTER `source_table`;
  END IF;
  UPDATE `invoice_order_allocations`
  SET `source_type` = IF(`source_table` = 'invoice_only_order_details', 'invoice_only', 'recognition_order');

  SELECT COUNT(*) INTO index_count
  FROM `information_schema`.`statistics`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_allocations'
    AND `index_name` = 'ioa_request_detail_uq';
  IF index_count > 0 THEN
    ALTER TABLE `invoice_order_allocations` DROP INDEX `ioa_request_detail_uq`;
  END IF;
  SELECT COUNT(*) INTO index_count
  FROM `information_schema`.`statistics`
  WHERE `table_schema` = DATABASE()
    AND `table_name` = 'invoice_order_allocations'
    AND `index_name` = 'ioa_detail_status_idx';
  IF index_count > 0 THEN
    ALTER TABLE `invoice_order_allocations` DROP INDEX `ioa_detail_status_idx`;
  END IF;
  ALTER TABLE `invoice_order_allocations`
    ADD UNIQUE KEY `ioa_request_detail_uq` (`request_id`, `source_type`, `bill_detail_id`),
    ADD KEY `ioa_detail_status_idx` (`source_type`, `bill_detail_id`, `status`, `id`);

  OPEN claim_tables;
  claim_loop: LOOP
    FETCH claim_tables INTO claim_table_name;
    IF finished = 1 THEN
      LEAVE claim_loop;
    END IF;

    SELECT COUNT(*) INTO column_count
    FROM `information_schema`.`columns`
    WHERE `table_schema` = DATABASE()
      AND `table_name` = claim_table_name
      AND `column_name` = 'source_type';
    IF column_count = 0 THEN
      SET @claim_sql = CONCAT(
        'ALTER TABLE `', claim_table_name, '` ',
        'ADD COLUMN `source_type` varchar(32) NOT NULL DEFAULT ''recognition_order'' ',
        'FIRST'
      );
      PREPARE claim_statement FROM @claim_sql;
      EXECUTE claim_statement;
      DEALLOCATE PREPARE claim_statement;
    END IF;

    SELECT COUNT(*), SUM(`column_name` = 'source_type')
    INTO pk_column_count, pk_has_source_type
    FROM `information_schema`.`key_column_usage`
    WHERE `table_schema` = DATABASE()
      AND `table_name` = claim_table_name
      AND `constraint_name` = 'PRIMARY';
    IF NOT (pk_column_count = 2 AND pk_has_source_type = 1) THEN
      SET @claim_sql = CONCAT(
        'ALTER TABLE `', claim_table_name, '` DROP PRIMARY KEY, ',
        'ADD PRIMARY KEY (`source_type`, `bill_detail_id`)'
      );
      PREPARE claim_statement FROM @claim_sql;
      EXECUTE claim_statement;
      DEALLOCATE PREPARE claim_statement;
    END IF;

    -- iocla_request_status_idx 同时支撑 request_id 外键。
    -- 必须先创建替代索引，再删除旧索引，避免 MySQL 因外键仍依赖旧索引而中断迁移。
    SELECT COUNT(*) INTO index_count
    FROM `information_schema`.`statistics`
    WHERE `table_schema` = DATABASE()
      AND `table_name` = claim_table_name
      AND `index_name` = 'iocla_request_status_v0123_tmp';
    IF index_count = 0 THEN
      SET @claim_sql = CONCAT(
        'ALTER TABLE `', claim_table_name, '` ',
        'ADD KEY `iocla_request_status_v0123_tmp` ',
        '(`request_id`, `status`, `source_type`, `bill_detail_id`)'
      );
      PREPARE claim_statement FROM @claim_sql;
      EXECUTE claim_statement;
      DEALLOCATE PREPARE claim_statement;
    END IF;

    SELECT COUNT(*) INTO index_count
    FROM `information_schema`.`statistics`
    WHERE `table_schema` = DATABASE()
      AND `table_name` = claim_table_name
      AND `index_name` = 'iocla_request_status_idx';
    IF index_count > 0 THEN
      SET @claim_sql = CONCAT(
        'ALTER TABLE `', claim_table_name, '` DROP INDEX `iocla_request_status_idx`'
      );
      PREPARE claim_statement FROM @claim_sql;
      EXECUTE claim_statement;
      DEALLOCATE PREPARE claim_statement;
    END IF;

    SET @claim_sql = CONCAT(
      'ALTER TABLE `', claim_table_name, '` ',
      'RENAME INDEX `iocla_request_status_v0123_tmp` TO `iocla_request_status_idx`'
    );
    PREPARE claim_statement FROM @claim_sql;
    EXECUTE claim_statement;
    DEALLOCATE PREPARE claim_statement;
  END LOOP;
  CLOSE claim_tables;
END//

DELIMITER ;

CALL `migrate_v0123_invoice_only_order_source`();
DROP PROCEDURE `migrate_v0123_invoice_only_order_source`;
