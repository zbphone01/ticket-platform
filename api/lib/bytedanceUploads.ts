import { parse } from "@fast-csv/parse";
import { randomUUID } from "node:crypto";
import { insertInvoiceOrderTask } from "./invoiceOrderService";
import { normalizeInvoiceOrderIdentifier } from "./invoiceOrderIdentifiers";
import { wakeInvoiceOrderLookupWorker } from "./invoiceOrderLookupQueue";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import JSZip from "jszip";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { bytedanceInvoiceUploads as uploads } from "../../db/schema";
import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import { authedQuery } from "../middleware";
import { createMysqlConnection, getDb } from "../queries/connection";
import { decimal } from "./meituanEligibility";

const zipLimit = 8 * 1024 ** 2;
const expandedLimit = 64 * 1024 ** 2;

function moneyInCents(value: string) {
  const match = /^(\d{1,16})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new Error("捐赠金额格式无效");
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

async function readBill(stream: Readable, countBytes: (bytes: number) => void) {
  const metadata = new Map<string, string>();
  let idColumn = -1;
  let amountColumn = -1;
  const donations: { donationNo: string; amount: string }[] = [];
  let actualCents = 0n;
  await pipeline(stream, async function* (source) {
    for await (const chunk of source) {
      countBytes(chunk.length);
      yield chunk;
    }
  }, parse({ trim: true, ignoreEmpty: true }), async rows => {
    for await (const row of rows as AsyncIterable<string[]>) {
      if (idColumn < 0) {
        const key = row[0].replace(/[：:]$/, "");
        if (key.startsWith("#")) {
          if (["#账单ID", "#商家名称", "#捐赠合计", "#商家社会统一信用代码", "#商家统一社会信用代码", "#统一社会信用代码"].includes(key)) {
            if (metadata.has(key)) throw new Error(`重复的字段 ${key}`);
            metadata.set(key, row.slice(1).join(",").trim());
          }
          continue;
        }
        idColumn = row.indexOf("捐赠编号");
        const headers = row.map(cell => cell.replaceAll("（", "(").replaceAll("）", ")"));
        amountColumn = headers.indexOf("捐赠金额(元)");
        if (idColumn < 0 || amountColumn < 0 || row.lastIndexOf("捐赠编号") !== idColumn ||
            headers.lastIndexOf("捐赠金额(元)") !== amountColumn) {
          throw new Error("明细表需要唯一的捐赠编号和捐赠金额(元)列");
        }
        continue;
      }
      const donationNo = normalizeInvoiceOrderIdentifier(row[idColumn]);
      if (!donationNo || donationNo.length > 100) throw new Error(`第 ${donations.length + 1} 条捐赠编号无效`);
      const cents = moneyInCents(row[amountColumn] ?? "");
      donations.push({ donationNo, amount: decimal(cents) });
      actualCents += cents;
    }
  });
  const billId = metadata.get("#账单ID");
  const merchantName = metadata.get("#商家名称");
  const summary = /^(\d+)\s*笔\s*[,，]\s*共\s*([\d.]+)\s*元$/.exec(metadata.get("#捐赠合计") ?? "");
  if (!billId || billId.length > 128) throw new Error("账单ID缺失或过长");
  if (!merchantName || merchantName.length > 255) throw new Error("商家名称缺失或过长");
  if (!summary || Number(summary[1]) > 4294967295) throw new Error("捐赠合计缺失或格式无效");
  if (idColumn < 0) throw new Error("缺少订单明细表头");
  if (actualCents >= 10n ** 18n) throw new Error("明细金额合计超出范围");
  return { billId, merchantName, declaredCount: Number(summary[1]), declaredAmount: decimal(moneyInCents(summary[2])),
    taxNo: (metadata.get("#商家社会统一信用代码") ?? metadata.get("#商家统一社会信用代码") ?? metadata.get("#统一社会信用代码") ?? "").toUpperCase(),
    donations, actualCount: donations.length, actualAmount: decimal(actualCents) };
}

async function parseArchive(data: Buffer) {
  if (data.length > zipLimit) throw new Error("ZIP 文件超过 8 MB");
  const zip = await JSZip.loadAsync(data).catch(() => { throw new Error("无法读取 ZIP 文件"); });
  let expanded = 0;
  const bills = [];
  const seen = new Set<string>();
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !/\.csv$/i.test(entry.name) || /(?:^|\/)(?:__MACOSX\/|\._)/.test(entry.name)) continue;
    const stream = new Readable({ read() {} }).wrap(entry.nodeStream());
    const bill = await readBill(stream, bytes => {
      expanded += bytes;
      if (expanded > expandedLimit) throw new Error("CSV 解压后超过 64 MB");
    }).catch(error => {
      let name = entry.name;
      try { name = decodeURIComponent(name); } catch { /* 文件名也可以包含原始百分号。 */ }
      throw new Error(`${name}：${error instanceof Error ? error.message : "无法识别 CSV"}`);
    });
    if (seen.has(bill.billId)) throw new Error(`上传文件中账单ID重复：${bill.billId}，已取消上传`);
    seen.add(bill.billId);
    bills.push(bill);
  }
  if (!bills.length) throw new Error("ZIP 内未找到 CSV 账单");
  return bills;
}

