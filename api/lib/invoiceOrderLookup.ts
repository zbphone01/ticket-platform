import type { RowDataPacket } from "mysql2/promise";
import {
  createMysqlConnection,
  createTicketProjectionConnection,
} from "../queries/connection";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import { resolveInvoiceOrderDescriptionFieldName } from "./invoiceOrderDescriptionField";
import {
  labelInvoiceOrderIdentifiers,
  normalizeInvoiceOrderInputs,
  type InvoiceOrderIdentifierSnapshot,
} from "./invoiceOrderIdentifiers";
import {
  getInvoiceOrderRetentionCutoffDate,
  isMonthlyArchiveTableRetained,
} from "./invoiceOrderRetention";
import { formatInvoiceOrderPlatformProject } from "./invoiceOrderRemarks";

type ProjectionRow = RowDataPacket & {
  orderFileId: number;
  billDetailId: number;
  partitionDate: string;
  orderNo: string | null;
  otherOrderNo1: string | null;
  otherOrderNo2: string | null;
};

type DetailRow = {
  id: number;
  orderFileId: number;
  ruleId: number | null;
  ruleName: string | null;
  billNo: string | null;
  billDate: string;
  partitionDate: string;
  description: string | null;
  descriptionFieldName: string;
  totalAmount: string;
  refundAmount: string;
  matchResultId: number | null;
  ruleItemId: number | null;
  matchStatus: string;
  operationStatus: string;
  lifecycleStatus: string;
  orderFileName: string | null;
  detailPackageType: string | null;
  sourceTable: string;
  identifierFieldSnapshot: unknown;
};

type DetailSourceRow = RowDataPacket & Omit<DetailRow, "descriptionFieldName" | "sourceTable"> & {
  rawData: unknown;
  keywordField: string | null;
};

export type InvoiceOrderLookupRow = DetailRow & {
  matchedIdentifiers: InvoiceOrderIdentifierSnapshot[];
  identifiers: InvoiceOrderIdentifierSnapshot[];
  splitChildCount: number;
  splitRecognizedChildCount: number;
  recognitionProjectNames: string[];
};

type SplitRecognitionRow = RowDataPacket & {
  sourceDetailId: number;
  matchResultId: number | null;
};

type RecognitionProjectRow = RowDataPacket & {
  id: number;
  incomeProject: string | null;
  platformProjectName: string | null;
  platformProjectDisplayName: string | null;
};

function locatorKey(detailId: number, partitionDate: string) {
  return `${detailId}|${String(partitionDate).slice(0, 10)}`;
}

async function getDetailSources(connection: Awaited<ReturnType<typeof createMysqlConnection>>, partitionDate: string) {
  const sources = ["bill_details"];
  try {
    const [rows] = await connection.query<(RowDataPacket & { archiveTable: string })[]>(
      `SELECT archive_table AS archiveTable
       FROM bill_detail_archive_runs
       WHERE archive_date = ? AND status = 'completed'
       ORDER BY id DESC
       LIMIT 1`,
      [partitionDate],
    );
    const archiveTable = String(rows[0]?.archiveTable || "");
    if (/^bill_details_archive_\d{6}$/.test(archiveTable)) sources.push(archiveTable);
  } catch (error: any) {
    if (error?.code !== "ER_NO_SUCH_TABLE" && error?.errno !== 1146) throw error;
  }
  return sources;
}

