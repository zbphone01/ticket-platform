-- v0.1.24: 管理员票据信息设置与开票申请提交快照。
-- 当前设置决定新提交申请使用的票据代码、复核人模式、收款人，
-- 以及是否在票据预览中自动填写项目信息和捐赠日期；
-- 历史申请与升级前申请通过空快照保留原有显示行为。

CREATE TABLE IF NOT EXISTS `ticket_platform_settings` (
  `id` int unsigned NOT NULL,
  `auto_fill_project_info` tinyint(1) NOT NULL DEFAULT 1,
  `auto_fill_donation_date` tinyint(1) NOT NULL DEFAULT 1,
  `ticket_code` varchar(50) NOT NULL DEFAULT '',
  `reviewer_mode` enum('review_account','custom') NOT NULL DEFAULT 'review_account',
  `custom_reviewer` varchar(100) NOT NULL DEFAULT '',
  `payee` varchar(100) NOT NULL DEFAULT '',
  `updated_by` bigint unsigned NULL,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `ticket_platform_settings` (
  `id`, `auto_fill_project_info`, `auto_fill_donation_date`, `updated_by`
) VALUES (1, 1, 1, NULL)
ON DUPLICATE KEY UPDATE `id` = VALUES(`id`);

DROP PROCEDURE IF EXISTS `upgrade_ticket_information_settings`;
DELIMITER //
CREATE PROCEDURE `upgrade_ticket_information_settings`()
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'ticket_platform_settings'
      AND column_name = 'ticket_code'
  ) THEN
    ALTER TABLE `ticket_platform_settings`
      ADD COLUMN `ticket_code` varchar(50) NOT NULL DEFAULT '' AFTER `auto_fill_donation_date`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'ticket_platform_settings'
      AND column_name = 'reviewer_mode'
  ) THEN
    ALTER TABLE `ticket_platform_settings`
      ADD COLUMN `reviewer_mode` enum('review_account','custom') NOT NULL DEFAULT 'review_account'
      AFTER `ticket_code`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'ticket_platform_settings'
      AND column_name = 'custom_reviewer'
  ) THEN
    ALTER TABLE `ticket_platform_settings`
      ADD COLUMN `custom_reviewer` varchar(100) NOT NULL DEFAULT '' AFTER `reviewer_mode`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'ticket_platform_settings'
      AND column_name = 'payee'
  ) THEN
    ALTER TABLE `ticket_platform_settings`
      ADD COLUMN `payee` varchar(100) NOT NULL DEFAULT '' AFTER `custom_reviewer`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'auto_fill_project_info_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `auto_fill_project_info_snapshot` tinyint(1) NOT NULL DEFAULT 1 AFTER `remarks`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'auto_fill_donation_date_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `auto_fill_donation_date_snapshot` tinyint(1) NOT NULL DEFAULT 1
      AFTER `auto_fill_project_info_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'ticket_code_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `ticket_code_snapshot` varchar(50) NULL
      AFTER `auto_fill_donation_date_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'reviewer_mode_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `reviewer_mode_snapshot` enum('review_account','custom') NULL
      AFTER `ticket_code_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'custom_reviewer_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `custom_reviewer_snapshot` varchar(100) NULL
      AFTER `reviewer_mode_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'payee_snapshot'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `payee_snapshot` varchar(100) NULL
      AFTER `custom_reviewer_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'reviewer_id'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `reviewer_id` bigint unsigned NULL
      AFTER `payee_snapshot`;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'reviewer_account'
  ) THEN
    ALTER TABLE `invoice_requests`
      ADD COLUMN `reviewer_account` varchar(100) NULL
      AFTER `reviewer_id`;
  END IF;
END//
DELIMITER ;
CALL `upgrade_ticket_information_settings`();
DROP PROCEDURE `upgrade_ticket_information_settings`;
