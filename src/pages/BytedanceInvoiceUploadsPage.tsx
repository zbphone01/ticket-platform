import { ArrowLeft } from "lucide-react";
import { InvoiceProcessingStatus } from "../components/InvoiceProcessingStatus";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import ListPagination from "../components/ListPagination";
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
  const [expanded, setExpanded] = useState(false);
  const visibleBills = expanded ? bills : bills.slice(0, 2);
  return (
    <div className="text-xs">
      {visibleBills.map(bill => (
        <div key={bill.billId}>
          <span className={bill.failed ? "text-red-700" : undefined}>
            {bill.billId}{bill.failed && <span className="sr-only">，账单核对失败</span>}
          </span>（{bill.declaredCount}条/￥{bill.declaredAmount}）
        </div>
      ))}
      {bills.length > 2 && (
        <button
          type="button"
          aria-expanded={expanded}
          className="mt-1 text-sky-700 hover:underline"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? "收起" : `更多${bills.length - 2}条订单`}
        </button>
      )}
    </div>
  );
}

export default function BytedanceInvoiceUploadsPage() {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestKey = useRef("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const list = trpc.invoice.listBytedanceUploads.useQuery({ page });
  const upload = trpc.invoice.uploadBytedanceFile.useMutation();
  const utils = trpc.useUtils();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || busy || upload.isSuccess) return;
    setBusy(true);
    setError("");
    try {
      if (!/\.zip$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
        throw new Error("请选择不超过 8 MB 的 .zip 文件");
      }
      await upload.mutateAsync({ requestKey: requestKey.current, data: await encodeFile(file) });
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
    setError("");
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
      <dialog
        ref={dialog}
        aria-labelledby="bytedance-invoice-title"
        onCancel={(event) => {
          if (busy || error || upload.isSuccess) event.preventDefault();
        }}
        className="meituan-invoice-uploads-dialog"
      >
        <h2 ref={dialogTitle} tabIndex={-1} id="bytedance-invoice-title" className="section-title">
          字节统计开票
        </h2>
        {busy ? (
          <InvoiceProcessingStatus label="正在处理，请稍候…" />
        ) : upload.isSuccess || error ? (
          <div className="ui-mt-4-space-y-5">
            {upload.isSuccess ? (
              <p role="status" className="text-sm">已保存 {upload.data.count} 个账单，点击确定查看核对结果。</p>
            ) : (
              <p role="alert" className="ui-text-sm-text-red-700">{error}</p>
            )}
            <div className="meituan-invoice-uploads-row-flex-justify-end">
              <Button type="button" autoFocus onClick={confirmResult}>确定</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="ui-mt-4-space-y-5">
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
              <Button type="submit" disabled={!file}>
                上传
              </Button>
            </div>
          </form>
        )}
      </dialog>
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
