export type InvoiceFlowRecognitionSource = "arrival" | "detail" | "other";

export type InvoiceFlowRecognitionEvidence = {
  hasArrivalRecognition: boolean | number | string | null | undefined;
  hasDetailRecognition: boolean | number | string | null | undefined;
};

function hasEvidence(value: InvoiceFlowRecognitionEvidence[keyof InvoiceFlowRecognitionEvidence]) {
  return value === true || Number(value || 0) > 0;
}

export function resolveInvoiceFlowRecognitionSource(
  evidence: InvoiceFlowRecognitionEvidence,
): InvoiceFlowRecognitionSource {
  if (hasEvidence(evidence.hasArrivalRecognition)) return "arrival";
  if (hasEvidence(evidence.hasDetailRecognition)) return "detail";
  return "other";
}

