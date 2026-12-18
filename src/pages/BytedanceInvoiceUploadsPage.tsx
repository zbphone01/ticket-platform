import { ArrowLeft } from "lucide-react";
import { InvoiceProcessingStatus } from "../components/InvoiceProcessingStatus";
import { InvoiceUploadDialog, InvoiceUploadResult } from "../components/InvoiceUploadDialog";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { CollapsibleItemList } from "../components/CollapsibleItemList";
import ListPagination from "../components/ListPagination";
import { RecognitionRulePicker } from "../components/RecognitionRulePicker";
import { Button } from "../components/ui/button";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

function encodeFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取文件失败"));
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.readAsDataURL(file);
  });
}

function BillIdList({ bills }: {
  bills: { billId: string; declaredCount: number; declaredAmount: string; failed: boolean }[];
}) {
  return (
    <CollapsibleItemList className="text-xs" moreLabel={count => `更多${count}条订单`}>
      {bills.map(bill => (
        <div key={bill.billId}>
          <span className={bill.failed ? "text-red-700" : undefined}>
            {bill.billId}{bill.failed && <span className="sr-only">，账单核对失败</span>}
          </span>（{bill.declaredCount}条/￥{bill.declaredAmount}）
        </div>
      ))}
    </CollapsibleItemList>
  );
}

