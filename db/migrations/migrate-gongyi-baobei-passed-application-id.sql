-- Review historical conflicts before applying the unique index.
SELECT MIN(application_id) AS application_id, COUNT(*) AS successful_uploads,
       GROUP_CONCAT(id ORDER BY id) AS upload_ids
FROM gongyi_baobei_invoice_uploads
WHERE status = 'passed' AND application_id IS NOT NULL
GROUP BY SHA2(application_id, 256)
HAVING COUNT(*) > 1;

ALTER TABLE gongyi_baobei_invoice_uploads
  ADD COLUMN passed_application_hash BINARY(32) GENERATED ALWAYS AS
    (CASE WHEN status = 'passed' THEN UNHEX(SHA2(application_id, 256)) END) STORED,
  ADD UNIQUE KEY uq_gongyi_passed_application (passed_application_hash);
