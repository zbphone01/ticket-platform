import { useId, type RefObject } from "react";
import { InvoiceProcessingStatus } from "./InvoiceProcessingStatus";
import { Button } from "./ui/button";

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  action: "cancel" | "submit";
  busy: boolean;
  title?: string;
  dismissLabel?: string;
  confirmLabel?: string;
  progress?: { pending: boolean; label: string };
  onConfirm: () => void;
};

export function InvoiceConfirmationDialog({ dialogRef, action, busy, title, dismissLabel, confirmLabel, progress, onConfirm }: Props) {
  const titleId = useId();
  const cancelling = action === "cancel";

  return (
    <dialog
      ref={dialogRef}
      className="meituan-invoice-uploads-dialog"
      aria-labelledby={titleId}
      onCancel={event => {
        if (progress?.pending) event.preventDefault();
      }}
    >
      <h2 id={titleId} className="section-title">
        {title ?? (cancelling ? "取消开票无法恢复开票任务，确认取消吗？" : "确认送审开票请求？")}
      </h2>
      {progress?.pending ? (
        <InvoiceProcessingStatus label={progress.label} />
      ) : (
        <div className="meituan-confirm-dialog-actions">
          <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>
            {dismissLabel ?? (cancelling ? "暂不" : "取消")}
          </Button>
          <Button
            type="button"
            variant={cancelling ? "destructive" : "default"}
            disabled={busy}
            onClick={() => {
              if (!dialogRef.current?.open) return;
              if (!progress) dialogRef.current.close();
              onConfirm();
            }}
          >
            {confirmLabel ?? (cancelling ? "取消开票" : "确认")}
          </Button>
        </div>
      )}
    </dialog>
  );
}
