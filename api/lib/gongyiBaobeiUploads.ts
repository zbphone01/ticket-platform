import { wakeInvoiceOrderLookupWorker } from "./invoiceOrderLookupQueue";
import { randomUUID } from "node:crypto";
import { insertInvoiceOrderTask } from "./invoiceOrderService";
import { parse } from "@fast-csv/parse";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import { createContext } from "../context";
import { authedQuery } from "../middleware";
import { createMysqlConnection } from "../queries/connection";
import { loadBytedanceRules } from "./bytedanceUploads";
import { decimal } from "./meituanEligibility";

const maxBytes = 8 * 1024 * 1024;
const sampleBytes = 64 * 1024;
const columns = ["主订单编号", "子订单编号", "捐赠金额", "发票申请id", "卖家ID", "账期"] as const;
const moneyPattern = /^(\d{1,16})(?:\.(\d{1,2}))?$/;
const metadataSchema = z.object({
  requestKey: z.string().uuid(),
  invoiceTitle: z.string().trim().min(1).max(200),
  taxNo: z.string().trim().regex(/^[0-9A-Za-z]{18}$/),
  shopName: z.string().trim().min(1).max(200),
  invoiceAmount: z.string().regex(moneyPattern),
  ruleIds: z.array(z.number().int().positive()).min(1),
});

function cents(value: string) {
  const match = moneyPattern.exec(value);
  if (!match) throw new Error("捐赠金额格式无效");
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
}

function detectEncoding(sample: Buffer, complete: boolean) {
  for (let trim = 0; trim <= (complete ? 0 : 3); trim++) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(sample.subarray(0, sample.length - trim));
      return "utf-8";
    } catch {
      // The sample may end inside a UTF-8 character.
    }
  }
  return "gb18030";
}

