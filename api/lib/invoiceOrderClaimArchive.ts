import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import { getInvoiceOrderRetentionCutoffDate } from "./invoiceOrderRetention";

const ARCHIVE_BATCH_SIZE = 10_000;
let lastMaintenanceDate = "";

function archiveTableName(month: string) {
  if (!/^\d{6}$/.test(month)) throw new Error("开票占用归档月份无效");
  return `invoice_order_claims_archive_${month}`;
}

export async function archiveExpiredInvoiceOrderClaims() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
  if (lastMaintenanceDate === today) return;
  lastMaintenanceDate = today;
  await runWithCrossAppDbHeavyLock("invoice-order-claim-archive", async () => {
    const connection = await createMysqlConnection();
    try {
      const cutoffDate = getInvoiceOrderRetentionCutoffDate();
      const [monthRows] = await connection.query<Array<RowDataPacket & { archiveMonth: string }>>(
        `SELECT DATE_FORMAT(MIN(partition_date), '%Y%m') AS archiveMonth
         FROM invoice_order_claims
         WHERE status IN ('invoiced', 'refunded') AND partition_date < ?`,
        [cutoffDate],
      );
      const month = String(monthRows[0]?.archiveMonth || "");
      if (!month) return;
      const tableName = archiveTableName(month);
      const monthStart = `${month.slice(0, 4)}-${month.slice(4)}-01`;
      const nextMonth = new Date(`${monthStart}T00:00:00.000Z`);
      nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
      const nextMonthStart = nextMonth.toISOString().slice(0, 10);
      await connection.query(`CREATE TABLE IF NOT EXISTS ${tableName} LIKE invoice_order_claims`);
      await connection.beginTransaction();
      const [insertResult] = await connection.query<ResultSetHeader>(
        `INSERT IGNORE INTO ${tableName}
         SELECT * FROM invoice_order_claims
         WHERE status IN ('invoiced', 'refunded') AND partition_date >= ? AND partition_date < ?
         ORDER BY source_type, bill_detail_id
         LIMIT ?`,
        [monthStart, nextMonthStart, ARCHIVE_BATCH_SIZE],
      );
      await connection.query(
        `DELETE claim FROM invoice_order_claims claim
         INNER JOIN ${tableName} archived
           ON archived.source_type = claim.source_type
          AND archived.bill_detail_id = claim.bill_detail_id
         WHERE claim.status IN ('invoiced', 'refunded') AND claim.partition_date >= ? AND claim.partition_date < ?`,
        [monthStart, nextMonthStart],
      );
      await connection.commit();
      if (insertResult.affectedRows >= ARCHIVE_BATCH_SIZE) lastMaintenanceDate = "";
    } catch (error) {
      await connection.rollback();
      lastMaintenanceDate = "";
      throw error;
    } finally {
      await connection.end();
    }
  });
}
