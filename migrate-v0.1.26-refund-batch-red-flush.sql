-- v0.1.26: 批量订单退款、提交确认审核轨迹，以及整票红冲后的订单占用释放。
-- 退款功能尚未正式使用，本迁移直接替换 v0.1.18 的三张旧退款表，不迁移旧模拟数据。
-- 本版本按明确业务决策不备份旧退款数据；非空旧表必须由执行器显式传入 --discard-legacy-data。

DROP TABLE IF EXISTS `invoice_refund_status_events`;
DROP TABLE IF EXISTS `invoice_refund_lookup_tasks`;
DROP TABLE IF EXISTS `invoice_refund_requests`;

CREATE TABLE `invoice_refund_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `idempotency_key` varchar(64) NOT NULL,
  `input_order_nos` json NOT NULL,
  `input_count` int unsigned NOT NULL,
  `lookup_results` json NULL,
  `applicant_id` bigint unsigned NOT NULL,
  `applicant_account` varchar(100) NOT NULL,
  `status` enum('queued','pending_confirmation','pending_review','partially_red_flushed','red_flushed','match_failed') NOT NULL DEFAULT 'queued',
  `failure_code` varchar(80) NULL,
  `failure_message` varchar(500) NULL,
  `last_operator_account` varchar(100) NOT NULL,
  `last_operated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `queue_status` enum('queued','running','retry_wait','succeeded','failed') NOT NULL DEFAULT 'queued',
  `attempt_count` int NOT NULL DEFAULT 0,
  `system_error_count` int NOT NULL DEFAULT 0,
  `available_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `lease_owner` varchar(100) NULL,
  `lease_expires_at` datetime NULL,
  `last_error` varchar(1000) NULL,
  `queue_started_at` datetime NULL,
  `queue_finished_at` datetime NULL,
  `submitted_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `lookup_completed_at` timestamp NULL,
  `confirmed_at` timestamp NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `irft_idempotency_uq` (`idempotency_key`),
  KEY `irft_status_submitted_idx` (`status`, `submitted_at`, `id`),
  KEY `irft_applicant_submitted_idx` (`applicant_id`, `submitted_at`, `id`),
  KEY `irft_queue_available_idx` (`queue_status`, `available_at`, `id`),
  KEY `irft_lease_idx` (`queue_status`, `lease_expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `invoice_refund_results` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `task_id` bigint unsigned NOT NULL,
  `invoice_request_id` bigint unsigned NOT NULL,
  `invoice_no` varchar(20) NOT NULL,
  `invoice_amount` decimal(18,2) NOT NULL,
  `refunded_order_count` int unsigned NOT NULL,
  `refunded_amount` decimal(18,2) NOT NULL,
  `released_order_count` int unsigned NOT NULL,
  `released_amount` decimal(18,2) NOT NULL,
  `status` enum('pending_review','red_flushed') NOT NULL DEFAULT 'pending_review',
  `reviewer_id` bigint unsigned NULL,
  `reviewer_account` varchar(100) NULL,
  `reviewed_at` timestamp NULL,
  `red_flushed_at` timestamp NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `irfr_invoice_request_uq` (`invoice_request_id`),
  KEY `irfr_task_status_idx` (`task_id`, `status`, `id`),
  KEY `irfr_red_flushed_at_idx` (`status`, `red_flushed_at`),
  CONSTRAINT `irfr_task_fk` FOREIGN KEY (`task_id`) REFERENCES `invoice_refund_tasks` (`id`) ON DELETE CASCADE,
  CONSTRAINT `irfr_invoice_request_fk` FOREIGN KEY (`invoice_request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `invoice_refund_orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `result_id` bigint unsigned NOT NULL,
  `original_allocation_id` bigint unsigned NOT NULL,
  `source_type` varchar(32) NOT NULL,
  `bill_detail_id` bigint unsigned NOT NULL,
  `partition_date` date NOT NULL,
  `matched_input_order_nos` json NOT NULL,
  `order_no` varchar(100) NULL,
  `other_order_no_1` varchar(100) NULL,
  `other_order_no_2` varchar(100) NULL,
  `refunded_amount` decimal(18,2) NOT NULL,
  `identifier_snapshot` json NOT NULL,
  `recognition_project_snapshot` json NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `irfo_identity_uq` (`source_type`, `bill_detail_id`),
  UNIQUE KEY `irfo_allocation_uq` (`original_allocation_id`),
  KEY `irfo_result_idx` (`result_id`, `id`),
  CONSTRAINT `irfo_result_fk` FOREIGN KEY (`result_id`) REFERENCES `invoice_refund_results` (`id`) ON DELETE CASCADE,
  CONSTRAINT `irfo_allocation_fk` FOREIGN KEY (`original_allocation_id`) REFERENCES `invoice_order_allocations` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `invoice_refund_task_operations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `operation_key` varchar(80) NOT NULL,
  `task_id` bigint unsigned NOT NULL,
  `result_id` bigint unsigned NULL,
  `action` enum('submitted','confirmed','approved') NOT NULL,
  `actor_id` bigint unsigned NULL,
  `actor_account` varchar(100) NOT NULL,
  `details` json NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `irto_operation_key_uq` (`operation_key`),
  KEY `irto_task_created_idx` (`task_id`, `created_at`, `id`),
  KEY `irto_result_created_idx` (`result_id`, `created_at`, `id`),
  CONSTRAINT `irto_task_fk` FOREIGN KEY (`task_id`) REFERENCES `invoice_refund_tasks` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 热表和全部月归档表都必须支持 refunded；否则历史票据红冲时无法保留退款订单占用。
DROP PROCEDURE IF EXISTS `upgrade_refund_claim_statuses`;
DELIMITER //
CREATE PROCEDURE `upgrade_refund_claim_statuses`()
BEGIN
  DECLARE done int DEFAULT 0;
  DECLARE claim_table varchar(64);
  DECLARE claim_tables CURSOR FOR
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND (table_name = 'invoice_order_claims'
        OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$')
    ORDER BY table_name;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;

  OPEN claim_tables;
  claim_loop: LOOP
    FETCH claim_tables INTO claim_table;
    IF done = 1 THEN
      LEAVE claim_loop;
    END IF;
    SET @claim_status_sql = CONCAT(
      'ALTER TABLE `', claim_table,
      '` MODIFY COLUMN `status` enum(''reserved'',''invoiced'',''refunded'') NOT NULL DEFAULT ''reserved'''
    );
    PREPARE claim_status_statement FROM @claim_status_sql;
    EXECUTE claim_status_statement;
    DEALLOCATE PREPARE claim_status_statement;
  END LOOP;
  CLOSE claim_tables;
END//
DELIMITER ;
CALL `upgrade_refund_claim_statuses`();
DROP PROCEDURE `upgrade_refund_claim_statuses`;
