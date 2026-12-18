import { ArrowLeft } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { InvoiceProcessingStatus } from "../components/InvoiceProcessingStatus";
import { InvoiceUploadDialog, InvoiceUploadResult } from "../components/InvoiceUploadDialog";
import ListPagination from "../components/ListPagination";
import { RecognitionRulePicker } from "../components/RecognitionRulePicker";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { createClientUuid } from "../lib/clientUuid";
import { trpc } from "../providers/trpc";

const statuses = {
  multiple_seller_ids: "核对失败：卖家ID不一致",
  multiple_application_ids: "核对失败：存在多个申请id",
  passed: "核对通过",
  duplicate_child: "核对失败：重复子订单",
  amount_mismatch: "核对失败：金额不一致",
};

type UploadResult = {
  status: keyof typeof statuses;
  requestedAmount: string;
  actualAmount: string;
  difference: string;
  fileAmountHigher: boolean;
};

export default function GongyiBaobeiInvoiceUploadsPage() {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const submission = useRef<{ file: File; signature: string; key: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [ruleIds, setRuleIds] = useState<number[]>([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const rules = trpc.invoice.listBytedanceRecognitionRules.useQuery();
  const list = trpc.invoice.listGongyiBaobeiUploads.useQuery({ page });
  const utils = trpc.useUtils();
  const availableRules = rules.data ?? [];
  const selectedRuleIds = availableRules.filter(rule => ruleIds.includes(rule.id)).map(rule => rule.id);

  function openUpload() {
    submission.current = null;
    form.current?.reset();
    setFile(null);
    setRuleIds([]);
    setRulesOpen(false);
    void rules.refetch();
    setResult(null);
    setError("");
    dialog.current?.showModal();
    dialogTitle.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy || !selectedRuleIds.length) return;
    const fields = new FormData(event.currentTarget);
    setRulesOpen(false);
    setBusy(true);
    try {
      if (!/\.csv$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
        throw new Error("请选择不超过 8 MB 的 CSV 文件");
      }
      const metadata = {
        invoiceTitle: fields.get("invoiceTitle"),
        taxNo: fields.get("taxNo"),
        shopName: fields.get("shopName"),
        invoiceAmount: fields.get("invoiceAmount"),
        ruleIds: selectedRuleIds,
      };
      const signature = JSON.stringify(metadata);
      if (!submission.current || submission.current.file !== file || submission.current.signature !== signature) {
        submission.current = { file, signature, key: createClientUuid() };
      }
      const response = await fetch("/api/invoices/gongyi-baobei/upload", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-Requested-With": "XMLHttpRequest",
          "X-Upload-Metadata": encodeURIComponent(JSON.stringify({ ...metadata, requestKey: submission.current.key })),
        },
        body: file,
      });
      if (!response.ok) {
        const failure = await response.json().catch(() => null);
        throw new Error(failure?.error || "上传失败，请重试");
      }
      setResult(await response.json());
      setPage(1);
      void utils.invoice.list.invalidate();
      void utils.invoice.listGongyiBaobeiUploads.invalidate();
      void utils.invoice.listGongyiBaobeiSellers.invalidate();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "上传失败，请重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="gongyi-baobei-invoice-page-title">
      <div className="page-heading page-heading-spaced">
        <Button asChild variant="ghost" size="icon" className="page-back-button">
          <Link to="/invoices" aria-label="返回开票记录">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
        </Button>
        <h1 id="gongyi-baobei-invoice-page-title" className="page-title">公益宝贝统计开票</h1>
      </div>
      <div className="meituan-invoice-uploads-row">
        <Button onClick={openUpload} aria-haspopup="dialog">上传开票文件</Button>
      </div>
      <InvoiceUploadDialog
        dialogRef={dialog}
        titleRef={dialogTitle}
        title="公益宝贝统计开票"
        preventCancel={busy || Boolean(result || error)}
      >
        {busy ? (
          <InvoiceProcessingStatus label="正在处理，请稍候…" />
        ) : result || error ? (
          <InvoiceUploadResult
            message={result?.status === "passed" ? "核对通过：已成功上传" : result ? statuses[result.status] : error}
            failed={result?.status !== "passed"}
            confirmLabel="确定"
            onConfirm={() => {
              if (error) {
                setError("");
                void rules.refetch();
                dialogTitle.current?.focus();
              } else {
                dialog.current?.close();
              }
            }}
          >
            {result?.status === "amount_mismatch" && (
              <dl className="space-y-1 text-sm">
                <div><dt className="inline">填写金额 </dt><dd className="inline">¥{result.requestedAmount}</dd></div>
                <div><dt className="inline">文件合计 </dt><dd className="inline">¥{result.actualAmount}</dd></div>
                <div><dt className="inline">差额 </dt><dd className="inline">文件金额{result.fileAmountHigher ? "多" : "少"} ¥{result.difference}</dd></div>
              </dl>
            )}
          </InvoiceUploadResult>
        ) : null}
        <form
          hidden={busy || Boolean(result || error)}
          ref={form}
          onSubmit={submit}
          className="ui-mt-4-space-y-5"
        >
          <div>
            <label htmlFor="gongyi-baobei-invoice-title" className="meituan-invoice-uploads-p block">发票抬头</label>
            <Input id="gongyi-baobei-invoice-title" name="invoiceTitle" required maxLength={200} pattern=".*\S.*" />
          </div>
          <div>
            <label htmlFor="gongyi-baobei-tax-no" className="meituan-invoice-uploads-p block">统一社会信用代码</label>
            <Input id="gongyi-baobei-tax-no" name="taxNo" required pattern="[0-9A-Za-z]{18}" maxLength={18} placeholder="请输入18位统一社会信用代码" />
          </div>
          <div>
            <label htmlFor="gongyi-baobei-shop-name" className="meituan-invoice-uploads-p block">店铺名称</label>
            <Input id="gongyi-baobei-shop-name" name="shopName" required maxLength={200} pattern=".*\S.*" />
          </div>
          <div>
            <label htmlFor="gongyi-baobei-invoice-amount" className="meituan-invoice-uploads-p block">申请开票金额（元）</label>
            <Input id="gongyi-baobei-invoice-amount" name="invoiceAmount" inputMode="decimal" pattern="[0-9]{1,16}(\.[0-9]{1,2})?" required />
          </div>
          <RecognitionRulePicker
            availableRules={availableRules}
            selectedRuleIds={selectedRuleIds}
            updateRuleIds={setRuleIds}
            rulesOpen={rulesOpen}
            setRulesOpen={setRulesOpen}
            isPending={rules.isPending}
            isError={rules.isError}
            isSuccess={rules.isSuccess}
            retry={() => void rules.refetch()}
          />
          <div>
            <p id="gongyi-baobei-file-label" className="meituan-invoice-uploads-p">开票文件（CSV，最大 8 MB）</p>
            <div className="meituan-invoice-uploads-row-flex">
              <Button
                type="button"
                variant="outline"
                aria-describedby="gongyi-baobei-file-label"
                className="ui-h-9-w-28"
                onClick={() => fileInput.current?.click()}
              >
                选择文件
              </Button>
              <span aria-live="polite" className="meituan-invoice-uploads-label">{file?.name || "未选择文件"}</span>
            </div>
            <input ref={fileInput} hidden type="file" accept=".csv" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          </div>
          <div className="meituan-invoice-uploads-row-flex-justify-end">
            <Button type="button" variant="outline" className="meituan-invoice-uploads-button" onClick={() => dialog.current?.close()}>
              关闭
            </Button>
            <Button type="submit" disabled={!file || !rules.isSuccess || !selectedRuleIds.length}>上传</Button>
          </div>
        </form>
      </InvoiceUploadDialog>
      <div className="invoice-success-section">
        <table aria-label="公益宝贝统计开票上传记录" className="meituan-invoice-uploads-table">
          <thead className="table-heading">
            <tr>
              <th scope="col" className="table-cell">上传时间</th>
              <th scope="col" className="table-cell">申请ID</th>
              <th scope="col" className="table-cell">发票抬头</th>
              <th scope="col" className="table-cell text-right">主订单数量</th>
              <th scope="col" className="table-cell text-right">子订单数量</th>
              <th scope="col" className="table-cell text-right">申请开票金额</th>
              <th scope="col" className="table-cell text-center">状态</th>
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map(row => (
              <tr key={row.id} className="ui-border-t-border-sky-100">
                <td className="table-cell text-xs">{row.uploadedAt}</td>
                <td className="table-cell break-all text-xs">{row.applicationId ?? "—"}</td>
                <td className="table-cell">{row.invoiceTitle}</td>
                <td className="table-cell text-right">{row.mainCount}</td>
                <td className="table-cell text-right">{row.childCount}</td>
                <td className="table-cell text-right">¥{row.requestedAmount}</td>
                <td className={`table-cell text-center ${row.status === "passed" ? "text-green-700" : "text-red-700"}`}>{statuses[row.status]}</td>
              </tr>
            ))}
            {!list.data?.items.length && (
              <tr>
                <td colSpan={7} className="meituan-invoice-uploads-td-p-5">
                  {list.isError ? "上传记录加载失败" : list.isPending ? "正在加载…" : "暂无上传记录"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <ListPagination page={page} total={list.data?.total} loading={list.isPending} onPageChange={setPage} />
    </section>
  );
}
