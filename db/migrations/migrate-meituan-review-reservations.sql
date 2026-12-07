-- Pause Meituan uploads, review, and recognition writes before running.
-- Run after migrate-meituan-issued-invoices.sql, without the mysql --force option.
CREATE TEMPORARY TABLE meituan_pending_lines AS
SELECT r.id AS request_id, u.invoice_year AS recognition_year,
  line.invoice_id COLLATE utf8mb4_0900_bin AS invoice_id,
  line.position,
  IF(line.submitted_shares IS NULL, line.amount, NULL) AS full_amount,
  COALESCE(line.submitted_shares, line.original_shares) AS shares
FROM invoice_requests AS r
JOIN meituan_invoice_uploads AS u ON u.invoice_request_id = r.id
JOIN JSON_TABLE(u.details, '$[*]' COLUMNS (
  position FOR ORDINALITY,
  invoice_id VARCHAR(255) CHARACTER SET utf8mb4 PATH '$.invoiceId' ERROR ON ERROR,
  amount DECIMAL(18,2) PATH '$.amount' ERROR ON ERROR,
  submitted_shares JSON PATH '$.submittedShares',
  original_shares JSON PATH '$.shares',
  excluded VARCHAR(5) PATH '$.excluded',
  reason VARCHAR(255) PATH '$.reason'
)) AS line
WHERE r.invoice_method = 'meituan' AND r.status = 'pending_review'
  AND COALESCE(line.excluded, 'false') = 'false' AND COALESCE(line.reason, '') = '';

CREATE TEMPORARY TABLE meituan_pending_store_totals AS
SELECT line.recognition_year, share.merchant_id, SUM(share.amount) AS amount
FROM meituan_pending_lines AS line
JOIN JSON_TABLE(line.shares, '$[*]' COLUMNS (
  merchant_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin PATH '$.storeId' ERROR ON ERROR,
  amount DECIMAL(18,2) PATH '$.amount' ERROR ON ERROR
)) AS share
GROUP BY line.recognition_year, share.merchant_id;

CREATE TEMPORARY TABLE meituan_pending_claims AS
SELECT line.request_id, line.recognition_year, line.invoice_id, line.position, line.full_amount,
  COUNT(share.amount) AS share_count, MIN(share.amount) AS min_share, SUM(share.amount) AS amount
FROM meituan_pending_lines AS line
LEFT JOIN JSON_TABLE(line.shares, '$[*]' COLUMNS (
  amount DECIMAL(18,2) PATH '$.amount' ERROR ON ERROR
)) AS share ON TRUE
GROUP BY line.request_id, line.recognition_year, line.invoice_id, line.position, line.full_amount;

CREATE TEMPORARY TABLE meituan_reservation_conflicts (
  reason VARCHAR(40) NOT NULL,
  reference_id VARCHAR(512)
);
INSERT INTO meituan_reservation_conflicts
SELECT 'duplicate_invoice_id' AS reason, invoice_id AS reference_id
FROM meituan_pending_claims GROUP BY invoice_id HAVING COUNT(*) > 1;
INSERT INTO meituan_reservation_conflicts
SELECT 'already_invoiced', pending.invoice_id
FROM meituan_pending_claims AS pending
JOIN meituan_issued_invoices AS issued ON issued.invoice_id = pending.invoice_id;
INSERT INTO meituan_reservation_conflicts
SELECT 'invalid_invoice', CAST(request_id AS CHAR)
FROM meituan_pending_claims
WHERE recognition_year IS NULL OR invoice_id IS NULL OR invoice_id = ''
  OR share_count = 0 OR min_share <= 0 OR (full_amount IS NOT NULL AND full_amount <> amount);
INSERT INTO meituan_reservation_conflicts
SELECT 'invalid_request_amount', CAST(r.id AS CHAR)
FROM invoice_requests AS r
LEFT JOIN (
  SELECT request_id, SUM(amount) AS amount FROM meituan_pending_claims GROUP BY request_id
) AS pending ON pending.request_id = r.id
WHERE r.invoice_method = 'meituan' AND r.status = 'pending_review'
  AND (pending.amount IS NULL OR pending.amount <> r.requested_amount);
INSERT INTO meituan_reservation_conflicts
SELECT 'insufficient_store_balance', CONCAT(pending.recognition_year, '/', pending.merchant_id)
FROM meituan_pending_store_totals AS pending
LEFT JOIN meituan_invoice_summaries AS summary
  ON summary.recognition_year = pending.recognition_year AND summary.merchant_id = pending.merchant_id
WHERE summary.merchant_id IS NULL OR summary.income - summary.invoiced_amount < pending.amount;

SELECT reason, reference_id FROM meituan_reservation_conflicts;
CREATE TEMPORARY TABLE meituan_reservation_migration_guard (
  conflict_count BIGINT NOT NULL,
  CONSTRAINT meituan_no_pending_conflicts CHECK (conflict_count = 0)
);
INSERT INTO meituan_reservation_migration_guard SELECT COUNT(*) FROM meituan_reservation_conflicts;

ALTER TABLE meituan_issued_invoices
  MODIFY invoiced_at TIMESTAMP NULL DEFAULT NULL,
  ADD COLUMN status ENUM('invoiced', 'pending_review') NOT NULL DEFAULT 'invoiced';
ALTER TABLE meituan_invoice_summaries
  ADD COLUMN pending_review_amount DECIMAL(20,2) NOT NULL DEFAULT 0.00;

START TRANSACTION;
INSERT INTO meituan_issued_invoices (invoice_id, invoice_request_id, invoice_amount, status)
SELECT invoice_id, request_id, amount, 'pending_review' FROM meituan_pending_claims;
UPDATE meituan_invoice_summaries AS summary
JOIN meituan_pending_store_totals AS pending
  ON summary.recognition_year = pending.recognition_year AND summary.merchant_id = pending.merchant_id
SET summary.pending_review_amount = pending.amount;
COMMIT;
