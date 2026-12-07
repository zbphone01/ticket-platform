import { version } from "../../package.json";
import { Save, Settings2, TicketCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate } from "react-router";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useAuth } from "../hooks/useAuth";
import { trpc } from "../providers/trpc";

export default function SettingsPage() {
  const { user } = useAuth();
  const [autoFillProjectInfo, setAutoFillProjectInfo] = useState(true);
  const [autoFillDonationDate, setAutoFillDonationDate] = useState(true);
  const [ticketCode, setTicketCode] = useState("");
  const [reviewerMode, setReviewerMode] = useState<"review_account" | "custom">("review_account");
  const [customReviewer, setCustomReviewer] = useState("");
  const [payee, setPayee] = useState("");
  const [saved, setSaved] = useState(false);
  const utils = trpc.useUtils();
  const settingsQuery = trpc.settings.ticketInformation.useQuery(undefined, {
    enabled: user?.role === "admin",
  });
  const updateMutation = trpc.settings.updateTicketInformation.useMutation({
    onSuccess: (settings) => {
      setAutoFillProjectInfo(settings.autoFillProjectInfo);
      setAutoFillDonationDate(settings.autoFillDonationDate);
      setTicketCode(settings.ticketCode);
      setReviewerMode(settings.reviewerMode);
      setCustomReviewer(settings.customReviewer);
      setPayee(settings.payee);
      utils.settings.ticketInformation.setData(undefined, settings);
      setSaved(true);
    },
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setAutoFillProjectInfo(settingsQuery.data.autoFillProjectInfo);
    setAutoFillDonationDate(settingsQuery.data.autoFillDonationDate);
    setTicketCode(settingsQuery.data.ticketCode);
    setReviewerMode(settingsQuery.data.reviewerMode);
    setCustomReviewer(settingsQuery.data.customReviewer);
    setPayee(settingsQuery.data.payee);
  }, [settingsQuery.data]);

  if (user?.role !== "admin") return <Navigate to="/dashboard" replace />;

  const setProjectInfo = (checked: boolean) => {
    setAutoFillProjectInfo(checked);
    setSaved(false);
    updateMutation.reset();
  };
  const setDonationDate = (checked: boolean) => {
    setAutoFillDonationDate(checked);
    setSaved(false);
    updateMutation.reset();
  };
  const markDirty = () => {
    setSaved(false);
    updateMutation.reset();
  };
  const customReviewerMissing = reviewerMode === "custom" && !customReviewer.trim();

  return (
    <section className="ui-mx-auto-max-w--1280px" aria-labelledby="settings-title">
      <div className="manual-invoice-row" style={{ flexWrap: "wrap" }}>
        <span className="settings-row">
          <Settings2 className="icon-medium" aria-hidden="true" />
        </span>
        <div>
          <h1 id="settings-title" className="page-title">
            系统设置
          </h1>
          <p className="invoice-flow-confirmation-p">设置仅对保存后新提交的开票申请生效。</p>
        </div>
        <small style={{ marginInlineStart: "auto", alignSelf: "flex-start", whiteSpace: "nowrap" }}>当前版本 v{version}</small>
      </div>

      <section className="invoice-applicant-information-section" aria-labelledby="ticket-information-title">
        <div className="settings-row-flex">
          <span className="settings-row-flex-size-9">
            <TicketCheck className="icon-settings" aria-hidden="true" />
          </span>
          <div>
            <h2 id="ticket-information-title" className="section-title">
              票据信息
            </h2>
            <p className="invoice-applicant-information-p">
              设置票据代码、复核人、收款人，并控制是否自动带入认账项目和捐赠日期。
            </p>
          </div>
        </div>

        {settingsQuery.isLoading ? (
          <div className="settings-container">正在加载设置...</div>
        ) : settingsQuery.error ? (
          <div className="settings-container-m-5">
            设置加载失败：{settingsQuery.error.message}
          </div>
        ) : (
          <form
            className="ui-p-5-sm-p-6"
            onSubmit={(event) => {
              event.preventDefault();
              setSaved(false);
              updateMutation.mutate({
                autoFillProjectInfo,
                autoFillDonationDate,
                ticketCode,
                reviewerMode,
                customReviewer,
                payee,
              });
            }}
          >
            <div className="settings-container-divide-y">
              <div className="settings-grid">
                <label className="settings-label" htmlFor="ticket-code">
                  票据代码
                </label>
                <div>
                  <Input
                    id="ticket-code"
                    value={ticketCode}
                    maxLength={50}
                    placeholder="请输入票据代码"
                    onChange={(event) => {
                      setTicketCode(event.target.value);
                      markDirty();
                    }}
                  />
                  <p className="invoice-applicant-information-p">留空时，新申请的票据预览显示“-”。</p>
                </div>
              </div>

              <div className="settings-grid-grid">
                <label className="settings-label-pt-2" htmlFor="reviewer-mode">
                  复核人
                </label>
                <div className="ui-space-y-3">
                  <select
                    id="reviewer-mode"
                    value={reviewerMode}
                    onChange={(event) => {
                      setReviewerMode(event.target.value as "review_account" | "custom");
                      markDirty();
                    }}
                    className="settings-select"
                  >
                    <option value="review_account">审核账号</option>
                    <option value="custom">自定义</option>
                  </select>
                  {reviewerMode === "custom" ? (
                    <div>
                      <Input
                        aria-invalid={customReviewerMissing}
                        value={customReviewer}
                        maxLength={100}
                        placeholder="请输入复核人"
                        onChange={(event) => {
                          setCustomReviewer(event.target.value);
                          markDirty();
                        }}
                      />
                      {customReviewerMissing ? (
                        <p className="settings-p">选择自定义时必须填写复核人。</p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="ui-text-xs-text-slate-500">确认开票时自动使用实际审核账号。</p>
                  )}
                </div>
              </div>

              <div className="settings-grid">
                <label className="settings-label" htmlFor="ticket-payee">
                  收款人
                </label>
                <div>
                  <Input
                    id="ticket-payee"
                    value={payee}
                    maxLength={100}
                    placeholder="请输入收款人"
                    onChange={(event) => {
                      setPayee(event.target.value);
                      markDirty();
                    }}
                  />
                  <p className="invoice-applicant-information-p">留空时，新申请的票据预览显示“-”。</p>
                </div>
              </div>

              <label className="settings-label-flex">
                <input
                  type="checkbox"
                  checked={autoFillProjectInfo}
                  onChange={(event) => setProjectInfo(event.target.checked)}
                  className="settings-input"
                />
                <span>
                  <span className="settings-label-block">自动填写项目信息</span>
                  <span className="settings-label-mt-1">
                    勾选后，新申请的票据预览会在备注中显示认账项目名称。
                  </span>
                </span>
              </label>

              <label className="settings-label-flex">
                <input
                  type="checkbox"
                  checked={autoFillDonationDate}
                  onChange={(event) => setDonationDate(event.target.checked)}
                  className="settings-input"
                />
                <span>
                  <span className="settings-label-block">自动填写捐赠日期</span>
                  <span className="settings-label-mt-1">
                    勾选后，新申请的票据预览会在其他信息中显示捐赠日期。
                  </span>
                </span>
              </label>
            </div>

            <div className="settings-row-mt-5">
              {saved ? <p className="ui-text-sm-text-emerald-600">设置已保存，仅影响后续新提交的申请。</p> : null}
              {updateMutation.error ? <p className="ui-text-sm-text-rose-600">保存失败：{updateMutation.error.message}</p> : null}
              <Button
                type="submit"
                disabled={updateMutation.isPending || customReviewerMissing}
                className="settings-button"
              >
                <Save className="icon-small" aria-hidden="true" />
                {updateMutation.isPending ? "保存中..." : "保存设置"}
              </Button>
            </div>
          </form>
        )}
      </section>
    </section>
  );
}
