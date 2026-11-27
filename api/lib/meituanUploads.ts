import { createMysqlConnection } from "../queries/connection";
import { loadTicketInformationSettingsSnapshot } from "./ticketSettings";
import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { parseMeituanWorkbook } from "./meituanWorkbook";
import { TRPCError } from "@trpc/server";
import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { meituanInvoiceUploads as uploads } from "../../db/schema";
import { authedQuery } from "../middleware";
import { getDb } from "../queries/connection";

export const listMeituanUploads = authedQuery.query(() => getDb().select({
  invoiceRequestId: uploads.invoiceRequestId,
  hasDetails: sql<number>`JSON_LENGTH(${uploads.details}) > 0`,
  id: uploads.id, uploadedAt: uploads.uploadedAt,
  invoiceCount: uploads.invoiceCount, invoiceAmount: uploads.invoiceAmount,
  donationCount: uploads.donationCount, donationAmount: uploads.donationAmount,
}).from(uploads).orderBy(desc(uploads.uploadedAt), desc(uploads.id)));

export const uploadMeituanFile = authedQuery.input(z.object({
  requestKey: z.string().uuid(),
  data: z.string().min(1).max(4 * Math.ceil(8 * 1024 * 1024 / 3)),
})).mutation(async ({ input }) => {
  const summary = await parseMeituanWorkbook(Buffer.from(input.data, "base64")).catch(error => {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  });
  await getDb().insert(uploads).values({
    requestKey: input.requestKey, ...summary,
  }).onDuplicateKeyUpdate({ set: { requestKey: sql`request_key` } });
  return { ok: true };
});

export async function getMeituanLines(requestId: number) {
  const [row] = await getDb().select({ details: uploads.details }).from(uploads)
    .where(eq(uploads.invoiceRequestId, requestId)).limit(1);
  if (!row?.details) throw new TRPCError({ code: "NOT_FOUND", message: "未找到美团开票明细" });
  return row.details;
}

export const issueMeituanInvoice = authedQuery.input(z.object({
  uploadId: z.number().int().positive(),
})).mutation(async ({ input, ctx }) => {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT invoice_request_id, invoice_amount, invoice_amount = donation_amount AS amounts_match,
              invoice_count, JSON_LENGTH(details) AS line_count
       FROM meituan_invoice_uploads WHERE id = ? FOR UPDATE`, [input.uploadId]);
    const batch = rows[0];
    if (!batch) throw new TRPCError({ code: "NOT_FOUND", message: "上传记录不存在" });
    if (batch.invoice_request_id) {
      await connection.commit();
      return { requestId: Number(batch.invoice_request_id) };
    }
    if (!batch.amounts_match || !batch.line_count || batch.line_count !== batch.invoice_count) {
      throw new TRPCError({ code: "CONFLICT", message: "金额不一致或开票明细不完整" });
    }
    // 本期跳过美团公益可开票余额校验。接入后在本事务内校验并占用余额，再写入成功记录。
    // 服务商接入后，按明细中的美团发票 ID 逐张请求，并按 ID 保存开票结果以支持重试。本期跳过外部请求。
    const settings = await loadTicketInformationSettingsSnapshot(connection);
    const [result] = await connection.execute<ResultSetHeader>(
      `INSERT INTO invoice_requests (request_no, idempotency_key, source, invoice_method, lookup_method,
        requested_amount, invoice_amount, applicant_id, applicant_name, status, invoiced_at,
        auto_fill_project_info_snapshot, auto_fill_donation_date_snapshot, ticket_code_snapshot,
        reviewer_mode_snapshot, custom_reviewer_snapshot, payee_snapshot)
       VALUES (?, ?, 'manual', 'meituan', 'meituan_file', ?, ?, ?, ?, 'invoice_success', NOW(), ?, ?, ?, ?, ?, ?)`,
      [`MT-${input.uploadId}`, `meituan-upload-${input.uploadId}`, batch.invoice_amount, batch.invoice_amount,
        ctx.user.id, ctx.user.name || ctx.user.username, settings.autoFillProjectInfo,
        settings.autoFillDonationDate, settings.ticketCode, settings.reviewerMode, settings.customReviewer, settings.payee]);
    await connection.execute("UPDATE meituan_invoice_uploads SET invoice_request_id = ? WHERE id = ?",
      [result.insertId, input.uploadId]);
    await connection.commit();
    return { requestId: result.insertId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
});
