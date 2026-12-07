import { CheckCircle2, Undo2 } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "./ui/button";

type Props = {
  canIssue: boolean;
  rejecting: boolean;
  issuing: boolean;
  issueDisabledReason?: string;
  error?: string;
  onReject: () => void;
  onIssue: () => void;
};

export function InvoiceReviewActions({
  canIssue, rejecting, issuing, issueDisabledReason, error, onReject, onIssue,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [action, setAction] = useState<"reject" | "issue">("reject");
  const disabled = !canIssue || rejecting || issuing;
  const issueDisabled = disabled || Boolean(issueDisabledReason);
  const isReject = action === "reject";
  const confirmDisabled = isReject ? disabled : issueDisabled;

  function openDialog(nextAction: "reject" | "issue") {
    setAction(nextAction);
    dialog.current?.showModal();
  }

  function confirmAction() {
    if (!dialog.current?.open || confirmDisabled) return;
    dialog.current.close();
    if (isReject) onReject();
    else onIssue();
  }

  return (
    <div className="review-actions">
      <p className="help-text">驳回开票，开票请求退回到待确认状态；确认开票，会向财政系统申请票据并入库。</p>
      <div className="invoice-review-actions-row">
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          title={canIssue ? undefined : "只有财务人员或管理员可以驳回开票"}
          className="invoice-review-actions-button"
          onClick={() => openDialog("reject")}
        >
          <Undo2 className="icon-small" aria-hidden="true" />
          {rejecting ? "驳回中..." : "驳回开票"}
        </Button>
        <Button
          type="button"
          disabled={issueDisabled}
          title={canIssue ? issueDisabledReason : "只有财务人员或管理员可以确认开票"}
          className="invoice-review-actions-button-h-10"
          onClick={() => openDialog("issue")}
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
      <dialog ref={dialog} className="meituan-invoice-uploads-dialog" aria-labelledby={titleId}>
        <h2 id={titleId} className="section-title">
          {isReject ? "确认需要驳回开票请求？" : "请确认开票"}
        </h2>
        <div className="meituan-confirm-dialog-actions">
          <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>
            {isReject ? "暂不" : "取消"}
          </Button>
          <Button
            type="button"
            variant={isReject ? "destructive" : "default"}
            disabled={confirmDisabled}
            onClick={confirmAction}
          >
            {isReject ? "驳回开票" : "确认"}
          </Button>
        </div>
      </dialog>
    </div>
  );
}
