-- v0.1.18: 本地模拟票据号码与整票退款红冲。
-- 本迁移只扩展票据业务表，不修改银行流水、订单事实、认账结果、用户或会话数据。
-- invoice_no 是测试阶段的上海日期时间号码，不建立索引；未来由第三方票据平台返回值替代。

DROP PROCEDURE IF EXISTS `add_invoice_no_for_refund_simulation`;
DELIMITER //
CREATE PROCEDURE `add_invoice_no_for_refund_simulation`()
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'invoice_no'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `invoice_no` varchar(20) NULL AFTER `invoice_amount`;
  END IF;
END//
DELIMITER ;
CALL `add_invoice_no_for_refund_simulation`();
DROP PROCEDURE `add_invoice_no_for_refund_simulation`;

CREATE TABLE IF NOT EXISTS `invoice_refund_requests` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `idempotency_key` varchar(64) NOT NULL,
  `lookup_method` enum('invoice_no','order_no') NOT NULL,
  `lookup_value` varchar(100) NOT NULL,
  `invoice_request_id` bigint unsigned NULL,
  `invoice_no` varchar(20) NULL,
  `applicant_id` bigint unsigned NOT NULL,
  `applicant_account` varchar(100) NOT NULL,
  `reviewer_id` bigint unsigned NULL,
  `reviewer_account` varchar(100) NULL,
  `status` enum('queued','pending_review','match_failed','red_flushed') NOT NULL DEFAULT 'queued',
  `failure_code` varchar(80) NULL,
  `failure_message` varchar(500) NULL,
  `last_operator_account` varchar(100) NOT NULL,
  `last_operated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `submitted_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `matched_at` timestamp NULL,
  `reviewed_at` timestamp NULL,
  `red_flushed_at` timestamp NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `irr_idempotency_uq` (`idempotency_key`),
  UNIQUE KEY `irr_invoice_request_uq` (`invoice_request_id`),
  KEY `irr_status_submitted_idx` (`status`, `submitted_at`, `id`),
  KEY `irr_applicant_submitted_idx` (`applicant_id`, `submitted_at`, `id`),
  CONSTRAINT `irr_invoice_request_fk`
    FOREIGN KEY (`invoice_request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_refund_lookup_tasks` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `status` enum('queued','running','retry_wait','succeeded','failed') NOT NULL DEFAULT 'queued',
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
  UNIQUE KEY `irlt_request_uq` (`request_id`),
  KEY `irlt_status_available_idx` (`status`, `available_at`, `id`),
  KEY `irlt_lease_idx` (`status`, `lease_expires_at`),
  CONSTRAINT `irlt_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_refund_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_refund_status_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `from_status` varchar(40) NULL,
  `to_status` varchar(40) NOT NULL,
  `actor_id` bigint unsigned NULL,
  `actor_account` varchar(100) NOT NULL,
  `reason` varchar(500) NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `irse_request_created_idx` (`request_id`, `created_at`, `id`),
  CONSTRAINT `irse_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_refund_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
