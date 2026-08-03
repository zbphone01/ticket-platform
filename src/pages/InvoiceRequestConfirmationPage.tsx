import {
  ArrowLeft,
  Clock3,
  Mail,
  MapPin,
  MessageSquareText,
  Phone,
  Trash2,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoiceRequestMatchResult } from "../components/InvoiceRequestMatchResult";
import { Button } from "../components/ui/button";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

export default function InvoiceRequestConfirmationPage() {
  const navigate = useNavigate();
  const { invoiceId } = useParams();
  const requestId = Number(invoiceId);
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const [showCancelConfirmation, setShowCancelConfirmation] = useState(false);
  const [cancelErrorMessage, setCancelErrorMessage] = useState("");
  const detailQuery = trpc.invoice.detail.useQuery(
    { id: requestId },
    {
      enabled: Number.isInteger(requestId) && requestId > 0,
      refetchInterval: (query) =>
        query.state.data?.status === "waiting_recognition" ? 3_000 : false,
    },
  );
  const detail = detailQuery.data;
  const request = detail?.invoiceMethod === "bank_flow" ? detail : undefined;
  const cancelMutation = trpc.invoice.cancelRequest.useMutation({
    onMutate: () => {
      setCancelErrorMessage("");
    },
    onSuccess: async () => {
      setShowCancelConfirmation(false);
      navigate("/invoices", { replace: true });
      await Promise.all([
        utils.invoice.list.invalidate(),
        utils.invoice.detail.invalidate({ id: requestId }),
      ]);
    },
    onError: (error) => {
      setCancelErrorMessage(error.message);
    },
  });

  useEffect(() => {
    if (!showCancelConfirmation) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !cancelMutation.isPending) {
        setShowCancelConfirmation(false);
        setCancelErrorMessage("");
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [cancelMutation.isPending, showCancelConfirmation]);

  if (!Number.isInteger(requestId) || requestId <= 0) {
    return <Navigate to="/invoices" replace />;
  }
  if (detail?.invoiceMethod === "order") {
    return <Navigate to="/invoices" replace />;
  }
  if (request?.status === "pending_confirmation") {
    return <Navigate to={`/invoices/${requestId}/confirm`} replace />;
  }
  if (request?.status === "pending_review" || request?.status === "invoicing") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
  }
  if (request && request.status !== "waiting_recognition") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="py-16 text-center text-sm text-slate-500">正在加载开票请求...</div>;
  }
  if (detailQuery.error || !request) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">
        开票请求加载失败：{detailQuery.error?.message || "开票申请不存在"}
      </div>
    );
  }

  const canManage = Number(user?.id) === request.applicantId;
  const applicantDetails = [
    { label: "申请人姓名", value: request.applicantName, icon: UserRound },
    { label: "申请人手机号", value: request.applicantPhone || "-", icon: Phone },
    { label: "申请人邮箱", value: request.applicantEmail || "-", icon: Mail },
    { label: "邮寄地址", value: request.mailingAddress || "-", icon: MapPin },
    { label: "备注", value: request.remarks || "-", icon: MessageSquareText },
  ];

  return (
    <section className="mx-auto max-w-[1280px]" aria-labelledby="request-confirmation-title">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-lg text-slate-500 hover:bg-white hover:text-sky-700"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1
                id="request-confirmation-title"
                className="text-xl font-semibold tracking-tight text-slate-900"
              >
                开票请求确认
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-200">
                <Clock3 className="size-3.5" aria-hidden="true" />
                等待认账
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              查看当前匹配问题，系统会自动复查已匹配流水的认账状态。
            </p>
          </div>
        </div>
        <div className="rounded-lg border border-sky-100 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
          请求单号：
          <span className="ml-1 font-mono font-medium text-slate-700">{request.requestNo}</span>
        </div>
      </div>

      <InvoiceRequestMatchResult
        request={request}
        candidates={request.selectedBankFlowId
          ? request.candidates.filter((candidate) => candidate.isSelected)
          : request.candidates}
        mode="waiting"
      />

      <section
        className="mt-5 overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]"
        aria-labelledby="applicant-information-heading"
      >
        <div className="border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <h2
            id="applicant-information-heading"
            className="flex items-center gap-2 text-base font-semibold text-slate-800"
          >
            <UserRound className="size-4 text-sky-600" aria-hidden="true" />
            申请人信息
          </h2>
          <p className="mt-1 text-xs text-slate-500">以下为提交开票请求时填写的联系人信息。</p>
        </div>
        <dl className="grid gap-x-8 gap-y-5 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
          {applicantDetails.map((item) => {
            const Icon = item.icon;
            return (
              <div
                className={item.label === "邮寄地址" || item.label === "备注" ? "sm:col-span-2 lg:col-span-3" : ""}
                key={item.label}
              >
                <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                  <Icon className="size-3.5" aria-hidden="true" />
                  {item.label}
                </dt>
                <dd className="mt-1.5 whitespace-pre-wrap break-words text-sm text-slate-700">
                  {item.value}
                </dd>
              </div>
            );
          })}
        </dl>
      </section>

      <div className="sticky bottom-4 z-10 mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-sky-100 bg-white/95 px-5 py-4 shadow-[0_12px_36px_rgba(48,93,125,0.14)] backdrop-blur sm:px-6">
        <div>
          <p className="text-xs text-slate-400">
            系统会自动复查银行流水的认账状态，无需人工操作。
          </p>
          {!canManage ? (
            <p className="mt-1 text-xs text-amber-600">只有该请求的申请人可以执行操作。</p>
          ) : request.candidates.length === 0 ? (
            <p className="mt-1 text-xs text-amber-600">
              当前没有已定位流水，系统会继续按原条件自动查找。
            </p>
          ) : null}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          <Button
            type="button"
            disabled={!canManage || cancelMutation.isPending}
            onClick={() => {
              setCancelErrorMessage("");
              setShowCancelConfirmation(true);
            }}
            className="h-10 min-w-36 bg-rose-600 text-white shadow-sm hover:bg-rose-700 disabled:bg-rose-300"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            取消开票请求
          </Button>
        </div>
      </div>

      {showCancelConfirmation ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[1px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancelMutation.isPending) {
              setShowCancelConfirmation(false);
              setCancelErrorMessage("");
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-invoice-request-title"
            aria-describedby="cancel-invoice-request-description"
            className="w-full max-w-md rounded-2xl border border-rose-100 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.22)]"
          >
            <div className="flex items-start gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200">
                <Trash2 className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="cancel-invoice-request-title"
                  className="text-base font-semibold text-slate-900"
                >
                  取消开票请求
                </h2>
                <p
                  id="cancel-invoice-request-description"
                  className="mt-2 text-sm leading-6 text-slate-600"
                >
                  是否确认取消本次开票请求？取消后该请求将停止等待认账，且不能继续开票。
                </p>
              </div>
            </div>
            {cancelErrorMessage ? (
              <p className="mt-4 rounded-lg border border-rose-100 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
                {cancelErrorMessage}
              </p>
            ) : null}
            <div className="mt-6 flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={cancelMutation.isPending}
                onClick={() => {
                  setShowCancelConfirmation(false);
                  setCancelErrorMessage("");
                }}
                className="h-10 min-w-24 border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                暂不取消
              </Button>
              <Button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate({ requestId })}
                className="h-10 min-w-24 bg-rose-600 text-white hover:bg-rose-700"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                {cancelMutation.isPending ? "取消中..." : "确认取消"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

    </section>
  );
}
