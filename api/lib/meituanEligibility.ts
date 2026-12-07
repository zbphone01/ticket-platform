import type { MeituanInvoiceLine } from "../../db/schema";

export function cents(value: string) {
  return BigInt(value.replace(".", ""));
}

export function decimal(value: bigint) {
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${magnitude / 100n}.${String(magnitude % 100n).padStart(2, "0")}`;
}

export function planPartialShares(lines: MeituanInvoiceLine[], balances: Map<string, bigint>) {
  const allocations = new Map<string, NonNullable<MeituanInvoiceLine["shares"]>>();
  for (const line of lines) {
    delete line.availableAmount;
    const shares = line.shares ?? [];
    if (line.reason !== "没有该门店认账收入" && !line.reason?.startsWith("余额不足")) continue;
    if (!shares.some(share => balances.has(share.storeId))) {
      line.reason = "该门店没有认账收入";
      continue;
    }

    const partialShares = [];
    let total = 0n;
    for (const share of shares) {
      const available = balances.get(share.storeId) ?? 0n;
      const requested = cents(share.amount);
      const amount = available < requested ? available : requested;
      if (amount <= 0n) continue;
      balances.set(share.storeId, available - amount);
      partialShares.push({ storeId: share.storeId, amount: decimal(amount) });
      total += amount;
    }
    if (total > 0n) {
      line.availableAmount = decimal(total);
      allocations.set(line.invoiceId, partialShares);
    } else {
      line.reason = "无可开票额";
    }
  }
  return allocations;
}

// 只有整张发票通过校验，才从各门店的试算余额中扣除分摊金额。
export function classify(lines: MeituanInvoiceLine[], balances: Map<string, bigint>, claims?: ReadonlyMap<string, string>) {
  for (const line of lines) {
    if (line.excluded) continue;
    const shares = line.shares ?? [];
    let reason = "";
    const claim = claims?.get(line.invoiceId);
    if (claim) reason = claim === "invoiced" ? "美团ID已开票" : "美团ID已占用";
    else if (!shares.length || shares.some(s => !s.storeId)) reason = "缺少门店ID";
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