async function* decodeBody(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const sample: Buffer[] = [];
  let bytes = 0;
  let decoder: TextDecoder | undefined;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error("CSV 文件不能超过 8 MB");
      if (decoder) {
        yield decoder.decode(value, { stream: true });
      } else {
        sample.push(Buffer.from(value));
        if (bytes >= sampleBytes) {
          const buffer = Buffer.concat(sample);
          decoder = new TextDecoder(detectEncoding(buffer.subarray(0, sampleBytes), false), { fatal: true });
          yield decoder.decode(buffer, { stream: true });
          sample.length = 0;
        }
      }
    }
    if (decoder) {
      yield decoder.decode();
    } else {
      const buffer = Buffer.concat(sample);
      yield new TextDecoder(detectEncoding(buffer, true), { fatal: true }).decode(buffer);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function reconcile(body: ReadableStream<Uint8Array>) {
  const parser = parse({ headers: headers => headers.map(header => header?.trim()), ignoreEmpty: true, strictColumnHandling: true });
  const mainOrders = new Map<string, number>();
  const lines: Array<{ main: string; child: string; amount: string }> = [];
  const childOrders = new Set<string>();
  let duplicateChild = false;
  let firstApplicationId: string | undefined;
  let multipleApplicationIds = false;
  let sellerId: string | undefined;
  let multipleSellerIds = false;
  const totalsByYear = new Map<string, bigint>();
  let actual = 0n;
  let hasHeaders = false;
  parser.on("headers", (headers: string[]) => {
    hasHeaders = columns.every(column => headers.includes(column));
    if (!hasHeaders) parser.destroy(new Error(`CSV 必须包含${columns.join("、")}`));
  });
  parser.on("data-invalid", (_row, line: number) => parser.destroy(new Error(`CSV 第 ${line} 条记录列数不符`)));
  await pipeline(Readable.from(decodeBody(body)), parser, async rows => {
    for await (const row of rows as AsyncIterable<Record<string, string>>) {
      const main = row[columns[0]].trim();
      const child = row[columns[1]].trim();
      const applicationId = row["发票申请id"].trim();
      if (!applicationId) throw new Error("发票申请id不能为空");
      firstApplicationId ??= applicationId;
      if (applicationId !== firstApplicationId) multipleApplicationIds = true;
      if (!main || !child) throw new Error("主订单编号和子订单编号不能为空");
      if (childOrders.has(child)) duplicateChild = true;
      childOrders.add(child);
      mainOrders.set(main, (mainOrders.get(main) ?? 0) + 1);
      const seller = row["卖家ID"].trim();
      if (!seller || seller.length > 255) throw new Error("卖家ID须为1至255个字符");
      sellerId ??= seller;
      if (seller !== sellerId) multipleSellerIds = true;
      const period = row["账期"].trim();
      const year = /^([1-9]\d{3})(?:年(?:0?[1-9]|1[0-2])月?|[-/.]?(?:0?[1-9]|1[0-2])(?:[-/.]?(?:0?[1-9]|[12]\d|3[01]))?)?$/.exec(period)?.[1];
      if (!year) throw new Error(`账期格式无效：${period || "空值"}`);
      const amount = cents(row["捐赠金额"].trim());
      if (main.length > 100 || child.length > 100) throw new Error("订单号不能超过100个字符");
      lines.push({ main, child, amount: decimal(amount) });
      totalsByYear.set(year, (totalsByYear.get(year) ?? 0n) + amount);
      actual += amount;
    }
  });
  if (!hasHeaders || !mainOrders.size) throw new Error("CSV 没有订单明细");
  let mainCount = 0;
  let childCount = 0;
  for (const count of mainOrders.values()) {
    if (count === 1) mainCount++;
    else childCount += count;
  }
  const requestedByYear = Object.fromEntries(Array.from(totalsByYear, ([year, amount]) => [year, decimal(amount)]));
  return { lines, mainCount, childCount, duplicateChild, actual, applicationId: multipleApplicationIds ? null : firstApplicationId,
    multipleApplicationIds, sellerId, multipleSellerIds, requestedByYear };
}

type UploadStatus = "passed" | "duplicate_child" | "amount_mismatch" | "multiple_application_ids" | "multiple_seller_ids";
type UploadRow = RowDataPacket & {
  id: number;
  applicationId: string | null;
  uploadedAt: string;
  invoiceTitle: string;
  mainCount: number;
  childCount: number;
  requestedAmount: string;
  actualAmount: string;
  status: UploadStatus;
};
const rowFields = `id, application_id AS applicationId, uploaded_at AS uploadedAt, invoice_title AS invoiceTitle,
  main_count AS mainCount, child_count AS childCount, requested_amount AS requestedAmount,
  actual_amount AS actualAmount, status`;

function uploadResponse(row: UploadRow) {
  const difference = BigInt(row.actualAmount.replace(".", "")) - cents(row.requestedAmount);
  return Response.json({
    status: row.status,
    requestedAmount: row.requestedAmount,
    actualAmount: row.actualAmount,
    difference: decimal(difference < 0n ? -difference : difference),
    fileAmountHigher: difference > 0n,
  });
}

export async function handleGongyiBaobeiUpload(req: Request) {
  const { user } = await createContext({ req, resHeaders: new Headers() });
  if (!user) return Response.json({ error: "请先登录" }, { status: 401 });
  if (req.headers.get("x-requested-with") !== "XMLHttpRequest" ||
      (req.headers.get("origin") && req.headers.get("origin") !== new URL(req.url).origin)) {
    return Response.json({ error: "上传请求来源无效" }, { status: 403 });
  }
  const body = req.body;
  let metadata: unknown;
  try {
    metadata = JSON.parse(decodeURIComponent(req.headers.get("x-upload-metadata") ?? ""));
  } catch {
    return Response.json({ error: "上传信息格式无效" }, { status: 400 });
  }
  const parsed = metadataSchema.safeParse(metadata);
  if (!parsed.success || !body) return Response.json({ error: "请填写完整信息并选择认账规则和 CSV 文件" }, { status: 400 });
  const input = parsed.data;
  const requested = cents(input.invoiceAmount);
  if (requested <= 0n) return Response.json({ error: "申请开票金额必须大于零" }, { status: 400 });
  const ruleIds = [...new Set(input.ruleIds)];

  try {
    const connection = await createMysqlConnection();
    try {
      const findSubmission = async () => {
        const [rows] = await connection.execute<UploadRow[]>(
          `SELECT ${rowFields} FROM gongyi_baobei_invoice_uploads WHERE uploaded_by = ? AND request_key = ?`,
          [user.id, input.requestKey],
        );
        return rows[0];
      };
      const previous = await findSubmission();
      if (previous) return uploadResponse(previous);
      const available = new Set((await loadBytedanceRules(connection)).map(rule => rule.id));
      if (ruleIds.some(id => !available.has(id))) {
        return Response.json({ error: "所选明细认账规则已变更，请重新选择" }, { status: 400 });
      }
      const result = await reconcile(body).catch((error: Error) => error);
      if (result instanceof Error) return Response.json({ error: result.message }, { status: 400 });
      const status: UploadStatus = result.multipleSellerIds ? "multiple_seller_ids"
        : result.multipleApplicationIds ? "multiple_application_ids"
        : result.duplicateChild ? "duplicate_child"
        : result.actual === requested ? "passed" : "amount_mismatch";
      await connection.beginTransaction();
      const duplicateResponse = () => Response.json(
        { error: "申请ID已重复，未保存账单" }, { status: 409 },
      );
      if (result.applicationId) {
        const [claimed] = await connection.execute<RowDataPacket[]>(
          "SELECT id FROM gongyi_baobei_invoice_uploads WHERE passed_application_hash = UNHEX(SHA2(?, 256))",
          [result.applicationId],
        );
        if (claimed.length) {
          await connection.rollback();
          const retry = await findSubmission();
          return retry ? uploadResponse(retry) : duplicateResponse();
        }
      }
      let uploadId: number;
      try {
        const [insert] = await connection.execute<ResultSetHeader>(
          `INSERT INTO gongyi_baobei_invoice_uploads
           (uploaded_by, request_key, invoice_title, tax_no, shop_name, rule_ids, main_count,
            child_count, requested_amount, actual_amount, status, application_id, seller_id, requested_by_year)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [user.id, input.requestKey, input.invoiceTitle, input.taxNo.toUpperCase(), input.shopName,
            JSON.stringify(ruleIds), result.mainCount, result.childCount, decimal(requested), decimal(result.actual), status, result.applicationId ?? null,
            result.multipleSellerIds ? null : result.sellerId ?? null, status === "passed" ? JSON.stringify(result.requestedByYear) : null],
        );
        uploadId = insert.insertId;
      } catch (error) {
        if ((error as { code?: string }).code !== "ER_DUP_ENTRY") throw error;
        await connection.rollback();
        const retry = await findSubmission();
        return retry ? uploadResponse(retry) : duplicateResponse();
      }
      const [rows] = await connection.execute<UploadRow[]>(
        `SELECT ${rowFields}, request_id AS requestId FROM gongyi_baobei_invoice_uploads WHERE id = ? FOR UPDATE`, [uploadId],
      );
      const row = rows[0];
      if (row.status === "passed" && !row.requestId && status === "passed") {
        const orderNos = result.lines.map(line => line.child);
        const requestId = await insertInvoiceOrderTask(connection, {
          idempotencyKey: randomUUID(), orderNos, title: input.invoiceTitle, taxNo: input.taxNo,
          applicantId: Number(user.id), applicantName: user.name || user.username, applicantPhone: "",
        }, orderNos, "gongyi_baobei", decimal(requested), ruleIds);
        for (let start = 0; start < result.lines.length; start += 500) {
          const values = result.lines.slice(start, start + 500).map((line, index) =>
            [requestId, start + index, line.main, line.child, line.amount]);
          await connection.query("INSERT INTO gongyi_baobei_order_lines (request_id,line_no,main_no,child_no,amount) VALUES ?", [values]);
        }
        await connection.execute("UPDATE gongyi_baobei_invoice_uploads SET request_id = ? WHERE id = ?", [requestId, row.id]);
      }
      await connection.commit();
      if (row.status === "passed") wakeInvoiceOrderLookupWorker();
      return uploadResponse(row);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      await connection.end();
    }
  } catch (error) {
    console.error("公益宝贝上传核对失败", error);
    return Response.json({ error: "上传失败，请重试" }, { status: 500 });
  }
}

export const listGongyiBaobeiSellers = authedQuery.input(z.object({
  year: z.number().int().min(1000).max(9999),
})).query(async ({ input }) => {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.execute<RowDataPacket[]>(
      `SELECT seller_id, MIN(shop_name) AS name,
              CAST(SUM(COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(requested_by_year, ?)) AS DECIMAL(24,2)), 0)) AS CHAR) AS requested_amount
       FROM gongyi_baobei_invoice_uploads
       WHERE status = 'passed' AND seller_id IS NOT NULL
       GROUP BY seller_id, BINARY shop_name
       ORDER BY seller_id, MIN(id)`, [`$."${input.year}"`],
    );
    const sellers = new Map<string, { names: string[]; cents: bigint }>();
    for (const row of rows) {
      const seller = sellers.get(row.seller_id) ?? { names: [] as string[], cents: 0n };
      seller.names.push(row.name);
      seller.cents += BigInt(String(row.requested_amount).replace(".", ""));
      sellers.set(row.seller_id, seller);
    }
    return Array.from(sellers, ([sellerId, seller]) => ({ sellerId, names: seller.names, amount: decimal(seller.cents) }));
  } finally {
    await connection.end();
  }
});

export const listGongyiBaobeiUploads = authedQuery.input(z.object({
  page: z.number().int().positive().max(2147483647),
})).query(async ({ input }) => {
  const connection = await createMysqlConnection();
  try {
    const [counts] = await connection.query<Array<RowDataPacket & { total: number }>>(
      "SELECT COUNT(*) AS total FROM gongyi_baobei_invoice_uploads",
    );
    const [items] = await connection.query<UploadRow[]>(
      `SELECT ${rowFields} FROM gongyi_baobei_invoice_uploads ORDER BY id DESC LIMIT ? OFFSET ?`,
      [LIST_PAGE_SIZE, (input.page - 1) * LIST_PAGE_SIZE],
    );
    return { items, total: Number(counts[0].total) };
  } finally {
    await connection.end();
  }
});
