import { CheckCircle2, X } from "lucide-react";
import { Button } from "./ui/button";

type Props = {
  description?: string;
  amount?: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirming: boolean;
  cancelling: boolean;
  disabled?: boolean;
  confirmDisabled?: boolean;
  error?: string;
  onCancel?: () => void;
  onConfirm?: () => void;
  secondaryConfirm?: { label: string; disabled: boolean; pending: boolean; onClick: () => void };
};

export function InvoiceConfirmationActions({
  description, amount, confirmLabel, cancelLabel = "取消申请", confirming, cancelling,
  disabled, confirmDisabled, error, onCancel, onConfirm, secondaryConfirm,
}: Props) {
  const busy = confirming || cancelling || secondaryConfirm?.pending || disabled;
  return (
    <div className="review-actions">
      {(description || amount) && (
        <div>
          {description && <p className="help-text">{description}</p>}
          {amount && <p className="confirmation-amount">{amount}</p>}
        </div>
      )}
      <div className="confirmation-buttons">
        {onCancel && (
          <Button type="button" variant="outline" className="invoice-flow-confirmation-button-h-10"
            disabled={busy} onClick={onCancel}>
            <X className="icon-small" aria-hidden="true" />
            {cancelling ? "取消中..." : cancelLabel}
          </Button>
        )}
        <Button type={onConfirm ? "button" : "submit"} className="confirmation-submit"
          disabled={busy || confirmDisabled} onClick={onConfirm}>
          <CheckCircle2 className="icon-small" aria-hidden="true" />
          {confirming ? "确认中..." : confirmLabel}
        </Button>
        {secondaryConfirm && (
          <Button type="button" className="confirmation-submit-available"
            disabled={busy || secondaryConfirm.disabled} onClick={secondaryConfirm.onClick}>
            <CheckCircle2 className="icon-small" aria-hidden="true" />
            {secondaryConfirm.pending ? "确认中..." : secondaryConfirm.label}
          </Button>
        )}
      </div>
      {error && <p role="alert" className="invoice-review-actions-p">{error}</p>}
    </div>
  );
}
