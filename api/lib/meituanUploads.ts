import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import type { Connection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { z } from "zod";
import { meituanInvoiceUploads as uploads, type MeituanInvoiceLine } from "../../db/schema";
import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import { authedQuery } from "../middleware";
import { createMysqlConnection, getDb } from "../queries/connection";
import { cents, classify, decimal, planPartialShares } from "./meituanEligibility";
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
    await db.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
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

async function readBalances(db: Connection, year: number, lines: MeituanInvoiceLine[], lock: boolean) {
  const ids = [...new Set(lines.flatMap(line => line.storeIds))].sort();
  const balances = new Map<string, bigint>();
  if (ids.length) {
    const [rows] = await db.query<RowDataPacket[]>(
      `SELECT merchant_id, income - invoiced_amount - pending_review_amount AS balance FROM meituan_invoice_summaries
        WHERE recognition_year = ? AND merchant_id IN (?) ORDER BY merchant_id${lock ? " FOR UPDATE" : ""}`, [year, ids]);
    for (const row of rows) balances.set(row.merchant_id, cents(row.balance));
  }
  return balances;
}

async function readClaims(db: Connection, lines: MeituanInvoiceLine[], ownRequestId = 0) {
  if (!lines.length) return new Map<string, string>();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT invoice_id, status FROM meituan_issued_invoices
      WHERE invoice_id IN (?) AND (invoice_request_id <> ? OR status = 'invoiced')`,
    [lines.map(line => line.invoiceId), ownRequestId]);
  return new Map<string, string>(rows.map(row => [row.invoice_id, row.status]));
}

async function planBatch(db: Connection, year: number, lines: MeituanInvoiceLine[], lock: boolean) {
  const balances = await readBalances(db, year, lines, lock);
  for (const line of lines) {
    delete line.excluded;
    delete line.submittedShares;
  }
  // 先为可全额开票的发票分配余额，再用余量计算部分开票，避免部分开票挤占全额条目的额度。
  classify(lines, balances, await readClaims(db, lines));
  const allocations = planPartialShares(lines, balances);
  for (const line of lines) line.availableShares = allocations.get(line.invoiceId);
  return allocations;
}

function submittedLine(line: MeituanInvoiceLine): MeituanInvoiceLine {
  if (!line.submittedShares) return line;
  const amount = decimal(line.submittedShares.reduce((sum, share) => sum + cents(share.amount), 0n));
  return { ...line, amount, shares: line.submittedShares, storeIds: line.submittedShares.map(share => share.storeId) };
}

const eligible = (line: MeituanInvoiceLine) => !line.reason && !line.excluded;
const totalAmount = (lines: MeituanInvoiceLine[]) => decimal(lines.reduce((sum, line) => sum + cents(line.amount), 0n));

function amountsByStore(lines: MeituanInvoiceLine[]) {
  const amounts = new Map<string, bigint>();
  for (const line of lines) for (const share of line.shares ?? []) {
    amounts.set(share.storeId, (amounts.get(share.storeId) ?? 0n) + cents(share.amount));
  }
  return amounts;
}

async function changeReservedAmounts(db: Connection, year: number, amounts: Map<string, bigint>, release = false) {
  for (const [store, amount] of amounts) {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE meituan_invoice_summaries SET pending_review_amount = pending_review_amount + ?
       WHERE recognition_year = ? AND merchant_id = ? AND pending_review_amount + ? >= 0`,
      [decimal(release ? -amount : amount), year, store, decimal(release ? -amount : amount)]);
    if (result.affectedRows !== 1) throw new TRPCError({ code: "CONFLICT", message: "美团门店待审核金额异常" });
  }
}

async function reserveBatch(db: Connection, year: number, requestId: number, lines: MeituanInvoiceLine[]) {
  const rows = [...lines].sort((a, b) => a.invoiceId.localeCompare(b.invoiceId))
    .map(line => [line.invoiceId, requestId, line.amount, "pending_review"]);
  try {
    await db.query(
      "INSERT INTO meituan_issued_invoices (invoice_id, invoice_request_id, invoice_amount, status) VALUES ?",
      [rows]);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ER_DUP_ENTRY") return false;
    throw error;
  }
  await changeReservedAmounts(db, year, amountsByStore(lines));
  return true;
}