async function getAllDetailSources(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  cutoffDate: string,
) {
  const [rows] = await connection.query<(RowDataPacket & { tableName: string })[]>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name REGEXP '^bill_details_archive_[0-9]{6}$'
     ORDER BY table_name`,
  );
  return [
    "bill_details",
    ...rows
      .map((row) => String(row.tableName || ""))
      .filter((tableName) => (
        /^bill_details_archive_\d{6}$/.test(tableName)
        && isMonthlyArchiveTableRetained(tableName, cutoffDate)
      )),
  ];
}

async function loadDetailRows(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  tableName: string,
  detailIds: number[],
  partitionDate?: string,
) {
  if (tableName !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(tableName)) {
    throw new Error("订单明细来源表名称异常");
  }
  if (detailIds.length === 0) return [];
  const idPlaceholders = detailIds.map(() => "?").join(", ");
  const partitionCondition = partitionDate ? "bd.partition_date = ? AND" : "";
  const [rows] = await connection.query<DetailSourceRow[]>(
    `SELECT
       bd.id,
       bd.order_file_id AS orderFileId,
       COALESCE(bd.rule_id, ofl.rule_id) AS ruleId,
       rr.rule_name AS ruleName,
       bd.bill_no AS billNo,
       bd.bill_date AS billDate,
       bd.partition_date AS partitionDate,
       bd.description,
       bd.raw_data AS rawData,
       item.keyword_field AS keywordField,
       bd.total_amount AS totalAmount,
       bd.refund_amount_snapshot AS refundAmount,
       bd.match_result_id AS matchResultId,
       bd.rule_item_id AS ruleItemId,
       bd.match_status AS matchStatus,
       bd.operation_status AS operationStatus,
       bd.lifecycle_status AS lifecycleStatus,
       ofl.file_name AS orderFileName,
       ofl.detail_package_type AS detailPackageType,
       projection_job.field_snapshot AS identifierFieldSnapshot
     FROM ${tableName} bd
     LEFT JOIN order_files ofl ON ofl.id = bd.order_file_id
     LEFT JOIN invoice_recognized_projection_jobs projection_job
       ON projection_job.order_file_id = bd.order_file_id
     LEFT JOIN recognition_rules rr ON rr.id = COALESCE(bd.rule_id, ofl.rule_id)
     LEFT JOIN rule_items item ON item.id = bd.rule_item_id
     WHERE ${partitionCondition} bd.id IN (${idPlaceholders})`,
    partitionDate ? [partitionDate, ...detailIds] : detailIds,
  );
  return rows.map(({ rawData, keywordField, ...row }) => ({
    ...row,
    descriptionFieldName: resolveInvoiceOrderDescriptionFieldName({
      description: row.description,
      keywordField,
      rawData,
    }),
    sourceTable: tableName,
  }));
}

async function loadOrderMetadata(
  connection: Awaited<ReturnType<typeof createMysqlConnection>>,
  orders: Array<DetailRow & {
    matchedIdentifiers: InvoiceOrderIdentifierSnapshot[];
    allIdentifiers: InvoiceOrderIdentifierSnapshot[];
  }>,
): Promise<InvoiceOrderLookupRow[]> {
  const ordersBySource = new Map<string, number[]>();
  for (const order of orders) {
    const tableName = String(order.sourceTable || "");
    const ids = ordersBySource.get(tableName) ?? [];
    ids.push(Number(order.id));
    ordersBySource.set(tableName, ids);
  }
  const splitByDetail = new Map<number, { childCount: number; recognizedCount: number; matchResultIds: number[] }>();
  for (const [tableName, ids] of ordersBySource) {
    if (tableName !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(tableName)) continue;
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) continue;
    const placeholders = uniqueIds.map(() => "?").join(", ");
    const rows = await runWithCrossAppDbHeavyLock(
      "invoice-recognized-order-split-lookup",
      async () => {
        const [result] = await connection.query<SplitRecognitionRow[]>(
          `SELECT
             split_source_detail_id AS sourceDetailId,
             match_result_id AS matchResultId
           FROM ${tableName}
           WHERE split_source_detail_id IN (${placeholders})`,
          uniqueIds,
        );
        return result;
      },
    );
    for (const row of rows) {
      const sourceDetailId = Number(row.sourceDetailId);
      const summary = splitByDetail.get(sourceDetailId) ?? {
        childCount: 0,
        recognizedCount: 0,
        matchResultIds: [],
      };
      summary.childCount += 1;
      const matchResultId = Number(row.matchResultId || 0);
      if (matchResultId) {
        summary.recognizedCount += 1;
        if (!summary.matchResultIds.includes(matchResultId)) summary.matchResultIds.push(matchResultId);
      }
      splitByDetail.set(sourceDetailId, summary);
    }
  }

  const matchResultIds = Array.from(new Set(orders.flatMap((order) => {
    const directId = Number(order.matchResultId || 0);
    return [
      ...(directId ? [directId] : []),
      ...(splitByDetail.get(Number(order.id))?.matchResultIds ?? []),
    ];
  })));
  const projectByMatchResult = new Map<number, string>();
  if (matchResultIds.length > 0) {
    const placeholders = matchResultIds.map(() => "?").join(", ");
    const rows = await runWithCrossAppDbHeavyLock(
      "invoice-recognized-order-project-lookup",
      async () => {
        const [result] = await connection.query<RecognitionProjectRow[]>(
          `SELECT
             id,
             income_project AS incomeProject,
             platform_project_name AS platformProjectName,
             platform_project_display_name AS platformProjectDisplayName
           FROM match_results
           WHERE id IN (${placeholders})`,
          matchResultIds,
        );
        return result;
      },
    );
    for (const row of rows) {
      const project = formatInvoiceOrderPlatformProject(
        row.platformProjectDisplayName || row.platformProjectName || row.incomeProject,
      );
      if (project) projectByMatchResult.set(Number(row.id), project);
    }
  }

  return orders.map((order) => {
    const detailId = Number(order.id);
    const split = splitByDetail.get(detailId) ?? { childCount: 0, recognizedCount: 0, matchResultIds: [] };
    const directId = Number(order.matchResultId || 0);
    const projectNames = Array.from(new Set([
      ...(directId ? [projectByMatchResult.get(directId)] : []),
      ...split.matchResultIds.map((id) => projectByMatchResult.get(id)),
    ].filter((value): value is string => Boolean(value))));
    return {
      ...order,
      identifiers: order.allIdentifiers,
      splitChildCount: split.childCount,
      splitRecognizedChildCount: split.recognizedCount,
      recognitionProjectNames: projectNames,
    };
  });
}

function isProjectionTableName(tableName: string) {
  return tableName === "recognized_invoice_orders"
    || /^recognized_invoice_orders_archive_\d{6}$/.test(tableName);
}

function quoteProjectionTable(tableName: string) {
  if (!isProjectionTableName(tableName)) throw new Error("票据认账窄表名称异常");
  return `\`${tableName}\``;
}

