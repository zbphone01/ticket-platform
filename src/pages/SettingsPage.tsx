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
    <section className="mx-auto max-w-4xl" aria-labelledby="settings-title">
      <div className="mb-5 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700 ring-1 ring-inset ring-sky-200">
          <Settings2 className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h1 id="settings-title" className="text-xl font-semibold tracking-tight text-slate-900">
            系统设置
          </h1>
          <p className="mt-1 text-sm text-slate-500">设置仅对保存后新提交的开票申请生效。</p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-[0_10px_30px_rgba(69,135,173,0.06)]" aria-labelledby="ticket-information-title">
        <div className="flex items-center gap-3 border-b border-sky-100 bg-sky-50/50 px-5 py-4 sm:px-6">
          <span className="flex size-9 items-center justify-center rounded-lg bg-white text-sky-700 ring-1 ring-inset ring-sky-200">
            <TicketCheck className="size-4.5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="ticket-information-title" className="text-base font-semibold text-slate-800">
              票据信息
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              设置票据代码、复核人、收款人，并控制是否自动带入认账项目和捐赠日期。
            </p>
          </div>
        </div>

        {settingsQuery.isLoading ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500 sm:px-6">正在加载设置...</div>
        ) : settingsQuery.error ? (
          <div className="m-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 sm:m-6">
            设置加载失败：{settingsQuery.error.message}
          </div>
        ) : (
          <form
            className="p-5 sm:p-6"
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
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              <div className="grid gap-2 px-4 py-4 sm:grid-cols-[180px_1fr] sm:items-center">
                <label className="text-sm font-medium text-slate-800" htmlFor="ticket-code">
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
                  <p className="mt-1 text-xs text-slate-500">留空时，新申请的票据预览显示“-”。</p>
                </div>
              </div>

              <div className="grid gap-2 px-4 py-4 sm:grid-cols-[180px_1fr] sm:items-start">
                <label className="pt-2 text-sm font-medium text-slate-800" htmlFor="reviewer-mode">
                  复核人
                </label>
                <div className="space-y-3">
                  <select
                    id="reviewer-mode"
                    value={reviewerMode}
                    onChange={(event) => {
                      setReviewerMode(event.target.value as "review_account" | "custom");
                      markDirty();
                    }}
                    className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none transition-colors focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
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
                        <p className="mt-1 text-xs text-rose-600">选择自定义时必须填写复核人。</p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">确认开票时自动使用实际审核账号。</p>
                  )}
                </div>
              </div>

              <div className="grid gap-2 px-4 py-4 sm:grid-cols-[180px_1fr] sm:items-center">
                <label className="text-sm font-medium text-slate-800" htmlFor="ticket-payee">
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
                  <p className="mt-1 text-xs text-slate-500">留空时，新申请的票据预览显示“-”。</p>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 px-4 py-4 hover:bg-slate-50/70">
                <input
                  type="checkbox"
                  checked={autoFillProjectInfo}
                  onChange={(event) => setProjectInfo(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-slate-300 text-sky-600 accent-sky-600 focus:ring-sky-500"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-800">自动填写项目信息</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">
                    勾选后，新申请的票据预览会在备注中显示认账项目名称。
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-3 px-4 py-4 hover:bg-slate-50/70">
                <input
                  type="checkbox"
                  checked={autoFillDonationDate}
                  onChange={(event) => setDonationDate(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-slate-300 text-sky-600 accent-sky-600 focus:ring-sky-500"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-800">自动填写捐赠日期</span>
                  <span className="mt-1 block text-xs leading-5 text-slate-500">
                    勾选后，新申请的票据预览会在其他信息中显示捐赠日期。
                  </span>
                </span>
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
              {saved ? <p className="text-sm text-emerald-600">设置已保存，仅影响后续新提交的申请。</p> : null}
              {updateMutation.error ? <p className="text-sm text-rose-600">保存失败：{updateMutation.error.message}</p> : null}
              <Button
                type="submit"
                disabled={updateMutation.isPending || customReviewerMissing}
                className="min-w-28 bg-sky-600 text-white hover:bg-sky-700"
              >
                <Save className="size-4" aria-hidden="true" />
                {updateMutation.isPending ? "保存中..." : "保存设置"}
              </Button>
            </div>
          </form>
        )}
      </section>
    </section>
  );
}
