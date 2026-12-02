-- v0.1.7: 订单开票申请、候选、占用与防重复开票

ALTER TABLE `invoice_requests`
  MODIFY COLUMN `lookup_method` enum(
    'account_name_date',
    'bank_reference',
    'account_name_month_keyword',
    'order_numbers'
  ) NOT NULL;

CREATE TABLE IF NOT EXISTS `invoice_order_request_inputs` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `input_order_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `rank_order` int NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `iori_request_input_uq` (`request_id`, `input_order_no`),
  KEY `iori_request_rank_idx` (`request_id`, `rank_order`, `id`),
  CONSTRAINT `iori_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_order_candidates` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `request_input_id` bigint unsigned NOT NULL,
  `bill_detail_id` bigint unsigned NOT NULL,
  `order_file_id` bigint unsigned NOT NULL,
  `source_table` varchar(64) NOT NULL,
  `partition_date` date NOT NULL,
  `rule_id` bigint unsigned NULL,
  `rule_name` varchar(200) NOT NULL,
  `detail_package_type` varchar(30) NULL,
  `bill_no` varchar(100) NULL,
  `bill_date` date NOT NULL,
  `description` varchar(500) NOT NULL,
  `order_amount` decimal(18,2) NOT NULL,
  `refund_amount` decimal(18,2) NOT NULL DEFAULT 0.00,
  `match_result_id` bigint unsigned NULL,
  `rule_item_id` bigint unsigned NULL,
  `operation_status` varchar(20) NOT NULL,
  `lifecycle_status` varchar(30) NOT NULL,
  `split_child_count` int NOT NULL DEFAULT 0,
  `split_recognized_child_count` int NOT NULL DEFAULT 0,
  `identifier_snapshot` json NOT NULL,
  `recognition_project_snapshot` json NOT NULL,
  `is_eligible` tinyint(1) NOT NULL DEFAULT 0,
  `exclusion_code` varchar(80) NULL,
  `exclusion_message` varchar(500) NULL,
  `is_selected` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ioc_request_input_detail_uq` (`request_id`, `request_input_id`, `bill_detail_id`),
  KEY `ioc_request_eligible_idx` (`request_id`, `is_eligible`, `request_input_id`, `id`),
  KEY `ioc_detail_request_idx` (`bill_detail_id`, `request_id`),
  CONSTRAINT `ioc_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE,
  CONSTRAINT `ioc_request_input_fk`
    FOREIGN KEY (`request_input_id`) REFERENCES `invoice_order_request_inputs` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_order_allocations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `bill_detail_id` bigint unsigned NOT NULL,
  `order_file_id` bigint unsigned NOT NULL,
  `source_table` varchar(64) NOT NULL,
  `partition_date` date NOT NULL,
  `bill_no` varchar(100) NULL,
  `bill_date` date NOT NULL,
  `description` varchar(500) NOT NULL,
  `status` enum('reserved','invoiced','released') NOT NULL DEFAULT 'reserved',
  `reserved_amount` decimal(18,2) NOT NULL,
  `invoiced_amount` decimal(18,2) NOT NULL DEFAULT 0.00,
  `identifier_snapshot` json NOT NULL,
  `recognition_project_snapshot` json NOT NULL,
  `release_reason` varchar(500) NULL,
  `reserved_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `invoiced_at` timestamp NULL DEFAULT NULL,
  `released_at` timestamp NULL DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ioa_request_detail_uq` (`request_id`, `bill_detail_id`),
  KEY `ioa_detail_status_idx` (`bill_detail_id`, `status`, `id`),
  KEY `ioa_request_status_idx` (`request_id`, `status`, `id`),
  CONSTRAINT `ioa_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `invoice_order_claims` (
  `bill_detail_id` bigint unsigned NOT NULL,
  `request_id` bigint unsigned NOT NULL,
  `allocation_id` bigint unsigned NOT NULL,
  `status` enum('reserved','invoiced') NOT NULL DEFAULT 'reserved',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`bill_detail_id`),
  UNIQUE KEY `iocla_allocation_uq` (`allocation_id`),
  KEY `iocla_request_status_idx` (`request_id`, `status`, `bill_detail_id`),
  CONSTRAINT `iocla_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE,
  CONSTRAINT `iocla_allocation_fk`
    FOREIGN KEY (`allocation_id`) REFERENCES `invoice_order_allocations` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