export const uploadBytedanceFile = authedQuery.input(z.object({
  requestKey: z.string().uuid(),
  data: z.string().min(1).max(4 * Math.ceil(zipLimit / 3)),
})).mutation(async ({ input, ctx }) => {
  const bills = await parseArchive(Buffer.from(input.data, "base64")).catch(error => {
    throw new TRPCError({ code: "BAD_REQUEST", message: error.message });
  });
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      `INSERT INTO bytedance_invoice_uploads
       (bill_id, merchant_name, uploaded_by, request_key, declared_count, declared_amount, actual_count, actual_amount)
       VALUES ?`, [bills.map(b => [b.billId, b.merchantName, ctx.user.id, input.requestKey,
        b.declaredCount, b.declaredAmount, b.actualCount, b.actualAmount])],
    );
    const merchants = new Map<string, typeof bills>();
    for (const bill of bills) {
      const group = merchants.get(bill.merchantName) ?? [];
      group.push(bill);
      merchants.set(bill.merchantName, group);
    }
    for (const [title, group] of merchants) {
      let requestId: number | null = null;
      if (group.every(b => b.actualCount === b.declaredCount && b.actualAmount === b.declaredAmount)) {
        const taxNo = group[0].taxNo;
        if (!/^[0-9A-Z]{18}$/.test(taxNo) || group.some(b => b.taxNo !== taxNo) || title.length > 200) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `${title}：请核对商家抬头及各账单的统一社会信用代码` });
        }
        const orderNos = [...new Set(group.flatMap(b => b.donations.map(d => d.donationNo)))];
        const amount = decimal(group.reduce((sum, b) => sum + moneyInCents(b.declaredAmount), 0n));
        requestId = await insertInvoiceOrderTask(connection, { idempotencyKey: randomUUID(), orderNos, title, taxNo,
          applicantId: Number(ctx.user.id), applicantName: ctx.user.name || ctx.user.username, applicantPhone: "" },
          orderNos, "bytedance", amount);
      }
      for (const bill of group) {
        await connection.execute(
          "INSERT INTO bytedance_invoice_bill_details (bill_id, request_id, tax_no, donations) VALUES (?, ?, ?, ?)",
          [bill.billId, requestId, bill.taxNo, JSON.stringify(bill.donations)],
        );
      }
    }
    await connection.commit();
    wakeInvoiceOrderLookupWorker();
  } catch (error) {
    await connection.rollback();
    if (!(error instanceof Error && "code" in error && error.code === "ER_DUP_ENTRY")) throw error;
    const existing = await getDb().select({ billId: uploads.billId, key: uploads.requestKey, user: uploads.uploadedBy })
      .from(uploads).where(inArray(uploads.billId, bills.map(b => b.billId)));
    const conflict = existing.find(row => row.key !== input.requestKey || row.user !== ctx.user.id);
    if (conflict) throw new TRPCError({ code: "CONFLICT", message: `账单ID已上传：${conflict.billId}，已取消上传` });
    if (existing.length !== bills.length) throw error;
  } finally {
    await connection.end();
  }
  return { count: bills.length };
});

export const listBytedanceUploads = authedQuery.input(z.object({
  page: z.number().int().positive().max(2147483647),
})).query(async ({ input }) => {
  const db = getDb();
  const groupColumns = [uploads.uploadedBy, uploads.requestKey, uploads.merchantName] as const;
  const groupKeys = db.select({ merchantName: uploads.merchantName }).from(uploads)
    .groupBy(...groupColumns).as("merchant_groups");
  const total = await db.$count(groupKeys);
  const groups = db.select({
    id: sql`max(${uploads.id})`.mapWith(Number).as("group_id"),
    uploadedAt: sql`max(${uploads.uploadedAt})`.mapWith(uploads.uploadedAt).as("group_time"),
    uploadedBy: uploads.uploadedBy, requestKey: uploads.requestKey, merchantName: uploads.merchantName,
    totalCount: sql`sum(${uploads.declaredCount})`.mapWith(String).as("total_count"),
    totalAmount: sql`sum(${uploads.declaredAmount})`.mapWith(String).as("total_amount"),
  }).from(uploads).groupBy(...groupColumns)
    .orderBy(fields => [desc(fields.uploadedAt), desc(fields.id)])
    .limit(LIST_PAGE_SIZE).offset((input.page - 1) * LIST_PAGE_SIZE).as("page_groups");

  const rows = await db.select({
    id: groups.id, uploadedAt: groups.uploadedAt, merchantName: groups.merchantName,
    totalCount: groups.totalCount, totalAmount: groups.totalAmount, billId: uploads.billId,
    declaredCount: uploads.declaredCount, declaredAmount: uploads.declaredAmount,
    actualCount: uploads.actualCount, actualAmount: uploads.actualAmount,
  }).from(groups).innerJoin(uploads, and(eq(uploads.uploadedBy, groups.uploadedBy),
    eq(uploads.requestKey, groups.requestKey), eq(uploads.merchantName, groups.merchantName)))
    .orderBy(desc(groups.uploadedAt), desc(groups.id), asc(uploads.id));

  type MerchantRow = Pick<typeof rows[number], "id" | "uploadedAt" | "merchantName" | "totalCount" | "totalAmount">;
  type Bill = Pick<typeof rows[number], "billId" | "declaredCount" | "declaredAmount"> & { failed: boolean };
  const merchants = new Map<number, MerchantRow & { bills: Bill[]; failed: boolean }>();
  for (const row of rows) {
    let merchant = merchants.get(row.id);
    if (!merchant) {
      const { id, uploadedAt, merchantName, totalCount, totalAmount } = row;
      merchant = { id, uploadedAt, merchantName, totalCount, totalAmount, bills: [], failed: false };
      merchants.set(id, merchant);
    }
    const { billId, declaredCount, declaredAmount } = row;
    const failed = declaredCount !== row.actualCount || declaredAmount !== row.actualAmount;
    merchant.bills.push({ billId, declaredCount, declaredAmount, failed });
    merchant.failed ||= failed;
  }
  return { items: Array.from(merchants.values()), total };
});