function projectionIdentifiers(row: ProjectionRow) {
  return [
    { type: "order_no", value: row.orderNo },
    { type: "other_order_no_1", value: row.otherOrderNo1 },
    { type: "other_order_no_2", value: row.otherOrderNo2 },
  ]
    .filter((item): item is { type: string; value: string } => Boolean(item.value))
    .map((item) => ({ type: item.type, value: String(item.value) }));
}

async function listProjectionArchiveTables(
  connection: Awaited<ReturnType<typeof createTicketProjectionConnection>>,
  cutoffDate: string,
) {
  const [rows] = await connection.query<(RowDataPacket & { tableName: string })[]>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
     ORDER BY table_name DESC`,
  );
  return rows
    .map((row) => String(row.tableName || ""))
    .filter((tableName) => (
      /^recognized_invoice_orders_archive_\d{6}$/.test(tableName)
      && isMonthlyArchiveTableRetained(tableName, cutoffDate)
    ));
}

async function scanProjectionTable(
  connection: Awaited<ReturnType<typeof createTicketProjectionConnection>>,
  tableName: string,
  inputs: string[],
  limit: number,
  cutoffDate: string,
) {
  if (inputs.length === 0 || limit <= 0) return [];
  const placeholders = inputs.map(() => "?").join(", ");
  const values = [cutoffDate, ...inputs, ...inputs, ...inputs, limit];
  const [rows] = await connection.query<ProjectionRow[]>(
    `SELECT
       order_file_id AS orderFileId,
       bill_detail_id AS billDetailId,
       partition_date AS partitionDate,
       order_no AS orderNo,
       other_order_no_1 AS otherOrderNo1,
       other_order_no_2 AS otherOrderNo2
     FROM ${quoteProjectionTable(tableName)}
     WHERE partition_date >= ?
       AND (
         order_no IN (${placeholders})
         OR other_order_no_1 IN (${placeholders})
         OR other_order_no_2 IN (${placeholders})
       )
     LIMIT ?`,
    values,
  );
  return rows;
}

export async function lookupInvoiceOrders(orderNos: string[]) {
  const inputs = normalizeInvoiceOrderInputs(orderNos);
  if (inputs.length === 0) {
    return {
      inputs: [],
      matches: [],
      orders: [],
      indexing: { pendingJobs: 0, failedJobs: 0 },
      truncated: false,
    };
  }

  const connection = await createMysqlConnection();
  const projectionConnection = await createTicketProjectionConnection();
  try {
    const cutoffDate = getInvoiceOrderRetentionCutoffDate();
    const candidateLimit = Math.min(Math.max(inputs.length * 50, 200), 5_000);
    const projectionRows = await runWithCrossAppDbHeavyLock(
      "invoice-recognized-order-lookup-hot",
      () => scanProjectionTable(
        projectionConnection,
        "recognized_invoice_orders",
        inputs,
        candidateLimit,
        cutoffDate,
      ),
    );
    // 同一单号可能在不同月份对应多笔订单；即使热表已命中也必须继续查归档窄表。
    if (projectionRows.length < candidateLimit) {
      for (const tableName of await listProjectionArchiveTables(projectionConnection, cutoffDate)) {
        const rows = await runWithCrossAppDbHeavyLock(
          "invoice-recognized-order-lookup-archive",
          () => scanProjectionTable(
            projectionConnection,
            tableName,
            inputs,
            candidateLimit - projectionRows.length,
            cutoffDate,
          ),
        );
        projectionRows.push(...rows);
        if (projectionRows.length >= candidateLimit) break;
      }
    }

    const matchedByLocator = new Map<string, {
      orderFileId: number;
      billDetailId: number;
      partitionDate: string;
      matchedIdentifiers: Array<{ value: string; type: string }>;
      allIdentifiers: Array<{ value: string; type: string }>;
    }>();
    for (const row of projectionRows) {
      const partitionDate = String(row.partitionDate).slice(0, 10);
      // bill_detail_id 在冷热明细间全局唯一；归档搬运或重投影交界期按明细 ID 去重。
      const key = String(Number(row.billDetailId));
      const allIdentifiers = projectionIdentifiers(row);
      const matchedIdentifiers = allIdentifiers.filter((identifier) => inputs.includes(identifier.value));
      const item = matchedByLocator.get(key) ?? {
        orderFileId: Number(row.orderFileId),
        billDetailId: Number(row.billDetailId),
        partitionDate,
        matchedIdentifiers: [],
        allIdentifiers,
      };
      for (const identifier of matchedIdentifiers) {
        if (!item.matchedIdentifiers.some((current) => current.value === identifier.value && current.type === identifier.type)) {
          item.matchedIdentifiers.push(identifier);
        }
      }
      matchedByLocator.set(key, item);
    }

    const locatorsByPartition = new Map<string, number[]>();
    for (const locator of matchedByLocator.values()) {
      const ids = locatorsByPartition.get(locator.partitionDate) ?? [];
      ids.push(locator.billDetailId);
      locatorsByPartition.set(locator.partitionDate, ids);
    }

    const detailByLocator = new Map<string, DetailRow>();
    for (const [partitionDate, detailIds] of locatorsByPartition) {
      const uniqueIds = Array.from(new Set(detailIds));
      const sources = await getDetailSources(connection, partitionDate);
      for (const tableName of sources) {
        const rows = await runWithCrossAppDbHeavyLock(
          "invoice-recognized-order-detail-lookup",
          () => loadDetailRows(connection, tableName, uniqueIds, partitionDate),
        );
        for (const row of rows) {
          const key = locatorKey(Number(row.id), String(row.partitionDate).slice(0, 10));
          if (!detailByLocator.has(key)) detailByLocator.set(key, row);
        }
      }
    }

    // 极少数跨日期转移与投影批次恰好并发时，窄表中的旧分区可能先于重投影。
    // 只对正常定位没有读到的候选按全局唯一明细 ID 走主键兜底，不影响常规查询成本。
    const unresolvedById = new Map<number, string[]>();
    for (const locator of matchedByLocator.values()) {
      const key = locatorKey(locator.billDetailId, locator.partitionDate);
      if (detailByLocator.has(key)) continue;
      const keys = unresolvedById.get(locator.billDetailId) ?? [];
      keys.push(key);
      unresolvedById.set(locator.billDetailId, keys);
    }
    if (unresolvedById.size > 0) {
      for (const tableName of await getAllDetailSources(connection, cutoffDate)) {
        const unresolvedIds = Array.from(unresolvedById.keys());
        if (unresolvedIds.length === 0) break;
        const rows = await runWithCrossAppDbHeavyLock(
          "invoice-recognized-order-detail-fallback",
          () => loadDetailRows(connection, tableName, unresolvedIds),
        );
        for (const row of rows) {
          const detailId = Number(row.id);
          for (const staleKey of unresolvedById.get(detailId) ?? []) {
            detailByLocator.set(staleKey, row);
          }
          unresolvedById.delete(detailId);
        }
      }
    }

    const locatedOrders = Array.from(matchedByLocator.values())
      .map((locator) => {
        const key = locatorKey(locator.billDetailId, locator.partitionDate);
        const detail = detailByLocator.get(key);
        return detail ? {
          ...detail,
          matchedIdentifiers: labelInvoiceOrderIdentifiers(
            locator.matchedIdentifiers,
            detail.identifierFieldSnapshot,
          ),
          allIdentifiers: labelInvoiceOrderIdentifiers(
            locator.allIdentifiers,
            detail.identifierFieldSnapshot,
          ),
        } : null;
      })
      .filter((item): item is DetailRow & {
        matchedIdentifiers: InvoiceOrderIdentifierSnapshot[];
        allIdentifiers: InvoiceOrderIdentifierSnapshot[];
      } => Boolean(item));

    const orders = await loadOrderMetadata(connection, locatedOrders);

    const matches = inputs.map((input) => {
      const matchedOrders = orders.filter((order) => order.matchedIdentifiers.some((item) => item.value === input));
      return { input, orderCount: matchedOrders.length, orders: matchedOrders };
    });
    const [[projectionState]] = await connection.query<(RowDataPacket & { pendingJobs: number; failedJobs: number })[]>(
      `SELECT
         SUM(status IN ('queued', 'running', 'retry_wait')) AS pendingJobs,
         SUM(status = 'failed') AS failedJobs
       FROM invoice_recognized_projection_jobs`,
    );

    return {
      inputs,
      matches,
      orders,
      indexing: {
        pendingJobs: Number(projectionState?.pendingJobs || 0),
        failedJobs: Number(projectionState?.failedJobs || 0),
      },
      truncated: projectionRows.length >= candidateLimit,
    };
  } finally {
    await projectionConnection.end();
    await connection.end();
  }
}
