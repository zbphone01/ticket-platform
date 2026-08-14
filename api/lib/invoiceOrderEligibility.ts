import { toCents } from "./invoiceAmounts.ts";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
} from "./invoiceOrderRetention.ts";
import type { InvoiceOrderSourceType } from "./invoiceOrderSource.ts";

export type InvoiceOrderFact = {
  sourceType?: InvoiceOrderSourceType;
  partitionDate: string | null;
  ruleId: string | number | null;
  ruleName: string | null;
  detailPackageType: string | null;
  totalAmount: string | number | null;
  refundAmount: string | number | null;
  matchResultId: string | number | null;
  operationStatus: string | null;
  lifecycleStatus: string | null;
  splitChildCount?: string | number | null;
  splitRecognizedChildCount?: string | number | null;
};

export type InvoiceOrderEligibility = {
  isEligible: boolean;
  amountCents: number;
  exclusionCode: string | null;
  exclusionMessage: string | null;
};

function excluded(code: string, message: string): InvoiceOrderEligibility {
  return { isEligible: false, amountCents: 0, exclusionCode: code, exclusionMessage: message };
}

export function evaluateInvoiceOrder(
  fact: InvoiceOrderFact,
  options: { now?: Date } = {},
): InvoiceOrderEligibility {
  if (!isInvoiceOrderPartitionRetained(
    fact.partitionDate,
    getInvoiceOrderRetentionCutoffDate(options.now),
  )) {
    return excluded("ORDER_RETENTION_EXPIRED", "订单归属日期已超过最近 24 个月开票范围");
  }
  if (String(fact.lifecycleStatus || "normal") === "unmatched_package") {
    return excluded("ORDER_NOT_READY", "订单明细尚未完成归属日期确认");
  }

  const amountCents = toCents(fact.totalAmount);
  const refundCents = Math.abs(toCents(fact.refundAmount));
  if (refundCents > 0 || amountCents < 0) {
    return excluded("ORDER_REFUND", "该明细为退款记录，不能直接申请开票");
  }
  if (amountCents <= 0) {
    return excluded("ORDER_AMOUNT_INVALID", "订单可开票金额必须大于 0");
  }

  if (fact.sourceType === "invoice_only") {
    return { isEligible: true, amountCents, exclusionCode: null, exclusionMessage: null };
  }

  const operationStatus = String(fact.operationStatus || "active");
  if (operationStatus === "split_replaced") {
    const childCount = Number(fact.splitChildCount || 0);
    const recognizedChildCount = Number(fact.splitRecognizedChildCount || 0);
    if (childCount <= 0 || recognizedChildCount !== childCount) {
      return excluded("ORDER_NOT_RECOGNIZED", "订单的明细分账尚未全部完成认账");
    }
    return { isEligible: true, amountCents, exclusionCode: null, exclusionMessage: null };
  }

  if (operationStatus !== "active" && operationStatus !== "transferred") {
    return excluded("ORDER_NOT_AVAILABLE", "订单明细已忽略或已被其他业务操作替代");
  }
  if (!Number(fact.matchResultId || 0)) {
    return excluded("ORDER_NOT_RECOGNIZED", "订单尚未完成认账");
  }
  return { isEligible: true, amountCents, exclusionCode: null, exclusionMessage: null };
}
