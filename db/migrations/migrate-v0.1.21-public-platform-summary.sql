-- 公益平台年度收入与开票汇总。
-- 本迁移只新增票据侧开票平台分配表，并回填能够唯一定位公益平台的历史成功开票；
-- 不修改认账平台的公益平台、平台项目或入账结果。

CREATE TABLE IF NOT EXISTS `invoice_platform_allocations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `request_id` bigint unsigned NOT NULL,
  `platform_id` varchar(20) NOT NULL,
  `platform_name_snapshot` varchar(200) NOT NULL,
  `invoiced_amount` decimal(18,2) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ipa_request_platform_uq` (`request_id`, `platform_id`),
  KEY `ipa_platform_request_idx` (`platform_id`, `request_id`),
  CONSTRAINT `ipa_request_fk`
    FOREIGN KEY (`request_id`) REFERENCES `invoice_requests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 流水开票：只有关联入账结果能够唯一归属一个公益平台时才自动回填整票金额。
INSERT INTO `invoice_platform_allocations`
  (`request_id`, `platform_id`, `platform_name_snapshot`, `invoiced_amount`)
SELECT
  unique_request.request_id,
  unique_request.platform_id,
  platform.name,
  unique_request.invoice_amount
FROM (
  SELECT
    request.id AS request_id,
    MIN(project.platform_id) AS platform_id,
    request.invoice_amount
  FROM invoice_requests request
  INNER JOIN invoice_flow_allocations flow_allocation
    ON flow_allocation.request_id = request.id
   AND flow_allocation.status = 'invoiced'
  INNER JOIN match_results result
    ON result.bank_flow_id = flow_allocation.bank_flow_id
  INNER JOIN projects project
    ON project.level = 3
   AND project.code = SUBSTRING_INDEX(
     SUBSTRING_INDEX(
       COALESCE(
         NULLIF(TRIM(result.platform_project_display_name), ''),
         NULLIF(TRIM(result.platform_project_name), '')
       ),
       ' / ', -1
     ),
     '_', 1
   )
  WHERE request.status = 'invoice_success'
    AND request.invoice_method = 'bank_flow'
  GROUP BY request.id, request.invoice_amount
  HAVING COUNT(DISTINCT project.platform_id) = 1
) unique_request
INNER JOIN fundraising_platforms platform
  ON platform.platform_id = unique_request.platform_id
ON DUPLICATE KEY UPDATE
  `platform_name_snapshot` = VALUES(`platform_name_snapshot`),
  `invoiced_amount` = VALUES(`invoiced_amount`);

-- 订单开票：历史已选候选能够唯一定位一个公益平台时回填整票金额。
-- 拆分父明细或多平台历史票据不作猜测，继续保留为未归属历史数据。
INSERT INTO `invoice_platform_allocations`
  (`request_id`, `platform_id`, `platform_name_snapshot`, `invoiced_amount`)
SELECT
  unique_request.request_id,
  unique_request.platform_id,
  platform.name,
  unique_request.invoice_amount
FROM (
  SELECT
    request.id AS request_id,
    MIN(project.platform_id) AS platform_id,
    request.invoice_amount
  FROM invoice_requests request
  INNER JOIN invoice_order_candidates candidate
    ON candidate.request_id = request.id
   AND candidate.is_selected = 1
  INNER JOIN match_results result
    ON result.id = candidate.match_result_id
  INNER JOIN projects project
    ON project.level = 3
   AND project.code = SUBSTRING_INDEX(
     SUBSTRING_INDEX(
       COALESCE(
         NULLIF(TRIM(result.platform_project_display_name), ''),
         NULLIF(TRIM(result.platform_project_name), '')
       ),
       ' / ', -1
     ),
     '_', 1
   )
  WHERE request.status = 'invoice_success'
    AND request.invoice_method = 'order'
  GROUP BY request.id, request.invoice_amount
  HAVING COUNT(DISTINCT project.platform_id) = 1
) unique_request
INNER JOIN fundraising_platforms platform
  ON platform.platform_id = unique_request.platform_id
ON DUPLICATE KEY UPDATE
  `platform_name_snapshot` = VALUES(`platform_name_snapshot`),
  `invoiced_amount` = VALUES(`invoiced_amount`);
