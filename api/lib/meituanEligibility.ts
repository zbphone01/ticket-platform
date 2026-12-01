import type { MeituanInvoiceLine } from "../../db/schema";

export function cents(value: string) {
  return BigInt(value.replace(".", ""));
}

export function decimal(value: bigint) {
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, "0")}`;
}

// Only consume the local planning balance when every store on the invoice qualifies.
export function classify(lines: MeituanInvoiceLine[], balances: Map<string, bigint>) {
  for (const line of lines) {
    if (line.excluded) continue;
    const shares = line.shares ?? [];
    let reason = "";
    if (!shares.length || shares.some(s => !s.storeId)) reason = "缺少门店ID";
    else if (cents(line.amount) <= 0n || shares.some(s => cents(s.amount) <= 0n)) reason = "开票金额必须大于零";
    else if (shares.reduce((sum, s) => sum + cents(s.amount), 0n) !== cents(line.amount)) reason = "门店分摊与申请金额不一致";
    else {
      for (const share of shares) {
        const available = balances.get(share.storeId);
        if (available === undefined || available < cents(share.amount)) {
          reason = available === undefined ? "没有该门店认账收入" : `余额不足（${decimal(available)}）`;
          break;
        }
      }
    }
    line.reason = reason;
    if (!reason) for (const share of shares) {
      balances.set(share.storeId, balances.get(share.storeId)! - cents(share.amount));
    }
  }
}
