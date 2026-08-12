export const DASHBOARD_METRICS_SQL = `SELECT
  (SELECT COUNT(*)
   FROM invoice_requests
   WHERE status = 'invoice_success'
     AND invoiced_at >= ?
     AND invoiced_at < ?) AS issuedCount,
  (SELECT COUNT(DISTINCT refund.invoice_request_id)
   FROM invoice_refund_requests refund
   INNER JOIN invoice_requests invoice ON invoice.id = refund.invoice_request_id
   WHERE refund.status = 'red_flushed'
     AND refund.red_flushed_at >= ?
     AND refund.red_flushed_at < ?) AS redFlushedCount,
  (SELECT COUNT(*)
   FROM invoice_requests
   WHERE status = 'pending_review') AS pendingReviewCount`;

export function getShanghaiYearBounds(year: number) {
  return {
    start: `${year}-01-01 00:00:00`,
    end: `${year + 1}-01-01 00:00:00`,
  };
}

export function getShanghaiYearDateBounds(year: number) {
  return {
    start: `${year}-01-01`,
    end: `${year + 1}-01-01`,
  };
}
