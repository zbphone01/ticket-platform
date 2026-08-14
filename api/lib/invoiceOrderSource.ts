export type InvoiceOrderSourceType = "recognition_order" | "invoice_only";

export const RECOGNITION_ORDER_SOURCE: InvoiceOrderSourceType = "recognition_order";
export const INVOICE_ONLY_ORDER_SOURCE: InvoiceOrderSourceType = "invoice_only";
export const INVOICE_ONLY_ORDER_DETAIL_TABLE = "invoice_only_order_details";

export function getInvoiceOrderSourceType(sourceTable: string): InvoiceOrderSourceType {
  return sourceTable === INVOICE_ONLY_ORDER_DETAIL_TABLE
    ? INVOICE_ONLY_ORDER_SOURCE
    : RECOGNITION_ORDER_SOURCE;
}

export function invoiceOrderDetailKey(
  sourceType: InvoiceOrderSourceType,
  billDetailId: string | number,
) {
  return `${sourceType}:${Number(billDetailId)}`;
}
