import type { RowDataPacket } from "mysql2";
import { createMysqlConnection } from "../queries/connection";
import {
  getShanghaiYearBounds,
  DASHBOARD_METRICS_SQL,
} from "./dashboardMetrics.ts";

type InvoiceCountRow = RowDataPacket & {
  issuedCount: number | string;
  redFlushedCount: number | string;
  pendingReviewCount: number | string;
};

export async function getDashboardMetrics(year: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.query("SET time_zone = '+08:00'");
    const { start, end } = getShanghaiYearBounds(year);
    const [rows] = await connection.query<InvoiceCountRow[]>(
      DASHBOARD_METRICS_SQL,
      [start, end, start, end],
    );
    return {
      year,
      issuedCount: Number(rows[0]?.issuedCount ?? 0),
      redFlushedCount: Number(rows[0]?.redFlushedCount ?? 0),
      pendingReviewCount: Number(rows[0]?.pendingReviewCount ?? 0),
    };
  } finally {
    await connection.end();
  }
}
