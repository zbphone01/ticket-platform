import { ArrowLeft, ChevronDown } from "lucide-react";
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

export default function MeituanInvoiceUploadsPage() {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const requestKey = useRef("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const currentYear = Number(
    new Intl.DateTimeFormat("en", { timeZone: "Asia/Shanghai", year: "numeric" }).format(new Date()),
  );
  const [year, setYear] = useState(currentYear);
  const list = trpc.invoice.listMeituanUploads.useQuery({ page });
  const upload = trpc.invoice.uploadMeituanFile.useMutation();
  const utils = trpc.useUtils();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!file || busy) return;
    if (!/\.xlsx$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
      setError("请选择不超过 8 MB 的 .xlsx 文件");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await upload.mutateAsync({ requestKey: requestKey.current, year, data: await encodeFile(file) });
      dialog.current?.close();
      setPage(1);
      await Promise.all([
        utils.invoice.listMeituanUploads.invalidate(),
        utils.invoice.list.invalidate(),
        utils.dashboard.meituanMerchantSummary.invalidate(),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "上传失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  function openUpload() {
    dialog.current?.querySelector("form")?.reset();
    setYear(currentYear);
    setFile(null);
    setError("");
    dialog.current?.showModal();
    dialogTitle.current?.focus();
  }

  return (
    <section aria-label="美团统计开票">
      <div className="page-heading page-heading-spaced">
        <Button asChild variant="ghost" size="icon" className="page-back-button">
          <Link to="/invoices" aria-label="返回开票记录">
            <ArrowLeft className="icon-small" aria-hidden="true" />
          </Link>
        </Button>
        <h1 className="page-title">美团统计开票</h1>
      </div>
      <div className="meituan-invoice-uploads-row">
        <Button onClick={openUpload} aria-haspopup="dialog">
          上传开票文件
        </Button>
      </div>
      {upload.isSuccess && <p role="status" className="help-text">上传已受理，可在开票记录查看查询进度。</p>}
      <dialog
        ref={dialog}
        aria-labelledby="meituan-invoice-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        className="meituan-invoice-uploads-dialog"
      >
        <h2 ref={dialogTitle} tabIndex={-1} id="meituan-invoice-title" className="section-title">
          美团统计开票
        </h2>
        <form onSubmit={submit} className="ui-mt-4-space-y-5">
          <div>
            <p id="meituan-year-label" className="meituan-invoice-uploads-p">
              请选择开票的年份
            </p>
            <div className="ui-relative-w-fit">
              <select
                aria-labelledby="meituan-year-label"
                value={year}
                disabled={busy}
                onChange={(event) => setYear(Number(event.target.value))}
                className="meituan-invoice-uploads-select"
              >
                {[currentYear, currentYear - 1, currentYear - 2].map((value) => (
                  <option key={value} value={value}>
                    {value} 年
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" className="meituan-invoice-uploads-chevron-down" />
            </div>
          </div>
          <div>
            <p id="meituan-file-label" className="meituan-invoice-uploads-p">
              请上传美团统计开票用文件
            </p>
            <div className="meituan-invoice-uploads-row-flex">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                aria-describedby="meituan-file-label"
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
              accept=".xlsx"
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
                // 每次选文件生成新的提交标识，同一次上传失败后重试时复用。
                requestKey.current = createClientUuid();
              }}
            />
          </div>
          {error && (
            <p role="alert" className="ui-text-sm-text-red-700">
              {error}
            </p>
          )}
          <div className="meituan-invoice-uploads-row-flex-justify-end">
            <Button
              type="button"
              disabled={busy}
              onClick={() => dialog.current?.close()}
              variant="outline"
              className="meituan-invoice-uploads-button"
            >
              关闭
            </Button>
            <Button type="submit" disabled={!file || busy}>
              {busy ? "上传中…" : "上传"}
            </Button>
          </div>
        </form>
      </dialog>
      <div className="invoice-success-section">
        <table className="meituan-invoice-uploads-table">
          <thead className="table-heading">
            <tr>
              <th scope="col" className="table-cell">
                上传时间
              </th>
              <th scope="col" className="table-cell text-center">
                申请开票明细数
              </th>
              <th scope="col" className="table-cell text-center">
                申请开票金额
              </th>
              <th scope="col" className="table-cell text-center">
                捐赠账单明细数
              </th>
              <th scope="col" className="table-cell text-center">
                捐赠账单金额
              </th>
              <th scope="col" className="table-cell text-center">
                上传状态
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data?.items.map((row) => (
              <tr key={row.id} className="ui-border-t-border-sky-100">
                <td className="table-cell text-xs">
                  {row.uploadedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}
                </td>
                <td className="table-cell text-center">{row.invoiceCount}</td>
                <td className="table-cell text-center">¥{row.invoiceAmount}</td>
                <td className="table-cell text-center">{row.donationCount}</td>
                <td className="table-cell text-center">¥{row.donationAmount}</td>
                <td className="meituan-invoice-uploads-td text-center">上传成功</td>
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
