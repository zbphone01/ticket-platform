import { CheckCircle2, Undo2 } from "lucide-react";
import { Button } from "./ui/button";

type Props = {
  description: string;
  canIssue: boolean;
  rejecting: boolean;
  issuing: boolean;
  issueDisabledReason?: string;
  error?: string;
  onReject: () => void;
  onIssue: () => void;
};

export function InvoiceReviewActions({
  description, canIssue, rejecting, issuing, issueDisabledReason, error, onReject, onIssue,
}: Props) {
  const disabled = !canIssue || rejecting || issuing;
  return (
    <div className="review-actions">
      <p className="help-text">{description}</p>
      <div className="invoice-review-actions-row">
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          title={canIssue ? undefined : "只有财务人员或管理员可以驳回开票"}
          className="invoice-review-actions-button"
          onClick={onReject}
        >
          <Undo2 className="icon-small" aria-hidden="true" />
          {rejecting ? "驳回中..." : "驳回开票"}
        </Button>
        <Button
          type="button"
          disabled={disabled || Boolean(issueDisabledReason)}
          title={canIssue ? issueDisabledReason : "只有财务人员或管理员可以确认开票"}
          className="invoice-review-actions-button-h-10"
          onClick={onIssue}
        >
          <CheckCircle2 className="icon-small" aria-hidden="true" />
          {issuing ? "提交中..." : "确认开票"}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="invoice-review-actions-p">{error}</p>
      ) : !canIssue ? (
        <p className="invoice-review-actions-p-w-full">当前账号无确认开票权限。</p>
      ) : null}
    </div>
  );
}
