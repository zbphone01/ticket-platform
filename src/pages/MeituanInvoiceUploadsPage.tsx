import { ArrowLeft } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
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
  const requestKey = useRef("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = trpc.invoice.listMeituanUploads.useQuery();
  const upload = trpc.invoice.uploadMeituanFile.useMutation();
  const utils = trpc.useUtils();
  const issue = trpc.invoice.issueMeituanInvoice.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.invoice.listMeituanUploads.invalidate(), utils.invoice.list.invalidate()]);
    },
  });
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
      await upload.mutateAsync({ requestKey: requestKey.current, data: await encodeFile(file) });
      dialog.current?.close();
      await list.refetch();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "上传失败，请重试");
    } finally {
      setBusy(false);
    }
  }
  function openUpload() {
    dialog.current?.querySelector("form")?.reset();
    setFile(null);
    setError("");
    dialog.current?.showModal();
  }

  return (
    <section aria-label="美团统计开票">
      <div className="mb-5 flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" className="rounded-lg text-slate-500 hover:bg-white hover:text-sky-700">
          <Link to="/invoices" aria-label="返回开票记录"><ArrowLeft className="size-4" /></Link>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">美团统计开票</h1>
      </div>
      <div className="mb-4 flex justify-end">
        <Button onClick={openUpload} aria-haspopup="dialog">上传开票文件</Button>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby="meituan-invoice-title"
        onCancel={(event) => { if (busy) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-sky-100 bg-white p-5 shadow-2xl backdrop:bg-slate-950/35"
      >
        <h2 id="meituan-invoice-title" className="text-lg font-semibold text-slate-900">美团统计开票</h2>
        <form onSubmit={submit} className="mt-4 space-y-5">
          <label className="block text-sm font-medium text-slate-700">
            <span className="mb-2 block">请上传美团统计开票用文件</span>
            <input
              type="file" accept=".xlsx" required disabled={busy} onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setError("");
                requestKey.current = createClientUuid();
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:h-9 file:cursor-pointer file:rounded-md file:border file:border-solid file:border-border file:bg-background file:px-4 file:font-medium file:text-foreground file:transition-colors hover:file:bg-accent hover:file:text-accent-foreground"
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="submit" disabled={!file || busy}>{busy ? "上传中…" : "上传"}</Button>
            <Button
              type="button" disabled={busy} onClick={() => dialog.current?.close()}
              variant="outline"
              className="border-red-200 bg-red-50 text-red-700 hover:bg-red-100 hover:text-red-800"
            >
              关闭
            </Button>
          </div>
        </form>
      </dialog>
      {issue.error && <p role="alert" className="mb-3 text-sm text-red-700">{issue.error.message}</p>}
      <div className="overflow-x-auto rounded-2xl border border-sky-100 bg-white">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <thead className="bg-sky-50 text-slate-600"><tr>
            {["上传时间", "申请开票明细数", "申请开票金额", "捐赠账单明细数", "捐赠账单金额", "状态"].map(
              title => <th scope="col" key={title} className="px-5 py-3">{title}</th>
            )}
          </tr></thead>
          <tbody>
            {list.data?.map(row => <tr key={row.id} className="border-t border-sky-100">
              <td className="px-5 py-3">{row.uploadedAt.toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })}</td>
              <td className="px-5 py-3">{row.invoiceCount}</td>
              <td className="px-5 py-3">¥{row.invoiceAmount}</td>
              <td className="px-5 py-3">{row.donationCount}</td>
              <td className="px-5 py-3">¥{row.donationAmount}</td>
              <td className="px-5 py-3">
                {row.invoiceRequestId ? (
                  <Link className="text-green-700 hover:underline" to={`/invoices/${row.invoiceRequestId}/success`}>开票成功</Link>
                ) : row.invoiceAmount !== row.donationAmount ? "金额不一致" : !row.hasDetails ? "待补充明细" : (
                  <Button size="sm" disabled={issue.isPending} onClick={() => issue.mutate({ uploadId: row.id })}>
                    开票
                  </Button>
                )}
              </td>
            </tr>)}
            {(list.error || !list.data?.length) && <tr><td colSpan={6} className="p-5 text-center text-slate-600">
              {list.error ? "加载失败：" + list.error.message : list.isLoading ? "正在加载…" : "暂无上传记录"}
            </td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
