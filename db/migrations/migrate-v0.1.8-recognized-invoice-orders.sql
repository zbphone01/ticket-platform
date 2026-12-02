-- v0.1.8: 已认账订单窄表。四类订单号不建立查询索引，查询按认账优先锁低优先级分段扫描。
-- 可在共享认账库执行；配置独立 TICKET_DATABASE_URL 时，应在票据数据库执行本迁移。
-- 旧 invoice_order_identifiers 本迁移不删除，保留回滚能力。

CREATE TABLE IF NOT EXISTS `recognized_invoice_orders` (
  `partition_date` date NOT NULL,
  `bill_detail_id` bigint unsigned NOT NULL,
  `order_file_id` bigint unsigned NOT NULL,
  `primary_order_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `financial_flow_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `business_flow_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `merchant_order_no` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  `source_generation` bigint unsigned NOT NULL,
  PRIMARY KEY (`partition_date`, `bill_detail_id`),
  KEY `rio_order_file_idx` (`order_file_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
