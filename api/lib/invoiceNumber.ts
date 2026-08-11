const BUSINESS_TIME_ZONE = "Asia/Shanghai";

export function formatSimulatedInvoiceNo(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const orderedParts: Intl.DateTimeFormatPartTypes[] = [
    "year",
    "month",
    "day",
    "hour",
    "minute",
    "second",
  ];
  return orderedParts
    .map((part) => values.get(part) || "")
    .join("");
}
