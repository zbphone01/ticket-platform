export function isRefundInvoiceClaimTable(tableName: string) {
  return tableName === "invoice_order_claims"
    || /^invoice_order_claims_archive_\d{6}$/.test(tableName);
}

export function resolveRefundLookupTarget(values: number[]) {
  const requestIds = Array.from(new Set(values.filter((value) => Number.isInteger(value) && value > 0)));
  if (requestIds.length === 0) return { status: "not_found" as const, requestId: null };
  if (requestIds.length > 1) return { status: "ambiguous" as const, requestId: null };
  return { status: "matched" as const, requestId: requestIds[0] };
}
