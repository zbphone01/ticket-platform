export function getRecognizedInvoiceProjectionArchiveTable(partitionDate: string) {
  const normalized = String(partitionDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new Error("票据窄表归档日期格式异常");
  }
  return `recognized_invoice_orders_archive_${normalized.slice(0, 7).replace("-", "")}`;
}
