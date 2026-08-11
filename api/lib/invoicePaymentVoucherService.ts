import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { RowDataPacket } from "mysql2";
import type { User } from "@db/schema";
import { createMysqlConnection } from "../queries/connection";
import { env } from "./env";
import {
  PaymentVoucherError,
  processPaymentVoucher,
  type ProcessedPaymentVoucher,
} from "./invoicePaymentVoucherImage";

export {
  PAYMENT_VOUCHER_MAX_EDGE,
  PAYMENT_VOUCHER_MAX_INPUT_BYTES,
  PAYMENT_VOUCHER_MAX_OUTPUT_BYTES,
  PaymentVoucherError,
  processPaymentVoucher,
} from "./invoicePaymentVoucherImage";

const MUTABLE_REQUEST_STATUSES = new Set([
  "queued",
  "matching",
  "waiting_recognition",
  "pending_confirmation",
  "pending_review",
  "invoicing",
  "match_failed",
]);

type VoucherRow = RowDataPacket & {
  requestId: number;
  contentSha256: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  pixelWidth: number;
  pixelHeight: number;
  uploaderId: number;
};

type RequestRow = RowDataPacket & {
  id: number;
  applicantId: number;
  status: string;
};

function voucherDto(row: VoucherRow) {
  return {
    requestId: Number(row.requestId),
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes),
    pixelWidth: Number(row.pixelWidth),
    pixelHeight: Number(row.pixelHeight),
    uploaded: true as const,
  };
}

function resolveStoragePath(storageKey: string) {
  if (!/^[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/.test(storageKey)) {
    throw new PaymentVoucherError("支付凭证存储路径无效", 500, "INVALID_STORAGE_KEY");
  }
  const root = path.resolve(env.invoicePaymentVoucherDir);
  const target = path.resolve(root, storageKey);
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new PaymentVoucherError("支付凭证存储路径无效", 500, "INVALID_STORAGE_KEY");
  }
  return target;
}

async function persistProcessedFile(processed: ProcessedPaymentVoucher) {
  const target = resolveStoragePath(processed.storageKey);
  const targetDirectory = path.dirname(target);
  await fs.mkdir(targetDirectory, { recursive: true, mode: 0o700 });
  try {
    const existing = await fs.readFile(target);
    const existingHash = createHash("sha256").update(existing).digest("hex");
    if (existingHash === processed.contentSha256) return;
  } catch {
    // Missing or unreadable content-addressed files are safely rewritten below.
  }

  const temporary = path.join(targetDirectory, `.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, processed.buffer, { mode: 0o600, flag: "wx" });
    await fs.rename(temporary, target);
    await fs.chmod(target, 0o600);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function selectRequest(connection: Awaited<ReturnType<typeof createMysqlConnection>>, requestId: number, lock = false) {
  const [rows] = await connection.query<RequestRow[]>(
    `SELECT id, applicant_id AS applicantId, status
     FROM invoice_requests
     WHERE id = ?
     LIMIT 1${lock ? " FOR UPDATE" : ""}`,
    [requestId],
  );
  return rows[0] ?? null;
}

async function selectVoucher(connection: Awaited<ReturnType<typeof createMysqlConnection>>, requestId: number) {
  const [rows] = await connection.query<VoucherRow[]>(
    `SELECT request_id AS requestId,
            content_sha256 AS contentSha256,
            storage_key AS storageKey,
            mime_type AS mimeType,
            size_bytes AS sizeBytes,
            pixel_width AS pixelWidth,
            pixel_height AS pixelHeight,
            uploader_id AS uploaderId
     FROM invoice_payment_vouchers
     WHERE request_id = ?
     LIMIT 1`,
    [requestId],
  );
  return rows[0] ?? null;
}

function assertApplicantCanUpload(request: RequestRow | null, uploaderId: number) {
  if (!request) throw new PaymentVoucherError("开票申请不存在", 404, "REQUEST_NOT_FOUND");
  if (Number(request.applicantId) !== uploaderId) {
    throw new PaymentVoucherError("只能上传本人开票申请的支付凭证", 403, "FORBIDDEN");
  }
  if (!MUTABLE_REQUEST_STATUSES.has(request.status)) {
    throw new PaymentVoucherError("当前开票状态不允许上传支付凭证", 409, "REQUEST_NOT_MUTABLE");
  }
}

export async function savePaymentVoucher(input: {
  requestId: number;
  uploaderId: number;
  image: Buffer;
}) {
  const inspectionConnection = await createMysqlConnection();
  try {
    assertApplicantCanUpload(
      await selectRequest(inspectionConnection, input.requestId),
      input.uploaderId,
    );
  } finally {
    await inspectionConnection.end();
  }

  const processed = await processPaymentVoucher(input.image);
  await persistProcessedFile(processed);

  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    const request = await selectRequest(connection, input.requestId, true);
    assertApplicantCanUpload(request, input.uploaderId);
    const existing = await selectVoucher(connection, input.requestId);
    if (existing) {
      if (existing.contentSha256 !== processed.contentSha256) {
        throw new PaymentVoucherError("支付凭证已经保存，不能替换", 409, "VOUCHER_IMMUTABLE");
      }
      await connection.commit();
      return voucherDto(existing);
    }

    await connection.execute(
      `INSERT INTO invoice_payment_vouchers (
         request_id, content_sha256, storage_key, mime_type,
         size_bytes, pixel_width, pixel_height, uploader_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.requestId,
        processed.contentSha256,
        processed.storageKey,
        processed.mimeType,
        processed.sizeBytes,
        processed.pixelWidth,
        processed.pixelHeight,
        input.uploaderId,
      ],
    );
    await connection.commit();
    return {
      requestId: input.requestId,
      mimeType: processed.mimeType,
      sizeBytes: processed.sizeBytes,
      pixelWidth: processed.pixelWidth,
      pixelHeight: processed.pixelHeight,
      uploaded: true as const,
    };
  } catch (error) {
    await connection.rollback();
    if (error instanceof PaymentVoucherError) throw error;
    if ((error as { code?: string }).code === "ER_NO_SUCH_TABLE") {
      throw new PaymentVoucherError("支付凭证数据库迁移尚未执行", 500, "SCHEMA_NOT_READY");
    }
    throw error;
  } finally {
    await connection.end();
  }
}

export async function readPaymentVoucher(input: {
  requestId: number;
  user: Pick<User, "id" | "role">;
}) {
  const connection = await createMysqlConnection();
  try {
    const request = await selectRequest(connection, input.requestId);
    if (!request) throw new PaymentVoucherError("开票申请不存在", 404, "REQUEST_NOT_FOUND");
    const canRead = Number(request.applicantId) === Number(input.user.id)
      || input.user.role === "admin"
      || input.user.role === "finance";
    if (!canRead) {
      throw new PaymentVoucherError("无权查看该支付凭证", 403, "FORBIDDEN");
    }
    const voucher = await selectVoucher(connection, input.requestId);
    if (!voucher) throw new PaymentVoucherError("支付凭证不存在", 404, "VOUCHER_NOT_FOUND");
    try {
      const buffer = await fs.readFile(resolveStoragePath(voucher.storageKey));
      return { buffer, voucher: voucherDto(voucher) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        throw new PaymentVoucherError("支付凭证文件缺失", 500, "VOUCHER_FILE_MISSING");
      }
      throw error;
    }
  } finally {
    await connection.end();
  }
}