export default function BytedanceInvoiceUploadsPage() {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestKey = useRef("");
  const [file, setFile] = useState<File | null>(null);
  const [ruleIds, setRuleIds] = useState<number[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const list = trpc.invoice.listBytedanceUploads.useQuery({ page });
  const rules = trpc.invoice.listBytedanceRecognitionRules.useQuery();
  const upload = trpc.invoice.uploadBytedanceFile.useMutation();
  function uploadMessage({ count, duplicateCount }: { count: number; duplicateCount: number }) {
    if (count === 0 && duplicateCount > 0) return "账单ID全部重复，未保存账单";
    if (duplicateCount > 0) return `已保存 ${count} 个账单（丢弃 ${duplicateCount} 个重复账单），点击确定查看核对结果`;
    return `已保存 ${count} 个账单，点击确定查看核对结果。`;
  }
  const utils = trpc.useUtils();
  const availableRules = rules.data ?? [];
  const selectedRules = availableRules.filter(rule => ruleIds.includes(rule.id));
  const selectedRuleIds = selectedRules.map(rule => rule.id);

  function updateRuleIds(ids: number[]) {
    setRuleIds(ids);
    if (file) requestKey.current = createClientUuid();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || selectedRuleIds.length === 0 || !rules.isSuccess || busy || upload.isSuccess) return;
    setRulesOpen(false);
    setBusy(true);
    setError("");
    try {
      if (!/\.zip$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
        throw new Error("请选择不超过 8 MB 的 .zip 文件");
      }
      await upload.mutateAsync({
        requestKey: requestKey.current,
        data: await encodeFile(file),
        ruleIds: selectedRuleIds,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "上传失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  function confirmResult() {
    if (error) {
      setError("");
      upload.reset();
      void rules.refetch();
      dialogTitle.current?.focus();
      return;
    }
    setPage(1);
    void utils.invoice.listBytedanceUploads.invalidate();
    void utils.invoice.list.invalidate();
    dialog.current?.close();
  }
  function openUpload() {
    dialog.current?.querySelector("form")?.reset();
    upload.reset();
    setFile(null);
    setRuleIds([]);
    setRulesOpen(false);
    setError("");
    void rules.refetch();
    dialog.current?.showModal();
    dialogTitle.current?.focus();
  }

  return (
    <section aria-label="字节统计开票">
      <div className="page-heading page-heading-spaced">
        <Button asChild variant="ghost" size="icon" className="page-back-button">
          <Link to="/invoices" aria-label="返回开票记录">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
        </Button>
        <h1 className="page-title">字节统计开票</h1>
      </div>
      <div className="meituan-invoice-uploads-row">
        <Button onClick={openUpload} aria-haspopup="dialog">
          上传开票文件
        </Button>
      </div>
      <InvoiceUploadDialog
        dialogRef={dialog}
        titleRef={dialogTitle}
        title="字节统计开票"
        preventCancel={busy || Boolean(error) || upload.isSuccess}
      >
        {busy ? (
          <InvoiceProcessingStatus label="正在处理，请稍候…" />
        ) : upload.isSuccess || error ? (
          <InvoiceUploadResult
            message={upload.isSuccess ? uploadMessage(upload.data) : error}
            failed={!upload.isSuccess}
            confirmLabel="确定"
            onConfirm={confirmResult}
          />
        ) : (
          <form onSubmit={submit} className="ui-mt-4-space-y-5">
            <RecognitionRulePicker
              availableRules={availableRules}
              selectedRuleIds={selectedRuleIds}
              updateRuleIds={updateRuleIds}
              rulesOpen={rulesOpen}
              setRulesOpen={setRulesOpen}
              isPending={rules.isPending}
              isError={rules.isError}
              isSuccess={rules.isSuccess}
              retry={() => void rules.refetch()}
            />
            <div>
              <p id="bytedance-file-label" className="meituan-invoice-uploads-p">
                请选择字节账单 ZIP 文件（最大 8 MB）
              </p>
              <div className="meituan-invoice-uploads-row-flex">
                <Button
                  type="button"
                  variant="outline"
                  aria-describedby="bytedance-file-label"
                  className="ui-h-9-w-28"
                  onClick={() => fileInput.current?.click()}
                >
                  选择文件
                </Button>
                <span aria-live="polite" className="meituan-invoice-uploads-label">
                  {file?.name || "未选择文件"}
                </span>
              </div>
              <input
                ref={fileInput}
                hidden
                type="file"
                accept=".zip"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  // 每次选文件生成新的提交标识，同一次上传失败后重试时复用。
                  requestKey.current = createClientUuid();
                }}
              />
            </div>
            <div className="meituan-invoice-uploads-row-flex-justify-end">
              <Button
                type="button"
                onClick={() => dialog.current?.close()}
                variant="outline"
                className="meituan-invoice-uploads-button"
              >
                关闭
              </Button>
              <Button type="submit" disabled={!file || selectedRuleIds.length === 0 || !rules.isSuccess}>
                上传
              </Button>
            </div>
          </form>
        )}
      </InvoiceUploadDialog>
      <div className="invoice-success-section">
        <table className="meituan-invoice-uploads-table">
          <thead className="table-heading">
            <tr>
              <th scope="col" className="table-cell">上传时间</th>
              <th scope="col" className="table-cell">商家名称</th>
              <th scope="col" className="table-cell">账单ID</th>
              <th scope="col" className="table-cell text-right">申请开票明细</th>
              <th scope="col" className="table-cell text-right">申请开票金额</th>
              <th scope="col" className="table-cell text-center">上传状态</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map((row) => (
              <tr key={row.id} className="ui-border-t-border-sky-100">
                <td className="table-cell text-xs">
                  {row.uploadedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}
                </td>
                <td className="table-cell">{row.merchantName}</td>
                <td className="table-cell">
                  <BillIdList bills={row.bills} />
                </td>
                <td className="table-cell text-right">{row.totalCount}条</td>
                <td className="table-cell text-right">￥{row.totalAmount}</td>
                <td className="table-cell text-center">
                  <span className={row.failed ? "text-red-700" : "text-green-700"}>
                    {row.failed ? "账单核对失败" : "核对通过"}
                  </span>
                </td>
              </tr>
            ))}
            {(list.error || !list.data?.items.length) && (
              <tr>
                <td colSpan={6} className="meituan-invoice-uploads-td-p-5">
                  {list.error
                    ? "加载失败：" + list.error.message
                    : list.isLoading
                      ? "正在加载…"
                      : "暂无上传记录"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <ListPagination page={page} total={list.data?.total} loading={list.isLoading} onPageChange={setPage} />
    </section>
  );
}
