function normalizeIsoDate(value: string | null | undefined) {
  const date = value?.match(/^(\d{4})-(\d{2})-(\d{2})/)?.[0];
  if (!date) return null;

  const [year, month, day] = date.split("-").map(Number);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > lastDayOfMonth) return null;

  return date;
}

export function formatOrderDonationDateRange(
  billDates: readonly (string | null | undefined)[],
) {
  const dates = Array.from(new Set(
    billDates.map(normalizeIsoDate).filter((date): date is string => Boolean(date)),
  )).sort();

  if (dates.length === 0) return "-";
  if (dates.length === 1) return dates[0];
  return `${dates[0]}至${dates[dates.length - 1]}`;
}
