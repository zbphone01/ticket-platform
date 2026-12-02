import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import type { Connection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { meituanInvoiceUploads as uploads, type MeituanInvoiceLine } from "../../db/schema";
import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import { authedQuery } from "../middleware";
import { createMysqlConnection, getDb } from "../queries/connection";
import { cents, classify, decimal } from "./meituanEligibility";
import { saveInvoicePlatformAllocations } from "./invoicePlatformAllocations";
import { allocateInvoiceRequestNo } from "./invoiceRequestNo";
import { parseMeituanWorkbook } from "./meituanWorkbook";
import { loadTicketInformationSettingsSnapshot } from "./ticketSettings";

export const listMeituanUploads = authedQuery.input(z.object({ page: z.number().int().positive().max(2147483647) })).query(async ({ input }) => {
  const db = getDb();
  const total = await db.$count(uploads);
  const items = await db.select({
    id: uploads.id, uploadedAt: uploads.uploadedAt, invoiceYear: uploads.invoiceYear,
    invoiceCount: uploads.invoiceCount, invoiceAmount: uploads.invoiceAmount,
    donationCount: uploads.donationCount, donationAmount: uploads.donationAmount,
  }).from(uploads).orderBy(desc(uploads.uploadedAt), desc(uploads.id))
    .limit(LIST_PAGE_SIZE).offset((input.page - 1) * LIST_PAGE_SIZE);
  return { items, total };
});

async function transaction<T>(work: (db: Connection) => Promise<T>) {
  const db = await createMysqlConnection();
  try {
    await db.beginTransaction();
    const result = await work(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
}

async function checkBalances(db: Connection, year: number, lines: MeituanInvoiceLine[]) {
  const ids = [...new Set(lines.flatMap(line => line.storeIds))].sort();
  const balances = new Map<string, bigint>();
  if (ids.length) {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT merchant_id, income - invoiced_amount AS balance FROM meituan_invoice_summaries
        WHERE recognition_year = ? AND merchant_id IN (?) ORDER BY merchant_id FOR UPDATE`, [year, ids]);
    for (const row of rows) balances.set(row.merchant_id, cents(row.balance));
  }
  classify(lines, balances);
}

const eligible = (line: MeituanInvoiceLine) => !line.reason && !line.excluded;
const totalAmount = (lines: MeituanInvoiceLine[]) => decimal(lines.reduce((sum, line) => sum + cents(line.amount), 0n));

export const uploadMeituanFile = authedQuery.input(z.object({
  requestKey: z.string().uuid(),
  year: z.number().int().refine(year => {
    const current = Number(new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Shanghai" }).format(new Date()));
    return year <= current && year >= current - 2;
  }, "请选择当前年度或前两个年度"),
  data: z.string().min(1).max(4 * Math.ceil(8 * 1024 * 1024 / 3)),
})).mutation(async ({ input, ctx }) => {
  const summary = await parseMeituanWorkbook(Buffer.from(input.data, "base64")).catch(error => {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  });
  return transaction(async db => {
    const [upload] = await db.execute<ResultSetHeader>(
      `INSERT INTO meituan_invoice_uploads (request_key, invoice_year, invoice_count, invoice_amount, donation_count, donation_amount)
       VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [input.requestKey, input.year, summary.invoiceCount, summary.invoiceAmount, summary.donationCount, summary.donationAmount]);
    const [[batch]] = await db.execute<RowDataPacket[]>(
      "SELECT invoice_request_id, invoice_year FROM meituan_invoice_uploads WHERE id = ? FOR UPDATE", [upload.insertId]);
    if (batch.invoice_request_id) return { requestId: Number(batch.invoice_request_id) };
    if (!batch.invoice_year) throw new TRPCError({ code: "CONFLICT", message: "历史文件请重新上传" });
    const lines = summary.details;
    await checkBalances(db, input.year, lines);
    const donors = new Map<string, string>();
    for (const line of lines) {
      if (line.donor.length > 255) throw new TRPCError({ code: "BAD_REQUEST", message: "捐款人/单位超过255个字符" });
      if (line.donor) for (const store of line.storeIds) donors.set(store, line.donor);
    }
    for (const [store, donor] of donors) {
      await db.execute("UPDATE meituan_invoice_summaries SET merchant_name = ? WHERE recognition_year = ? AND merchant_id = ?",
        [donor, input.year, store]);
    }
    const status = lines.every(eligible) ? "pending_review" : "pending_confirmation";
    const settings = await loadTicketInformationSettingsSnapshot(db);
    const [request] = await db.execute<ResultSetHeader>(
      `INSERT INTO invoice_requests (request_no, idempotency_key, source, invoice_method, lookup_method,
        requested_amount, applicant_id, applicant_name, status, auto_fill_project_info_snapshot,
        auto_fill_donation_date_snapshot, ticket_code_snapshot, reviewer_mode_snapshot, custom_reviewer_snapshot, payee_snapshot)
       VALUES (?, ?, 'platform', 'meituan', 'meituan_file', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [await allocateInvoiceRequestNo(db), `meituan-upload-${upload.insertId}`, summary.invoiceAmount,
        ctx.user.id, ctx.user.name || ctx.user.username, status, settings.autoFillProjectInfo, settings.autoFillDonationDate,
        settings.ticketCode, settings.reviewerMode, settings.customReviewer, settings.payee]);
    await db.execute("UPDATE meituan_invoice_uploads SET invoice_request_id = ?, details = ? WHERE id = ?",
      [request.insertId, JSON.stringify(lines), upload.insertId]);
    return { requestId: request.insertId };
  });
});

export async function getMeituanLines(requestId: number) {
  const [row] = await getDb().select({ details: uploads.details }).from(uploads)
    .where(eq(uploads.invoiceRequestId, requestId)).limit(1);
  if (!row?.details) throw new TRPCError({ code: "NOT_FOUND", message: "未找到美团开票明细" });
  return row.details;
}

export const processMeituanRequest = authedQuery.input(z.object({
  requestId: z.number().int().positive(), action: z.enum(["submit", "cancel", "issue", "reject"]),
})).mutation(({ input: { requestId, action }, ctx }) => transaction(async db => {
  const [[request]] = await db.execute<RowDataPacket[]>(
    "SELECT status, applicant_id FROM invoice_requests WHERE id = ? AND invoice_method = 'meituan' FOR UPDATE", [requestId]);
  if (!request) throw new TRPCError({ code: "NOT_FOUND", message: "未找到美团开票请求" });
  const review = action === "issue" || action === "reject";
  if (review ? !["finance", "admin"].includes(ctx.user.role) : Number(request.applicant_id) !== Number(ctx.user.id)) {
    throw new TRPCError({ code: "FORBIDDEN", message: review ? "仅财务或管理员可审核" : "仅申请人可确认或取消" });
  }
  if (request.status !== (review ? "pending_review" : "pending_confirmation")) {
    throw new TRPCError({ code: "CONFLICT", message: "状态已变化，请刷新页面" });
  }
  const [[batch]] = await db.execute<RowDataPacket[]>(
    "SELECT id, invoice_year, details FROM meituan_invoice_uploads WHERE invoice_request_id = ? FOR UPDATE", [requestId]);
  if (!batch?.invoice_year) throw new TRPCError({ code: "CONFLICT", message: "历史批次不支持此操作" });
  const lines: MeituanInvoiceLine[] = typeof batch.details === "string" ? JSON.parse(batch.details) : batch.details;
  let status: string;
  if (action === "cancel") {
    status = "cancelled";
  } else if (action === "reject") {
    status = "pending_confirmation";
  } else {
    const selected = lines.filter(eligible);
    if (!selected.length) throw new TRPCError({ code: "CONFLICT", message: "没有可开票条目" });
    await checkBalances(db, batch.invoice_year, selected);
    if (!selected.every(eligible)) {
      status = "pending_confirmation";
    } else if (action === "submit") {
      for (const line of lines) if (line.reason) line.excluded = true;
      status = "pending_review";
      await db.execute("UPDATE invoice_requests SET requested_amount = ? WHERE id = ?", [totalAmount(selected), requestId]);
    } else {
      const [platforms] = await db.execute<RowDataPacket[]>(
        "SELECT platform_id, name FROM fundraising_platforms WHERE TRIM(name) = ? LIMIT 2", ["美团公益"]);
      if (platforms.length !== 1) {
        throw new TRPCError({ code: "CONFLICT", message: "无法唯一确定美团公益平台，请核对公益平台配置后重新确认开票" });
      }
      const invoiceAmount = totalAmount(selected);
      await saveInvoicePlatformAllocations(db, requestId, [{
        platformId: platforms[0].platform_id,
        name: platforms[0].name,
        amount: invoiceAmount,
      }]);
      const amounts = new Map<string, bigint>();
      for (const line of selected) for (const share of line.shares!) {
        amounts.set(share.storeId, (amounts.get(share.storeId) ?? 0n) + cents(share.amount));
      }
      for (const [store, amount] of amounts) {
        await db.execute("UPDATE meituan_invoice_summaries SET invoiced_amount = invoiced_amount + ? WHERE recognition_year = ? AND merchant_id = ?",
          [decimal(amount), batch.invoice_year, store]);
      }
      status = "invoice_success";
      await db.execute(`UPDATE invoice_requests SET invoice_amount = ?, reviewer_id = ?, reviewer_account = ?,
        reviewed_at = NOW(), invoiced_at = NOW() WHERE id = ?`, [invoiceAmount, ctx.user.id, ctx.user.username, requestId]);
    }
  }
  await db.execute("UPDATE invoice_requests SET status = ? WHERE id = ?", [status, requestId]);
  await db.execute("UPDATE meituan_invoice_uploads SET details = ? WHERE id = ?", [JSON.stringify(lines), batch.id]);
  return { status };
}));
