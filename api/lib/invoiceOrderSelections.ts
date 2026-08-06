export type InvoiceOrderSelection = {
  inputOrderNo: string;
  billDetailId: number;
};

type InvoiceOrderInput = {
  id: string | number;
  inputOrderNo: string;
};

type InvoiceOrderCandidate = {
  requestInputId: string | number;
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
      billDetailId: Number(selection.billDetailId),
    };
    return [JSON.stringify([normalized.inputOrderNo, normalized.billDetailId]), normalized];
  })).values());
  const inputByOrderNo = new Map(inputs.map((input) => [input.inputOrderNo, input]));
  const selectedInputOrderNos = new Set(normalizedSelections.map((selection) => selection.inputOrderNo));
  const candidateByInputId = new Map<number, Map<number, T>>();
  for (const candidate of candidates) {
    const inputId = Number(candidate.requestInputId);
    const candidatesByDetailId = candidateByInputId.get(inputId) ?? new Map<number, T>();
    candidatesByDetailId.set(Number(candidate.billDetailId), candidate);
    candidateByInputId.set(inputId, candidatesByDetailId);
  }

  if (
    normalizedSelections.some((selection) => !inputByOrderNo.has(selection.inputOrderNo))
    || inputs.some((input) => !selectedInputOrderNos.has(input.inputOrderNo))
  ) {
    throw new InvoiceOrderSelectionValidationError("每个填写的订单号都必须至少确认一条订单明细");
  }

  return normalizedSelections.map((selection) => {
    const input = inputByOrderNo.get(selection.inputOrderNo)!;
    const candidate = candidateByInputId.get(Number(input.id))?.get(selection.billDetailId);
    if (!candidate || !Boolean(candidate.isEligible)) {
      throw new InvoiceOrderSelectionValidationError(
        `订单号 ${selection.inputOrderNo} 的候选明细不可用`,
      );
    }
    return candidate;
  });
}
