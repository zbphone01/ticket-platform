import type { MeituanInvoiceLine } from "../../db/schema";
import { cents, decimal } from "./meituanEligibility";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { Readable } from "node:stream";

function summarize(workbook: ExcelJS.Workbook, name: string, heading: string,
  fields: string[], visit: (fields: Record<string, string>, amount: string) => void) {
  const sheet = workbook.getWorksheet(name);
  if (!sheet) throw new Error(`缺少「${name}」工作表`);
  let column = 0;
  const columns = new Map<string, number>();
  let count = 0;
  let cents = 0n;
  sheet.eachRow(row => {
    const populated: number[] = [];
    row.eachCell((cell, index) => {
      if (cell.text.trim() || cell.formula) populated.push(index);
    });
    if (!populated.length) return;
    if (!column) {
      const matches = populated.filter(index =>
        row.getCell(index).text.trim().replaceAll("（", "(").replaceAll("）", ")") === heading);
      if (matches.length !== 1) throw new Error(`「${name}」需要唯一的「${heading}」列`);
      for (const field of fields) {
        const indices = populated.filter(index => row.getCell(index).text.trim() === field);
        if (indices.length !== 1) throw new Error(`「${name}」需要唯一的「${field}」列`);
        columns.set(field, indices[0]);
      }
      column = matches[0];
      return;
    }
    const cell = row.getCell(column);
    const raw = cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.text;
    const match = /^(-?)(\d{1,16})(?:\.(\d{1,2})0*)?$/.exec(String(raw ?? "").trim());
    if (!match) throw new Error(`「${name}」第${row.number}行的「${heading}」无效`);
    const absolute = BigInt(match[2]) * 100n + BigInt((match[3] || "").padEnd(2, "0"));
    cents += match[1] ? -absolute : absolute;
    const values = Object.fromEntries(Array.from(columns, ([field, index]) => [field, row.getCell(index).text.trim()]));
    if (!values["发票ID"]) throw new Error(`「${name}」第${row.number}行缺少发票ID`);
    visit(values, `${match[1]}${BigInt(match[2])}.${(match[3] || "").padEnd(2, "0")}`);
    count++;
  });
  if (!column) throw new Error(`「${name}」缺少表头`);
  const absolute = cents < 0n ? -cents : cents;
  if (absolute >= 10n ** 18n) throw new Error(`「${name}」金额超出范围`);
  const amount = `${cents < 0n ? "-" : ""}${absolute / 100n}.${String(absolute % 100n).padStart(2, "0")}`;
  return { count, amount };
}

export async function parseMeituanWorkbook(data: Buffer) {
  if (data.length > 8 * 1024 ** 2) throw new Error("文件超过 8 MB");
  const workbook = new ExcelJS.Workbook();
  let expanded = 0;
  const limit = 64 * 1024 ** 2;
  try {
    const archive = await JSZip.loadAsync(data);
    for (const entry of Object.values(archive.files)) {
      if (entry.dir) continue;
      const stream = new Readable({ read() {} }).wrap(entry.nodeStream());
      for await (const chunk of stream) {
        expanded += chunk.length;
        if (expanded > limit) throw new Error();
      }
    }
    await workbook.xlsx.read(Readable.from([data]));
  } catch {
    throw new Error(expanded > limit ? "工作簿解压后超过 64 MB" : "无法读取工作簿，请选择有效的美团统计 .xlsx 文件");
  }

  const lines = new Map<string, MeituanInvoiceLine>();
  const stores = new Map<string, Map<string, bigint>>();
  const invoice = summarize(workbook, "申请开票明细", "合计金额(元)",
    ["发票ID", "捐款人/单位", "纳税人识别号", "项目"], (row, amount) => {
      const invoiceId = row["发票ID"];
      if (lines.has(invoiceId)) throw new Error(`申请开票明细存在重复发票ID：${invoiceId}`);
      lines.set(invoiceId, { invoiceId, storeIds: [], donor: row["捐款人/单位"],
        taxNo: row["纳税人识别号"], project: row["项目"], amount });
      stores.set(invoiceId, new Map());
    });
  const donation = summarize(workbook, "捐赠账单明细", "金额(元)", ["发票ID", "门店ID"], (row, amount) => {
    const ids = stores.get(row["发票ID"]);
    if (!ids) throw new Error(`捐赠账单的发票ID在申请开票明细中不存在：${row["发票ID"]}`);
    const id = row["门店ID"];
    ids.set(id, (ids.get(id) ?? 0n) + cents(amount));
  });
  if (!lines.size) throw new Error("文件中没有开票请求");
  const details = Array.from(lines.values(), line => {
    const shares = Array.from(stores.get(line.invoiceId)!, ([storeId, value]) => ({ storeId, amount: decimal(value) }));
    return { ...line, storeIds: shares.map(s => s.storeId).filter(Boolean), shares };
  });
  return { invoiceCount: invoice.count, invoiceAmount: invoice.amount, details,
    donationCount: donation.count, donationAmount: donation.amount };
}
