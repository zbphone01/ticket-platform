ALTER TABLE invoice_requests MODIFY COLUMN status ENUM(
  'queued','matching','waiting_recognition','pending_confirmation','pending_review',
  'invoicing','invoice_success','match_failed','cancelled','cannot_invoice'
) NOT NULL DEFAULT 'queued';

START TRANSACTION;
SELECT id FROM invoice_requests
WHERE invoice_method = 'bank_flow' AND status = 'match_failed' AND failure_code = 'FLOW_DETAIL_RECOGNITION'
FOR UPDATE;

INSERT INTO invoice_status_events (request_id, from_status, to_status, reason)
SELECT id, status, 'cannot_invoice', failure_message FROM invoice_requests
WHERE invoice_method = 'bank_flow' AND status = 'match_failed' AND failure_code = 'FLOW_DETAIL_RECOGNITION';

UPDATE invoice_requests SET status = 'cannot_invoice'
WHERE invoice_method = 'bank_flow' AND status = 'match_failed' AND failure_code = 'FLOW_DETAIL_RECOGNITION';
COMMIT;
