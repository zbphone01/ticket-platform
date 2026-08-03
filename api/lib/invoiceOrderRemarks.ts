function stripCodePrefix(value: string) {
  const text = value.trim();
  return text.replace(/^(?:FP_?\d+|PP\d+|PM\d+)[_-]/i, "").trim() || text;
}
export function formatInvoiceOrderPlatformProject(value: string | null | undefined) {
  const text = String(value || "").trim();
  if (!text) return "";
  return text
    .split(/\s+\/\s+/)
    .map(stripCodePrefix)
    .filter(Boolean)
    .join(" / ");
}
