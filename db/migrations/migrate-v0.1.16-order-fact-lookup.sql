-- v0.1.16: 订单开票改为本地开票窄表防重 + 24 个月订单事实直查。
-- 前置条件：认账平台已为 bill_details 热表/月归档表补充两列其他订单号，
-- 并为 order_files 保存 invoice_order_no_field_snapshot。
-- 本迁移会删除 recognized_invoice_orders 热表及月归档表；执行前必须备份。
-- 回退旧应用时需要先恢复这些投影表，并把订单任务迁回 invoice_match_tasks。

ALTER TABLE `invoice_order_claims`
  ADD COLUMN `partition_date` date NULL AFTER `allocation_id`,
  ADD COLUMN `order_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER `partition_date`,
  ADD COLUMN `other_order_no_1` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER `order_no`,
  ADD COLUMN `other_order_no_2` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL AFTER `other_order_no_1`;

UPDATE `invoice_order_claims` claim
INNER JOIN `invoice_order_allocations` allocation ON allocation.id = claim.allocation_id
SET
  claim.partition_date = allocation.partition_date,
  claim.order_no = COALESCE(
    (
      SELECT identifier_value
      FROM JSON_TABLE(
        allocation.identifier_snapshot,
        '$[*]' COLUMNS (
          identifier_type varchar(40) PATH '$.type',
          identifier_value varchar(100) PATH '$.value'
        )
      ) identifiers
      WHERE identifiers.identifier_type = 'order_no'
      LIMIT 1
    ),
    allocation.bill_no
  ),
  claim.other_order_no_1 = (
    SELECT identifier_value
    FROM JSON_TABLE(
      allocation.identifier_snapshot,
      '$[*]' COLUMNS (
        identifier_type varchar(40) PATH '$.type',
        identifier_value varchar(100) PATH '$.value'
      )
    ) identifiers
    WHERE identifiers.identifier_type = 'other_order_no_1'
    LIMIT 1
  ),
  claim.other_order_no_2 = (
    SELECT identifier_value
    FROM JSON_TABLE(
      allocation.identifier_snapshot,
      '$[*]' COLUMNS (
        identifier_type varchar(40) PATH '$.type',
        identifier_value varchar(100) PATH '$.value'
      )
    ) identifiers
    WHERE identifiers.identifier_type = 'other_order_no_2'
    LIMIT 1
  )
WHERE claim.partition_date IS NULL;

ALTER TABLE `invoice_order_claims`
  MODIFY COLUMN `partition_date` date NOT NULL;

CREATE TABLE IF NOT EXISTS `invoice_order_lookup_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `status` enum('queued','running','retry_wait','succeeded','failed') NOT NULL DEFAULT 'queued',
  `stage` enum('claim_lookup','fact_lookup','finalize') NOT NULL DEFAULT 'claim_lookup',
  `attempt_count` int NOT NULL DEFAULT 0,
  `system_error_count` int NOT NULL DEFAULT 0,
  `available_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `lease_owner` varchar(100) NULL,
  `lease_expires_at` datetime NULL,
  `last_error` varchar(1000) NULL,
  `started_at` datetime NULL,
  `finished_at` datetime NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iolt_request_uq` (`request_id`),
  KEY `iolt_status_available_idx` (`status`, `available_at`, `id`),
  KEY `iolt_lease_idx` (`status`, `lease_expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `invoice_order_lookup_tasks` (
  request_id, status, stage, attempt_count, system_error_count, available_at,
  lease_owner, lease_expires_at, last_error, started_at, finished_at, created_at, updated_at
)
SELECT
  task.request_id,
  CASE WHEN task.status = 'running' THEN 'queued' ELSE task.status END,
  'claim_lookup',
  task.attempt_count,
  task.system_error_count,
  task.available_at,
  NULL,
  NULL,
  CASE WHEN task.status = 'running' THEN '迁移到订单专用队列后重新执行' ELSE task.last_error END,
  task.started_at,
  task.finished_at,
  task.created_at,
  task.updated_at
FROM `invoice_match_tasks` task
INNER JOIN `invoice_requests` request ON request.id = task.request_id
WHERE request.invoice_method = 'order'
ON DUPLICATE KEY UPDATE request_id = VALUES(request_id);

DELETE task
FROM `invoice_match_tasks` task
INNER JOIN `invoice_requests` request ON request.id = task.request_id
WHERE request.invoice_method = 'order';

-- 原认账投影结构整套删除；历史月表不再参与订单开票查询。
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
