import { useId, type RefObject } from "react";
import { Button } from "./ui/button";

type Props = {
  dialogRef: RefObject<HTMLDialogElement | null>;
  action: "cancel" | "submit";
  busy: boolean;
  onConfirm: () => void;
};

export function InvoiceConfirmationDialog({ dialogRef, action, busy, onConfirm }: Props) {
  const titleId = useId();
  const cancelling = action === "cancel";

  return (
    <dialog ref={dialogRef} className="meituan-invoice-uploads-dialog" aria-labelledby={titleId}>
      <h2 id={titleId} className="section-title">
        {cancelling ? "取消开票无法恢复开票任务，确认取消吗？" : "确认送审开票请求？"}
      </h2>
      <div className="meituan-confirm-dialog-actions">
        <Button type="button" variant="outline" onClick={() => dialogRef.current?.close()}>
          {cancelling ? "暂不" : "取消"}
        </Button>
        <Button
          type="button"
          variant={cancelling ? "destructive" : "default"}
          disabled={busy}
          onClick={() => {
            if (!dialogRef.current?.open) return;
            dialogRef.current.close();
            onConfirm();
          }}
        >
          {cancelling ? "取消开票" : "确认"}
        </Button>
      </div>
    </dialog>
  );
}
