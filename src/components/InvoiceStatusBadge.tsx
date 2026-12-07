import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CircleCheckBig,
  Clock3,
  FileX2,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShieldQuestion,
} from "lucide-react";

export type InvoiceStatus =
  | "queued"
  | "waiting_recognition"
  | "matching"
  | "pending_confirmation"
  | "pending_review"
  | "invoicing"
  | "invoice_success"
  | "cannot_invoice"
  | "match_failed"
  | "cancelled"
  | "red_flushed";

const statusStyles: Record<InvoiceStatus, {
  label: string;
  icon: typeof Clock3;
  className: string;
}> = {
  queued: {
    label: "排队中",
    icon: Clock3,
    className: "invoice-records-class-name",
  },
  waiting_recognition: {
    label: "等待认账",
    icon: Clock3,
    className: "status-pending-review",
  },
  matching: {
    label: "排队中",
    icon: Clock3,
    className: "invoice-records-class-name",
  },
  pending_confirmation: {
    label: "待确认",
    icon: ShieldQuestion,
    className: "invoice-order-confirmation-label",
  },
  pending_review: {
    label: "待审核",
    icon: ShieldCheck,
    className: "invoice-status-pending-review",
  },
  invoicing: {
    label: "开票中",
    icon: LoaderCircle,
    className: "invoice-records-class-name-bg-indigo-50",
  },
  invoice_success: {
    label: "开票成功",
    icon: CircleCheckBig,
    className: "invoice-records-class-name-bg-green-50",
  },
  cannot_invoice: {
    label: "无法开票",
    icon: FileX2,
    className: "invoice-flow-confirmation-label-bg-rose-50",
  },
  match_failed: {
    label: "匹配失败",
    icon: AlertCircle,
    className: "invoice-flow-confirmation-label-bg-rose-50",
  },
  cancelled: {
    label: "已取消",
    icon: AlertCircle,
    className: "invoice-flow-confirmation-label-bg-slate-100",
  },
  red_flushed: {
    label: "已红冲",
    icon: RotateCcw,
    className: "invoice-flow-confirmation-label-bg-rose-50",
  },
};

export function getInvoiceStatusLabel(status: InvoiceStatus) {
  return statusStyles[status].label;
}

type BadgeAction = {
  onClick: () => void;
  pending: boolean;
  pendingLabel: string;
  pendingDescription: string;
  title: string;
  ariaLabel: string;
};

export function CannotInvoiceBadge({ reason }: { reason: string }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const anchor = trigger.current?.getBoundingClientRect();
      const panel = bubble.current;
      if (!anchor || !panel) return;
      const center = anchor.left + anchor.width / 2;
      const left = Math.max(8, Math.min(center - panel.offsetWidth / 2, window.innerWidth - panel.offsetWidth - 8));
      const above = anchor.top >= panel.offsetHeight + 16;
      panel.style.left = left + "px";
      panel.style.top = (above ? anchor.top - panel.offsetHeight - 8 : anchor.bottom + 8) + "px";
      panel.style.setProperty("--arrow-x", (center - left) + "px");
      panel.dataset.side = above ? "above" : "below";
    }
    position();
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [open, reason]);

  const config = statusStyles.cannot_invoice;
  return (
    <>
      <button type="button" ref={trigger} popoverTarget={id}
        className={`invoice-status-badge invoice-status-badge-button ${config.className}`}
        aria-expanded={open} aria-describedby={open ? id : undefined}>
        <config.icon className="ui-size-3-5-shrink-0" aria-hidden="true" />
        {config.label}
      </button>
      <div id={id} ref={bubble} popover="auto" className="invoice-reason-bubble"
        onToggle={(event) => setOpen(event.currentTarget.matches(":popover-open"))}>
        {reason}
      </div>
    </>
  );
}

export default function InvoiceStatusBadge({ status, action, title }: {
  status: InvoiceStatus;
  action?: BadgeAction;
  title?: string;
}) {
  const config = statusStyles[status];
  const StatusIcon = action && status === "waiting_recognition" ? RefreshCw : config.icon;
  const Icon = action?.pending ? LoaderCircle : StatusIcon;
  const spinning = action?.pending || status === "invoicing";
  const content = (
    <>
      <Icon className={spinning ? "ui-size-3-5-shrink-0 ui-animate-spin" : "ui-size-3-5-shrink-0"} aria-hidden="true" />
      {action?.pending ? action.pendingLabel : config.label}
    </>
  );
  const className = "invoice-status-badge " + config.className;

  if (action) {
    return (
      <button
        type="button"
        className={className + " invoice-status-badge-button"}
        onClick={action.onClick}
        disabled={action.pending}
        title={action.pending ? action.pendingDescription : action.title}
        aria-label={action.pending ? action.pendingDescription : action.ariaLabel}
      >
        {content}
      </button>
    );
  }

  return <span className={className} title={title ?? config.label}>{content}</span>;
}
