import type { RowDataPacket } from "mysql2/promise";
import { createMysqlConnection } from "../queries/connection";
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
import {
  INVOICE_ONLY_ORDER_DETAIL_TABLE,
  INVOICE_ONLY_ORDER_SOURCE,
  RECOGNITION_ORDER_SOURCE,
  invoiceOrderDetailKey,
  type InvoiceOrderSourceType,
} from "./invoiceOrderSource";

type Connection = Awaited<ReturnType<typeof createMysqlConnection>>;

type DetailSourceRow = RowDataPacket & {
  sourceType: InvoiceOrderSourceType;
  id: number;
  orderFileId: number;
  ruleId: number | null;
  ruleName: string | null;
  billNo: string | null;
  otherOrderNo1: string | null;
  otherOrderNo2: string | null;
  billDate: string;
  partitionDate: string;
  description: string | null;
  rawData: unknown;
  keywordField: string | null;
  totalAmount: string;
  refundAmount: string;
  matchResultId: number | null;
  ruleItemId: number | null;
  matchStatus: string;
  operationStatus: string;
  lifecycleStatus: string;
  detailPackageType: string | null;
  identifierFieldSnapshot: unknown;
};

type DetailRow = Omit<DetailSourceRow, "rawData" | "keywordField"> & {
  sourceTable: string;
  descriptionFieldName: string;
  matchedIdentifiers: InvoiceOrderIdentifierSnapshot[];
  identifiers: InvoiceOrderIdentifierSnapshot[];
};

export type InvoiceOrderLookupRow = DetailRow & {
  splitChildCount: number;
  splitRecognizedChildCount: number;
  recognitionProjectNames: string[];
};

