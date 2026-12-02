-- 退款任务取消待确认，按匹配票据直接进入审核；增加无需红冲、已完成和逐票据驳回状态。
-- 驳回结果保留完整审计快照，但不再永久阻止同一票据之后重新提交退款。

ALTER TABLE `invoice_refund_tasks`
  MODIFY COLUMN `status`
    enum('queued','pending_confirmation','pending_review','partially_red_flushed','red_flushed','no_refund_needed','completed','match_failed')
    NOT NULL DEFAULT 'queued';

UPDATE `invoice_refund_tasks`
SET `status` = 'no_refund_needed'
WHERE `status` = 'match_failed' AND `failure_code` = 'ORDER_NOT_FOUND';

UPDATE `invoice_refund_tasks`
SET `status` = 'pending_review'
WHERE `status` = 'partially_red_flushed';

UPDATE `invoice_refund_tasks`
SET `status` = 'completed'
WHERE `status` = 'red_flushed';

ALTER TABLE `invoice_refund_tasks`
  MODIFY COLUMN `status`
    enum('queued','pending_review','no_refund_needed','completed','match_failed')
    NOT NULL DEFAULT 'queued';

ALTER TABLE `invoice_refund_results`
  MODIFY COLUMN `status` enum('pending_review','red_flushed','rejected') NOT NULL DEFAULT 'pending_review';

ALTER TABLE `invoice_refund_task_operations`
  MODIFY COLUMN `action` enum('submitted','confirmed','matched','approved','rejected') NOT NULL;

DROP PROCEDURE IF EXISTS `upgrade_refund_review_indexes`;
DELIMITER //
CREATE PROCEDURE `upgrade_refund_review_indexes`()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_results'
      AND index_name = 'irfr_invoice_request_idx'
  ) THEN
    ALTER TABLE `invoice_refund_results`
      ADD INDEX `irfr_invoice_request_idx` (`invoice_request_id`, `status`, `id`);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_results'
      AND index_name = 'irfr_invoice_request_uq'
  ) THEN
    ALTER TABLE `invoice_refund_results` DROP INDEX `irfr_invoice_request_uq`;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_orders'
      AND index_name = 'irfo_identity_idx'
  ) THEN
    ALTER TABLE `invoice_refund_orders`
      ADD INDEX `irfo_identity_idx` (`source_type`, `bill_detail_id`, `id`);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_orders'
      AND index_name = 'irfo_identity_uq'
  ) THEN
    ALTER TABLE `invoice_refund_orders` DROP INDEX `irfo_identity_uq`;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_orders'
      AND index_name = 'irfo_allocation_idx'
  ) THEN
    ALTER TABLE `invoice_refund_orders`
      ADD INDEX `irfo_allocation_idx` (`original_allocation_id`, `id`);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.statistics
    WHERE table_schema = DATABASE() AND table_name = 'invoice_refund_orders'
      AND index_name = 'irfo_allocation_uq'
  ) THEN
    ALTER TABLE `invoice_refund_orders` DROP INDEX `irfo_allocation_uq`;
  END IF;
END//
DELIMITER ;

CALL `upgrade_refund_review_indexes`();
DROP PROCEDURE `upgrade_refund_review_indexes`;