async function releaseClaims(db: Connection, requestId: number, lines: MeituanInvoiceLine[]) {
  const [result] = await db.execute<ResultSetHeader>(
    "DELETE FROM meituan_issued_invoices WHERE invoice_request_id = ? AND status = 'pending_review'", [requestId]);
  if (result.affectedRows !== lines.length) throw new TRPCError({ code: "CONFLICT", message: "美团发票待审核占用异常" });
}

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
  if (summary.details.some(line => line.donor.length > 255)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "捐款人/单位超过255个字符" });
  }
  const result = await transaction(async db => {
    const [upload] = await db.execute<ResultSetHeader>(
      `INSERT INTO meituan_invoice_uploads (request_key, invoice_year, invoice_count, invoice_amount, donation_count, donation_amount)
       VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`,
      [input.requestKey, input.year, summary.invoiceCount, summary.invoiceAmount, summary.donationCount, summary.donationAmount]);
    const [[batch]] = await db.execute<RowDataPacket[]>(
      "SELECT invoice_request_id, invoice_year FROM meituan_invoice_uploads WHERE id = ? FOR UPDATE", [upload.insertId]);
    if (batch.invoice_request_id) return { requestId: Number(batch.invoice_request_id) };
    if (!batch.invoice_year) throw new TRPCError({ code: "CONFLICT", message: "历史文件请重新上传" });
    const lines = summary.details;
    const settings = await loadTicketInformationSettingsSnapshot(db);
    const [request] = await db.execute<ResultSetHeader>(
      `INSERT INTO invoice_requests (request_no, idempotency_key, source, invoice_method, lookup_method,
        requested_amount, applicant_id, applicant_name, status, auto_fill_project_info_snapshot,
        auto_fill_donation_date_snapshot, ticket_code_snapshot, reviewer_mode_snapshot, custom_reviewer_snapshot, payee_snapshot)
       VALUES (?, ?, 'platform', 'meituan', 'meituan_file', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [await allocateInvoiceRequestNo(db), `meituan-upload-${upload.insertId}`, summary.invoiceAmount,
        ctx.user.id, ctx.user.name || ctx.user.username, "queued", settings.autoFillProjectInfo, settings.autoFillDonationDate,
        settings.ticketCode, settings.reviewerMode, settings.customReviewer, settings.payee]);
    await db.execute("UPDATE meituan_invoice_uploads SET invoice_request_id = ?, details = ? WHERE id = ?",
      [request.insertId, JSON.stringify(lines), upload.insertId]);
    await db.execute("INSERT INTO meituan_lookup_tasks (request_id) VALUES (?)", [request.insertId]);
    return { requestId: request.insertId };
  });
  void drainMeituanQueue();
  return result;
});

let draining = false;
async function drainMeituanQueue() {
  if (draining) return;
  draining = true;
  let db: Connection | undefined;
  try {
    db = await createMysqlConnection();
    const [[lock]] = await db.query<RowDataPacket[]>("SELECT GET_LOCK('ticket_meituan_lookup', 0) AS acquired");
    if (!lock.acquired) return;
    while (true) {
      const [[task]] = await db.query<RowDataPacket[]>("SELECT request_id, attempts FROM meituan_lookup_tasks ORDER BY request_id LIMIT 1");
      if (!task) break;
      await db.beginTransaction();
      try {
        const [[batch]] = await db.execute<RowDataPacket[]>(
          "SELECT invoice_year, details FROM meituan_invoice_uploads WHERE invoice_request_id = ? FOR UPDATE", [task.request_id]);
        const lines: MeituanInvoiceLine[] = typeof batch.details === "string" ? JSON.parse(batch.details) : batch.details;
        await planBatch(db, batch.invoice_year, lines, false);
        const donors = new Map<string, string>();
        for (const line of lines) {
          if (line.donor) for (const store of line.storeIds) donors.set(store, line.donor);
        }
        for (const [store, donor] of donors) {
          await db.execute("UPDATE meituan_invoice_summaries SET merchant_name = ? WHERE recognition_year = ? AND merchant_id = ?",
            [donor, batch.invoice_year, store]);
        }
        await db.execute("UPDATE meituan_invoice_uploads SET details = ? WHERE invoice_request_id = ?", [JSON.stringify(lines), task.request_id]);
        await db.execute("UPDATE invoice_requests SET status = 'pending_confirmation' WHERE id = ? AND status = 'queued'", [task.request_id]);
        await db.execute("DELETE FROM meituan_lookup_tasks WHERE request_id = ?", [task.request_id]);
        await db.commit();
      } catch (error) {
        await db.rollback();
        console.error("美团开票查询失败", task.request_id, error instanceof Error ? error.name : "DatabaseError");
        await db.beginTransaction();
        if (task.attempts >= 2) {
          await db.execute("UPDATE invoice_requests SET status = 'match_failed', failure_message = '美团开票查询失败，请重试' WHERE id = ? AND status = 'queued'", [task.request_id]);
          await db.execute("DELETE FROM meituan_lookup_tasks WHERE request_id = ?", [task.request_id]);
        } else {
          await db.execute("UPDATE meituan_lookup_tasks SET attempts = attempts + 1 WHERE request_id = ?", [task.request_id]);
        }
        await db.commit();
        break;
      }
    }
  } catch (error) {
    console.error("美团查询队列暂不可用", error instanceof Error ? error.name : "DatabaseError");
  } finally {
    try { await db?.end(); } finally { draining = false; }
  }
}

export function startMeituanLookupWorker() {
  void drainMeituanQueue();
  setInterval(() => void drainMeituanQueue(), 30_000).unref();
}

export async function retryMeituanLookup(requestId: number, applicantId: number) {
  await transaction(async db => {
    const [result] = await db.execute<ResultSetHeader>(
      `UPDATE invoice_requests SET status = 'queued', failure_message = NULL
       WHERE id = ? AND applicant_id = ? AND invoice_method = 'meituan' AND status = 'match_failed'`,
      [requestId, applicantId]);
    if (!result.affectedRows) throw new TRPCError({ code: "CONFLICT", message: "仅申请人可重试失败的美团查询" });
    await db.execute("INSERT INTO meituan_lookup_tasks (request_id) VALUES (?)", [requestId]);
  });
  void drainMeituanQueue();
}

export async function getMeituanLines(requestId: number, status: string) {
  const [row] = await getDb().select({ details: uploads.details, year: uploads.invoiceYear }).from(uploads)
    .where(eq(uploads.invoiceRequestId, requestId)).limit(1);
  if (!row?.details) throw new TRPCError({ code: "NOT_FOUND", message: "未找到美团开票明细" });
  return status === "pending_review" || status === "invoice_success"
    ? row.details.map(submittedLine) : row.details;
}

function decision(line: MeituanInvoiceLine) {
  const shares = line.reason ? line.availableShares : line.shares;
  return JSON.stringify([line.invoiceId, line.reason || "", line.amount, line.availableAmount || "",
    (shares ?? []).map(share => [share.storeId, share.amount])]);
}

export function snapshotToken(lines: MeituanInvoiceLine[]) {
  return createHash("sha256").update(JSON.stringify(lines.map(decision))).digest("hex");
}

export const processMeituanRequest = authedQuery.input(z.object({
  requestId: z.number().int().positive(),
  action: z.enum(["submit", "submit_available", "cancel", "issue", "reject"]),
  expectedSnapshot: z.string().length(64).optional(),
  expectedAmount: z.string().regex(/^\d{1,16}\.\d{2}$/).optional(),
})).mutation(({ input: { requestId, action, expectedAmount, expectedSnapshot }, ctx }) => transaction(async db => {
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
  const submitted = review ? lines.filter(eligible).map(line => ({ ...submittedLine(line) })) : [];
  const reservedAmounts = amountsByStore(submitted);
  if (review) {
    // 在同一事务中释放本批预占；审核通过时按送审快照转入已开票。
    await changeReservedAmounts(db, batch.invoice_year, reservedAmounts, true);
  }
  let status: string;
  if (action === "cancel") {
    status = "cancelled";
  } else if (action === "reject") {
    await releaseClaims(db, requestId, submitted);
    await planBatch(db, batch.invoice_year, lines, true);
    status = "pending_confirmation";
  } else if (action === "submit" || action === "submit_available") {
    const previous = lines.map(decision);
    const oldToken = snapshotToken(lines);
    const refresh = async (message: string) => {
      await db.execute("UPDATE meituan_invoice_uploads SET details = ? WHERE id = ?", [JSON.stringify(lines), batch.id]);
      return { status: "pending_confirmation", message };
    };
    const partialShares = await planBatch(db, batch.invoice_year, lines, true);
    const changed = lines.filter((line, index) => decision(line) !== previous[index]);
    if (changed.length || oldToken !== expectedSnapshot) {
      const ids = changed.slice(0, 5).map(line => line.invoiceId).join("、");
      return refresh(ids ? `共 ${changed.length} 张发票的占用或分摊已变化（${ids}），请核对最新明细后重新送审` : "快照已更新，请重新核对后送审");
    }
    const submission = lines.map(line => {
      if (!line.reason) return line;
      const shares = action === "submit_available" ? partialShares.get(line.invoiceId) : undefined;
      return shares ? { ...line, submittedShares: shares, reason: "" } : { ...line, excluded: true };
    });
    const selected = submission.filter(eligible).map(submittedLine);

    const amount = totalAmount(selected);
    if (!selected.length || expectedAmount !== amount) {
      return refresh(selected.length ? "可送审金额不符，请核对最新明细" : "复核完成，当前没有可送审条目");
    }
    if (!await reserveBatch(db, batch.invoice_year, requestId, selected)) {
      await planBatch(db, batch.invoice_year, lines, true);
      return refresh("美团发票 ID 已被其他请求占用，请重新核对最新明细");
    }
    status = "pending_review";
    await db.execute("UPDATE meituan_invoice_uploads SET details = ? WHERE id = ?", [JSON.stringify(submission), batch.id]);
    await db.execute("UPDATE invoice_requests SET requested_amount = ? WHERE id = ?", [amount, requestId]);
  } else {
    const selected = submitted;
    if (!selected.length) throw new TRPCError({ code: "CONFLICT", message: "没有可开票条目" });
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
    const [claims] = await db.query<ResultSetHeader>(
      `UPDATE meituan_issued_invoices SET status = 'invoiced', invoiced_at = NOW()
       WHERE invoice_request_id = ? AND status = 'pending_review' AND invoice_id IN (?)`,
      [requestId, selected.map(line => line.invoiceId)]);
    if (claims.affectedRows !== selected.length) throw new TRPCError({ code: "CONFLICT", message: "美团发票待审核占用异常" });
    for (const [store, amount] of reservedAmounts) {
      await db.execute("UPDATE meituan_invoice_summaries SET invoiced_amount = invoiced_amount + ? WHERE recognition_year = ? AND merchant_id = ?",
        [decimal(amount), batch.invoice_year, store]);
    }
    status = "invoice_success";
    await db.execute(`UPDATE invoice_requests SET invoice_amount = ?, reviewer_id = ?, reviewer_account = ?,
      reviewed_at = NOW(), invoiced_at = NOW() WHERE id = ?`, [invoiceAmount, ctx.user.id, ctx.user.username, requestId]);
  }
  if (status === "pending_confirmation") {
    await db.execute("UPDATE invoice_requests SET status = ?, requested_amount = ? WHERE id = ?",
      [status, totalAmount(lines), requestId]);
  } else {
    await db.execute("UPDATE invoice_requests SET status = ? WHERE id = ?", [status, requestId]);
  }
  if (action === "reject") {
    await db.execute("UPDATE meituan_invoice_uploads SET details = ? WHERE id = ?", [JSON.stringify(lines), batch.id]);
  }
  return { status, message: "" };
}));
