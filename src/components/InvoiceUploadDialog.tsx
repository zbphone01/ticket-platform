import { useId, type ReactNode, type Ref } from "react";
import { Button } from "./ui/button";

export function InvoiceUploadDialog({ dialogRef, titleRef, title, preventCancel, children }: {
  dialogRef: Ref<HTMLDialogElement>;
  titleRef: Ref<HTMLHeadingElement>;
  title: string;
  preventCancel: boolean;
  children: ReactNode;
}) {
  const titleId = useId();

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={event => {
        if (preventCancel) event.preventDefault();
      }}
      className="meituan-invoice-uploads-dialog max-h-[calc(100%-2rem)] overflow-y-auto"
    >
      <h2 ref={titleRef} tabIndex={-1} id={titleId} className="section-title">{title}</h2>
      {children}
    </dialog>
  );
}

export function InvoiceUploadResult({ message, failed, confirmLabel, onConfirm, children }: {
  message: string;
  failed: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="ui-mt-4-space-y-5">
      <p
        role={failed ? "alert" : "status"}
        className={failed ? "ui-text-sm-text-red-700" : "text-sm"}
      >
        {message}
      </p>
      {children}
      <div className="meituan-invoice-uploads-row-flex-justify-end">
        <Button type="button" autoFocus onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </div>
  );
}
