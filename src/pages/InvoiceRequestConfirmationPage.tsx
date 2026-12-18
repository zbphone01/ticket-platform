import InvoiceStatusBadge from "../components/InvoiceStatusBadge";
import {
  ArrowLeft,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { InvoiceApplicantInformation } from "../components/InvoiceApplicantInformation";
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
    { enabled: Number.isInteger(requestId) && requestId > 0 },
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
  if (detail?.invoiceMethod === "gongyi_baobei") return <Navigate to={`/invoices/${requestId}/gongyi-baobei-confirm`} replace />;
  if (detail?.invoiceMethod === "bytedance") return <Navigate to={`/invoices/${requestId}/bytedance-confirm`} replace />;
  if (detail?.invoiceMethod === "order") {
    return <Navigate to="/invoices" replace />;
  }
  if (request?.status === "pending_confirmation") {
    return <Navigate to={`/invoices/${requestId}/confirm`} replace />;
  }
  if (request?.status === "pending_review" || request?.status === "invoicing") {
    return <Navigate to={`/invoices/${requestId}/review`} replace />;
  }
  const failed = request?.status === "match_failed";
  if (request && !failed && request.status !== "waiting_recognition") {
    return <Navigate to="/invoices" replace />;
  }
  if (detailQuery.isLoading) {
    return <div className="feedback-loading">正在加载开票请求...</div>;
  }
  if (detailQuery.error || !request) {
    return (
      <div className="feedback-error">
        开票请求加载失败：{detailQuery.error?.message || "开票申请不存在"}
      </div>
    );
  }

  const canManage = Number(user?.id) === request.applicantId;
  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="request-confirmation-title">
      <div className="invoice-flow-confirmation-row">
        <div className="page-heading">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="page-back-button"
            onClick={() => navigate("/invoices")}
            aria-label="返回开票记录"
          >
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Button>
          <div className="page-heading-title-row">
            <h1
              id="request-confirmation-title"
              className="page-title"
            >
              {failed ? "匹配失败详情" : "开票请求确认"}
            </h1>
            <InvoiceStatusBadge status={request.status} />
          </div>
          <p className="page-heading-description">
            {failed ? request.failureMessage || "暂无匹配失败原因" : "查看当前匹配问题；如需复查，请返回开票记录点击“等待认账”状态图标。"}
          </p>
        </div>
        <div className="invoice-flow-confirmation-container-rounded-lg">
          请求单号：
          <span className="invoice-flow-confirmation-label-ml-1">{request.requestNo}</span>
        </div>
      </div>

      {!failed && <InvoiceRequestMatchResult
        request={request}
        candidates={request.selectedBankFlowId
          ? request.candidates.filter((candidate) => candidate.isSelected)
          : request.candidates}
        mode="waiting"
      />}

      <InvoiceApplicantInformation
        requestId={requestId}
        applicantId={request.applicantId}
        applicantName={request.applicantName}
        applicantPhone={request.applicantPhone}
        applicantEmail={request.applicantEmail}
        mailingAddress={request.mailingAddress}
        remarks={request.remarks}
        className="ui-mt-5"
      />

      {!failed && <div className="review-actions">
        <div>
          <p className="help-text">
            系统不会自动复查；请在开票记录中点击“等待认账”状态图标手动启动。
          </p>
          {!canManage ? (
            <p className="invoice-request-confirmation-p">只有该请求的申请人可以执行操作。</p>
          ) : request.candidates.length === 0 ? (
            <p className="invoice-request-confirmation-p">
              当前没有已定位流水，手动复查时会继续按原申请条件查找。
            </p>
          ) : null}
        </div>
        <div className="invoice-request-confirmation-row">
          <Button
            type="button"
            disabled={!canManage || cancelMutation.isPending}
            onClick={() => {
              setCancelErrorMessage("");
              setShowCancelConfirmation(true);
            }}
            className="invoice-request-confirmation-button"
          >
            <Trash2 className="icon-small" aria-hidden="true" />
            取消开票请求
          </Button>
        </div>
      </div>}

      {showCancelConfirmation ? (
        <div
          className="invoice-flow-confirmation-row-fixed"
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
            className="invoice-flow-confirmation-container-w-full"
          >
            <div className="invoice-flow-confirmation-row-flex-items-start">
              <span className="invoice-flow-confirmation-badge-flex">
                <Trash2 className="icon-medium" aria-hidden="true" />
              </span>
              <div className="ui-min-w-0">
                <h2
                  id="cancel-invoice-request-title"
                  className="section-title"
                >
                  取消开票请求
                </h2>
                <p
                  id="cancel-invoice-request-description"
                  className="invoice-flow-confirmation-p-mt-2"
                >
                  是否确认取消本次开票请求？取消后该请求将停止等待认账，且不能继续开票。
                </p>
              </div>
            </div>
            {cancelErrorMessage ? (
              <p className="invoice-flow-confirmation-p-mt-4">
                {cancelErrorMessage}
              </p>
            ) : null}
            <div className="invoice-flow-confirmation-row-mt-6">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={cancelMutation.isPending}
                onClick={() => {
                  setShowCancelConfirmation(false);
                  setCancelErrorMessage("");
                }}
                className="invoice-flow-confirmation-button-h-10"
              >
                暂不取消
              </Button>
              <Button
                type="button"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate({ requestId })}
                className="invoice-flow-confirmation-button-h-10-min-w-24"
              >
                <Trash2 className="icon-small" aria-hidden="true" />
                {cancelMutation.isPending ? "取消中..." : "确认取消"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

    </section>
  );
}
