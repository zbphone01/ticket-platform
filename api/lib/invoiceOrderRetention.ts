const INVOICE_ORDER_RETENTION_YEARS = 2;
const BUSINESS_TIME_ZONE = "Asia/Shanghai";

function businessDateParts(now: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
  };
}

function daysInUtcMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

export function getInvoiceOrderRetentionCutoffDate(now = new Date()) {
  const current = businessDateParts(now);
  const cutoffYear = current.year - INVOICE_ORDER_RETENTION_YEARS;
  const cutoffDay = Math.min(current.day, daysInUtcMonth(cutoffYear, current.month));
  return `${cutoffYear}-${pad2(current.month)}-${pad2(cutoffDay)}`;
}

export function isInvoiceOrderPartitionRetained(
  partitionDate: unknown,
  cutoffDate = getInvoiceOrderRetentionCutoffDate(),
) {
  const normalized = String(partitionDate ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) && normalized >= cutoffDate;
}

export function getMonthlyArchiveTableMonth(tableName: string) {
  const match = /^(?:recognized_invoice_orders|bill_details)_archive_(\d{6})$/.exec(tableName);
  return match?.[1] ?? null;
}

export function isMonthlyArchiveTableRetained(tableName: string, cutoffDate: string) {
  const tableMonth = getMonthlyArchiveTableMonth(tableName);
  return Boolean(tableMonth && tableMonth >= cutoffDate.slice(0, 7).replace("-", ""));
}

export function isMonthlyArchiveTableFullyExpired(tableName: string, cutoffDate: string) {
  const tableMonth = getMonthlyArchiveTableMonth(tableName);
  return Boolean(tableMonth && tableMonth < cutoffDate.slice(0, 7).replace("-", ""));
}
