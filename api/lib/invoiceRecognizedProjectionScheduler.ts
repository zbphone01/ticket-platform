export const INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS = 60_000;
export const INVOICE_PROJECTION_MIN_SCHEDULE_DELAY_MS = 25;

export function normalizeProjectionPollDelayMs(delayMs: string | number | null | undefined) {
  if (delayMs === null || delayMs === undefined) {
    return INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS;
  }
  return Math.min(
    INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS,
    Math.max(INVOICE_PROJECTION_MIN_SCHEDULE_DELAY_MS, Math.ceil(Number(delayMs) || 0)),
  );
}
