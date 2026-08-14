import {
  invoiceOrderDetailKey,
  type InvoiceOrderSourceType,
} from "./invoiceOrderSource.ts";

export type InvoiceOrderSelection = {
  inputOrderNo: string;
  sourceType: InvoiceOrderSourceType;
  billDetailId: number;
};

type InvoiceOrderInput = {
  id: string | number;
  inputOrderNo: string;
};

type InvoiceOrderCandidate = {
  requestInputId: string | number;
  sourceType: InvoiceOrderSourceType;
  billDetailId: string | number;
  isEligible: boolean | number;
};

export class InvoiceOrderSelectionValidationError extends Error {}

export function validateInvoiceOrderSelections<T extends InvoiceOrderCandidate>(
  selections: InvoiceOrderSelection[],
  inputs: InvoiceOrderInput[],
  candidates: T[],
) {
  const normalizedSelections = Array.from(new Map(selections.map((selection) => {
    const normalized = {
      inputOrderNo: String(selection.inputOrderNo || "").trim(),
      sourceType: selection.sourceType,
      billDetailId: Number(selection.billDetailId),
    };
    return [JSON.stringify([
      normalized.inputOrderNo,
      normalized.sourceType,
      normalized.billDetailId,
    ]), normalized];
  })).values());
  const inputByOrderNo = new Map(inputs.map((input) => [input.inputOrderNo, input]));
  const selectedInputOrderNos = new Set(normalizedSelections.map((selection) => selection.inputOrderNo));
  const candidateByInputId = new Map<number, Map<string, T>>();
  for (const candidate of candidates) {
    const inputId = Number(candidate.requestInputId);
    const candidatesByDetailId = candidateByInputId.get(inputId) ?? new Map<string, T>();
    candidatesByDetailId.set(invoiceOrderDetailKey(candidate.sourceType, candidate.billDetailId), candidate);
    candidateByInputId.set(inputId, candidatesByDetailId);
  }

  const selectableInputs = inputs.filter((input) => Array.from(
    candidateByInputId.get(Number(input.id))?.values() ?? [],
  ).some((candidate) => Boolean(candidate.isEligible)));
  if (normalizedSelections.some((selection) => !inputByOrderNo.has(selection.inputOrderNo))) {
    throw new InvoiceOrderSelectionValidationError("选择中包含不属于本申请的订单号");
  }
  if (selectableInputs.some((input) => !selectedInputOrderNos.has(input.inputOrderNo))) {
    throw new InvoiceOrderSelectionValidationError("每个存在可开票明细的订单号都必须至少确认一条明细");
  }
  if (normalizedSelections.length === 0) {
    throw new InvoiceOrderSelectionValidationError("本次没有可提交审核的订单明细");
  }

  return normalizedSelections.map((selection) => {
    const input = inputByOrderNo.get(selection.inputOrderNo)!;
    const candidate = candidateByInputId.get(Number(input.id))?.get(
      invoiceOrderDetailKey(selection.sourceType, selection.billDetailId),
    );
    if (!candidate || !Boolean(candidate.isEligible)) {
      throw new InvoiceOrderSelectionValidationError(
        `订单号 ${selection.inputOrderNo} 的候选明细不可用`,
      );
    }
    return candidate;
  });
}
