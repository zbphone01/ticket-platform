CREATE TABLE IF NOT EXISTS meituan_issued_invoices (
  invoice_id VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  invoice_request_id BIGINT UNSIGNED NOT NULL,
  invoice_amount DECIMAL(18,2) NOT NULL,
  invoiced_at TIMESTAMP NOT NULL,
  PRIMARY KEY (invoice_id),
  CONSTRAINT meituan_issued_request_fk FOREIGN KEY (invoice_request_id) REFERENCES invoice_requests(id)
) ENGINE=InnoDB;

DROP TEMPORARY TABLE IF EXISTS meituan_issued_backfill;
CREATE TEMPORARY TABLE meituan_issued_backfill AS
SELECT
  line.invoice_id COLLATE utf8mb4_0900_bin AS invoice_id,
  r.id AS invoice_request_id,
  COALESCE((
    SELECT SUM(share.amount)
    FROM JSON_TABLE(line.submitted_shares, '$[*]' COLUMNS (
      amount DECIMAL(18,2) PATH '$.amount' ERROR ON ERROR
    )) AS share
  ), line.amount) AS invoice_amount,
  r.invoiced_at,
  line.position
FROM invoice_requests AS r
JOIN meituan_invoice_uploads AS u ON u.invoice_request_id = r.id
JOIN JSON_TABLE(u.details, '$[*]' COLUMNS (
  position FOR ORDINALITY,
  invoice_id VARCHAR(255) CHARACTER SET utf8mb4 PATH '$.invoiceId' ERROR ON ERROR,
  amount DECIMAL(18,2) PATH '$.amount' ERROR ON ERROR,
  submitted_shares JSON PATH '$.submittedShares',
  excluded VARCHAR(5) PATH '$.excluded',
  reason VARCHAR(255) PATH '$.reason'
)) AS line
WHERE r.invoice_method = 'meituan'
  AND r.status = 'invoice_success'
  AND r.invoiced_at IS NOT NULL
  AND line.invoice_id <> ''
  AND COALESCE(line.excluded, 'false') = 'false'
  AND COALESCE(line.reason, '') = '';

SELECT invoice_id, COUNT(*) AS historical_issue_count
FROM meituan_issued_backfill
GROUP BY invoice_id
HAVING COUNT(*) > 1
ORDER BY invoice_id;

INSERT INTO meituan_issued_invoices (invoice_id, invoice_request_id, invoice_amount, invoiced_at)
SELECT ranked.invoice_id, ranked.invoice_request_id, ranked.invoice_amount, ranked.invoiced_at
FROM (
  SELECT history.*,
    ROW_NUMBER() OVER (PARTITION BY invoice_id ORDER BY invoiced_at, invoice_request_id, position) AS issue_order
  FROM meituan_issued_backfill AS history
  WHERE invoice_amount > 0
) AS ranked
LEFT JOIN meituan_issued_invoices AS recorded ON recorded.invoice_id = ranked.invoice_id
WHERE ranked.issue_order = 1 AND recorded.invoice_id IS NULL;

DROP TEMPORARY TABLE meituan_issued_backfill;
