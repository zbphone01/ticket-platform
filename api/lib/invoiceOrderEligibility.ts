import { toCents } from "./invoiceAmounts.ts";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
} from "./invoiceOrderRetention.ts";

export type InvoiceOrderFact = {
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

const TENCENTPAY_INVOICE_RULE_IDS = new Set([18, 20, 21, 22, 23, 25, 26, 35]);

function isSupportedInvoiceOrderRule(fact: InvoiceOrderFact) {
  if (String(fact.ruleName || "").trim() === "支付宝") return true;
  return TENCENTPAY_INVOICE_RULE_IDS.has(Number(fact.ruleId || 0));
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
  if (!isSupportedInvoiceOrderRule(fact)) {
    return excluded("ORDER_RULE_UNSUPPORTED", "当前只支持支付宝或指定财付通规则的订单开票");
  }
  if (String(fact.detailPackageType || "").trim() !== "T+1") {
    return excluded("ORDER_PACKAGE_TYPE_UNSUPPORTED", "当前只支持 T+1 订单开票");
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
