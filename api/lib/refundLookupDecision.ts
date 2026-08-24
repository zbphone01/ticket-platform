export function isRefundInvoiceClaimTable(tableName: string) {
  return tableName === "invoice_order_claims"
    || /^invoice_order_claims_archive_\d{6}$/.test(tableName);
}

export function classifyRefundLookupCandidates(totalCount: number, availableCount: number) {
  if (totalCount === 0) return "not_found" as const;
  if (availableCount === 0) return "unavailable" as const;
  if (availableCount === 1) return "matched" as const;
  return "ambiguous" as const;
}

export function collectAvailableRefundMatches<T extends { key: string; existingRefundResultId: number | null }>(
  outcomes: Array<{ inputOrderNo: string; candidates: T[] }>,
) {
  const selectedByIdentity = new Map<string, { candidate: T; inputOrderNos: string[] }>();
  for (const outcome of outcomes) {
    for (const candidate of outcome.candidates) {
      if (candidate.existingRefundResultId) continue;
      const existing = selectedByIdentity.get(candidate.key);
      if (existing) existing.inputOrderNos.push(outcome.inputOrderNo);
      else selectedByIdentity.set(candidate.key, { candidate, inputOrderNos: [outcome.inputOrderNo] });
    }
  }
  return Array.from(selectedByIdentity.values()).map((item) => ({
    ...item,
    inputOrderNos: Array.from(new Set(item.inputOrderNos)),
  }));
}

export function refundTaskStatusAfterDecisions(pendingCount: number) {
  return pendingCount > 0 ? "pending_review" as const : "completed" as const;
}

export function planRefundClaimActions(allocationKeys: string[], refundKeys: string[]) {
  const allocationSet = new Set(allocationKeys);
  const refundSet = new Set(refundKeys);
  if (allocationSet.size !== allocationKeys.length) throw new Error("原票据存在重复订单分配");
  if (refundSet.size === 0) throw new Error("退款结果没有实际退款订单");
  if (refundKeys.some((key) => !allocationSet.has(key))) throw new Error("退款订单不属于原票据");
  return allocationKeys.map((key) => ({
    key,
    action: refundSet.has(key) ? "refunded" as const : "released" as const,
  }));
}
