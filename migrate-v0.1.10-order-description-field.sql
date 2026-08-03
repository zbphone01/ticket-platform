-- v0.1.10: 订单候选和分配记录保存认账关键字来源字段名，供确认页与审核页准确展示。
-- 本迁移只修改票据业务小表，不扫描或修改共享订单事实表 bill_details 及其归档表。

SET @candidate_description_field_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_order_candidates'
    AND COLUMN_NAME = 'description_field_name'
);

SET @add_candidate_description_field_sql = IF(
  @candidate_description_field_exists = 0,
  'ALTER TABLE `invoice_order_candidates` ADD COLUMN `description_field_name` varchar(100) NULL AFTER `description`',
  'SELECT 1'
);

PREPARE add_candidate_description_field_statement FROM @add_candidate_description_field_sql;
EXECUTE add_candidate_description_field_statement;
DEALLOCATE PREPARE add_candidate_description_field_statement;

SET @allocation_description_field_exists = (
  SELECT COUNT(*)
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_order_allocations'
    AND COLUMN_NAME = 'description_field_name'
);

SET @add_allocation_description_field_sql = IF(
  @allocation_description_field_exists = 0,
  'ALTER TABLE `invoice_order_allocations` ADD COLUMN `description_field_name` varchar(100) NULL AFTER `description`',
  'SELECT 1'
);

PREPARE add_allocation_description_field_statement FROM @add_allocation_description_field_sql;
EXECUTE add_allocation_description_field_statement;
DEALLOCATE PREPARE add_allocation_description_field_statement;

-- 能直接关联现行规则条件的历史候选先回填；规则条件已经重建的记录保留 NULL，
-- 由详情接口只读原始字段并在值唯一时还原，无法唯一判断时显示“认账关键字”。
UPDATE `invoice_order_candidates` candidate
INNER JOIN `rule_items` item ON item.id = candidate.rule_item_id
SET candidate.description_field_name = item.keyword_field
WHERE candidate.description_field_name IS NULL
  AND item.keyword_field IS NOT NULL
  AND TRIM(item.keyword_field) <> '';

UPDATE `invoice_order_allocations` allocation
INNER JOIN `invoice_order_candidates` candidate
  ON candidate.request_id = allocation.request_id
 AND candidate.bill_detail_id = allocation.bill_detail_id
SET allocation.description_field_name = candidate.description_field_name
WHERE allocation.description_field_name IS NULL
  AND candidate.description_field_name IS NOT NULL
  AND TRIM(candidate.description_field_name) <> '';