export type InvoiceOrderClaimHint = {
  sourceType: InvoiceOrderSourceType;
  billDetailId: number;
  requestId: number;
  status: "reserved" | "invoiced" | "refunded";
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

function assertDetailTable(tableName: string) {
  if (tableName !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(tableName)) {
    throw new Error("订单明细来源表名称异常");
  }
}

async function listDetailTables(connection: Connection, cutoffDate: string) {
  const [rows] = await connection.query<Array<RowDataPacket & { tableName: string }>>(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name REGEXP '^bill_details_archive_[0-9]{6}$'
     ORDER BY table_name DESC`,
  );
  return [
    "bill_details",
    ...rows
      .map((row) => String(row.tableName || ""))
      .filter((tableName) => isMonthlyArchiveTableRetained(tableName, cutoffDate)),
  ];
}

function rawIdentifiers(row: Pick<DetailSourceRow, "billNo" | "otherOrderNo1" | "otherOrderNo2">) {
  return [
    { type: "order_no", value: row.billNo },
    { type: "other_order_no_1", value: row.otherOrderNo1 },
    { type: "other_order_no_2", value: row.otherOrderNo2 },
  ].filter((item): item is { type: "order_no" | "other_order_no_1" | "other_order_no_2"; value: string } => (
    Boolean(String(item.value || "").trim())
  ));
}

async function scanDetailTable(
  connection: Connection,
  tableName: string,
  inputs: string[],
  cutoffDate: string,
  limit: number,
) {
  assertDetailTable(tableName);
  if (inputs.length === 0 || limit <= 0) return [];
  const placeholders = inputs.map(() => "?").join(", ");
  const [rows] = await connection.query<DetailSourceRow[]>(
    `SELECT
       bd.id,
       'recognition_order' AS sourceType,
       bd.order_file_id AS orderFileId,
       COALESCE(bd.rule_id, ofl.rule_id) AS ruleId,
       rr.rule_name AS ruleName,
       bd.bill_no AS billNo,
       bd.invoice_other_order_no_1 AS otherOrderNo1,
       bd.invoice_other_order_no_2 AS otherOrderNo2,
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
       ofl.detail_package_type AS detailPackageType,
       ofl.invoice_order_no_field_snapshot AS identifierFieldSnapshot
     FROM ${tableName} bd
     LEFT JOIN order_files ofl ON ofl.id = bd.order_file_id
     LEFT JOIN recognition_rules rr ON rr.id = COALESCE(bd.rule_id, ofl.rule_id)
     LEFT JOIN rule_items item ON item.id = bd.rule_item_id
     WHERE bd.partition_date >= ?
       AND bd.detail_split_file_id IS NULL
       AND (
         bd.bill_no IN (${placeholders})
         OR bd.invoice_other_order_no_1 IN (${placeholders})
         OR bd.invoice_other_order_no_2 IN (${placeholders})
       )
     ORDER BY bd.partition_date DESC, bd.id DESC
     LIMIT ?`,
    [cutoffDate, ...inputs, ...inputs, ...inputs, limit],
  );
  return rows;
}

async function scanInvoiceOnlyDetailTable(
  connection: Connection,
  inputs: string[],
  cutoffDate: string,
  limit: number,
) {
  if (inputs.length === 0 || limit <= 0) return [];
  const placeholders = inputs.map(() => "?").join(", ");
  const [rows] = await connection.query<DetailSourceRow[]>(
    `SELECT
       detail.id,
       'invoice_only' AS sourceType,
       detail.order_file_id AS orderFileId,
       file.rule_id AS ruleId,
       rule.rule_name AS ruleName,
       detail.bill_no AS billNo,
       detail.invoice_other_order_no_1 AS otherOrderNo1,
       detail.invoice_other_order_no_2 AS otherOrderNo2,
       DATE(detail.order_datetime) AS billDate,
       DATE(detail.order_datetime) AS partitionDate,
       detail.description,
       NULL AS rawData,
       rule.description_field AS keywordField,
       detail.total_amount AS totalAmount,
       0.00 AS refundAmount,
       NULL AS matchResultId,
       NULL AS ruleItemId,
       'invoice_only' AS matchStatus,
       'active' AS operationStatus,
       'normal' AS lifecycleStatus,
       '不认账' AS detailPackageType,
       file.invoice_order_no_field_snapshot AS identifierFieldSnapshot
     FROM invoice_only_order_details detail
     INNER JOIN invoice_only_order_files file ON file.id = detail.order_file_id
     INNER JOIN invoice_only_rules rule ON rule.id = file.rule_id
     WHERE detail.order_datetime >= CONCAT(?, ' 00:00:00')
       AND (
         detail.bill_no IN (${placeholders})
         OR detail.invoice_other_order_no_1 IN (${placeholders})
         OR detail.invoice_other_order_no_2 IN (${placeholders})
       )
     ORDER BY detail.order_datetime DESC, detail.id DESC
     LIMIT ?`,
    [cutoffDate, ...inputs, ...inputs, ...inputs, limit],
  );
  return rows;
}

async function loadOrderMetadata(connection: Connection, orders: DetailRow[]) {
  const splitByDetail = new Map<string, { childCount: number; recognizedCount: number; matchResultIds: number[] }>();
  const idsBySource = new Map<string, number[]>();
  for (const order of orders) {
    if (order.sourceType !== RECOGNITION_ORDER_SOURCE) continue;
    const ids = idsBySource.get(order.sourceTable) ?? [];
    ids.push(Number(order.id));
    idsBySource.set(order.sourceTable, ids);
  }
  for (const [tableName, ids] of idsBySource) {
    assertDetailTable(tableName);
    const uniqueIds = Array.from(new Set(ids));
    const placeholders = uniqueIds.map(() => "?").join(", ");
    const rows = await runWithCrossAppDbHeavyLock("invoice-order-fact-split-lookup", async () => {
      const [result] = await connection.query<SplitRecognitionRow[]>(
        `SELECT split_source_detail_id AS sourceDetailId, match_result_id AS matchResultId
         FROM ${tableName}
         WHERE split_source_detail_id IN (${placeholders})`,
        uniqueIds,
      );
      return result;
    });
    for (const row of rows) {
      const detailId = Number(row.sourceDetailId);
      const detailKey = invoiceOrderDetailKey(RECOGNITION_ORDER_SOURCE, detailId);
      const summary = splitByDetail.get(detailKey) ?? { childCount: 0, recognizedCount: 0, matchResultIds: [] };
      summary.childCount += 1;
      const resultId = Number(row.matchResultId || 0);
      if (resultId) {
        summary.recognizedCount += 1;
        if (!summary.matchResultIds.includes(resultId)) summary.matchResultIds.push(resultId);
      }
      splitByDetail.set(detailKey, summary);
    }
  }

  const matchResultIds = Array.from(new Set(orders.flatMap((order) => {
    const directId = Number(order.matchResultId || 0);
    const detailKey = invoiceOrderDetailKey(order.sourceType, order.id);
    return [...(directId ? [directId] : []), ...(splitByDetail.get(detailKey)?.matchResultIds ?? [])];
  })));
  const projectByResult = new Map<number, string>();
  if (matchResultIds.length > 0) {
    const placeholders = matchResultIds.map(() => "?").join(", ");
    const rows = await runWithCrossAppDbHeavyLock("invoice-order-project-lookup", async () => {
      const [result] = await connection.query<RecognitionProjectRow[]>(
        `SELECT id, income_project AS incomeProject,
                platform_project_name AS platformProjectName,
                platform_project_display_name AS platformProjectDisplayName
         FROM match_results WHERE id IN (${placeholders})`,
        matchResultIds,
      );
      return result;
    });
    for (const row of rows) {
      const name = formatInvoiceOrderPlatformProject(
        row.platformProjectDisplayName || row.platformProjectName || row.incomeProject,
      );
      if (name) projectByResult.set(Number(row.id), name);
    }
  }

  return orders.map((order): InvoiceOrderLookupRow => {
    const split = splitByDetail.get(invoiceOrderDetailKey(order.sourceType, order.id))
      ?? { childCount: 0, recognizedCount: 0, matchResultIds: [] };
    const directId = Number(order.matchResultId || 0);
    const recognitionProjectNames = Array.from(new Set([
      ...(directId ? [projectByResult.get(directId)] : []),
      ...split.matchResultIds.map((id) => projectByResult.get(id)),
    ].filter((value): value is string => Boolean(value))));
    return {
      ...order,
      splitChildCount: split.childCount,
      splitRecognizedChildCount: split.recognizedCount,
      recognitionProjectNames,
    };
  });
}

// 先查本地开票窄表用于快速标记；即使命中也继续查订单事实，以保留同一输入单号的全部明细。
export async function lookupInvoiceOrderClaimHints(orderNos: string[]) {
  const inputs = normalizeInvoiceOrderInputs(orderNos);
  if (inputs.length === 0) return new Map<string, InvoiceOrderClaimHint>();
  const connection = await createMysqlConnection();
  try {
    const placeholders = inputs.map(() => "?").join(", ");
    const [rows] = await connection.query<Array<RowDataPacket & InvoiceOrderClaimHint>>(
      `SELECT source_type AS sourceType, bill_detail_id AS billDetailId, request_id AS requestId, status
       FROM invoice_order_claims
       WHERE partition_date >= ?
         AND (
           order_no IN (${placeholders})
           OR other_order_no_1 IN (${placeholders})
           OR other_order_no_2 IN (${placeholders})
         )`,
      [getInvoiceOrderRetentionCutoffDate(), ...inputs, ...inputs, ...inputs],
    );
    return new Map(rows.map((row) => [invoiceOrderDetailKey(row.sourceType, row.billDetailId), {
      sourceType: row.sourceType,
      billDetailId: Number(row.billDetailId),
      requestId: Number(row.requestId),
      status: row.status,
    }]));
  } finally {
    await connection.end();
  }
}

export async function lookupInvoiceOrders(orderNos: string[]) {
  const inputs = normalizeInvoiceOrderInputs(orderNos);
  if (inputs.length === 0) return { inputs: [], matches: [], orders: [], truncated: false };

  const connection = await createMysqlConnection();
  try {
    const cutoffDate = getInvoiceOrderRetentionCutoffDate();
    const candidateLimit = Math.min(Math.max(inputs.length * 50, 200), 5_000);
    const rowsById = new Map<string, DetailSourceRow & { sourceTable: string }>();
    let truncated = false;
    for (const tableName of await listDetailTables(connection, cutoffDate)) {
      const remaining = candidateLimit - rowsById.size;
      if (remaining <= 0) break;
      const rows = await runWithCrossAppDbHeavyLock(
        "invoice-order-fact-lookup",
        () => scanDetailTable(connection, tableName, inputs, cutoffDate, remaining),
      );
      if (rows.length >= remaining) truncated = true;
      for (const row of rows) {
        const detailKey = invoiceOrderDetailKey(row.sourceType, row.id);
        if (!rowsById.has(detailKey)) rowsById.set(detailKey, { ...row, sourceTable: tableName });
      }
    }
    const remaining = candidateLimit - rowsById.size;
    if (remaining > 0) {
      const rows = await runWithCrossAppDbHeavyLock(
        "invoice-only-order-fact-lookup",
        () => scanInvoiceOnlyDetailTable(connection, inputs, cutoffDate, remaining),
      );
      if (rows.length >= remaining) truncated = true;
      for (const row of rows) {
        const detailKey = invoiceOrderDetailKey(INVOICE_ONLY_ORDER_SOURCE, row.id);
        if (!rowsById.has(detailKey)) {
          rowsById.set(detailKey, { ...row, sourceTable: INVOICE_ONLY_ORDER_DETAIL_TABLE });
        }
      }
    }

    const located = Array.from(rowsById.values()).map((row): DetailRow => {
      const identifiers = rawIdentifiers(row);
      const matched = identifiers.filter((identifier) => inputs.includes(identifier.value));
      const { rawData, keywordField, ...detail } = row;
      return {
        ...detail,
        descriptionFieldName: resolveInvoiceOrderDescriptionFieldName({
          description: row.description,
          keywordField,
          rawData,
        }),
        matchedIdentifiers: labelInvoiceOrderIdentifiers(matched, row.identifierFieldSnapshot),
        identifiers: labelInvoiceOrderIdentifiers(identifiers, row.identifierFieldSnapshot),
      };
    });
    const orders = await loadOrderMetadata(connection, located);
    return {
      inputs,
      matches: inputs.map((input) => {
        const matchedOrders = orders.filter((order) => order.matchedIdentifiers.some((item) => item.value === input));
        return { input, orderCount: matchedOrders.length, orders: matchedOrders };
      }),
      orders,
      truncated,
    };
  } finally {
    await connection.end();
  }
}
