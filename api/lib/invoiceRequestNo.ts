import { TRPCError } from "@trpc/server";
import type { Connection, RowDataPacket } from "mysql2/promise";

export class InvoiceRequestSequenceExhaustedError extends TRPCError {
  constructor() {
    super({ code: "CONFLICT", message: "当天开票请求单号已用完，请次日再提交。" });
  }
}

// Use the same transaction as the invoice request insert so a rollback also releases the number.
export async function allocateInvoiceRequestNo(connection: Connection, now = new Date()) {
  const datePart = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  await connection.execute(
    `INSERT INTO invoice_request_daily_sequences (request_date, last_sequence)
     VALUES (?, 0)
     ON DUPLICATE KEY UPDATE last_sequence = last_sequence`,
    [datePart],
  );
  const [[counter]] = await connection.execute<(RowDataPacket & { lastSequence: number })[]>(
    `SELECT last_sequence AS lastSequence FROM invoice_request_daily_sequences
     WHERE request_date = ? FOR UPDATE`,
    [datePart],
  );
  const sequence = counter.lastSequence + 1;
  if (sequence > 999) {
    throw new InvoiceRequestSequenceExhaustedError();
  }
  await connection.execute(
    "UPDATE invoice_request_daily_sequences SET last_sequence = ? WHERE request_date = ?",
    [sequence, datePart],
  );
  return `INV-${datePart}-${String(sequence).padStart(3, "0")}`;
}
