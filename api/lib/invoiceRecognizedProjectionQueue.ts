import { randomUUID } from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import {
  createMysqlConnection,
  createTicketProjectionConnection,
} from "../queries/connection";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";
import {
  buildRecognizedInvoiceOrderProjection,
  normalizeInvoiceOrderFieldSnapshot,
} from "./invoiceOrderIdentifiers";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
  isMonthlyArchiveTableFullyExpired,
  isMonthlyArchiveTableRetained,
} from "./invoiceOrderRetention";
import {
  INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS,
  normalizeProjectionPollDelayMs,
} from "./invoiceRecognizedProjectionScheduler";
import { getRecognizedInvoiceProjectionArchiveTable } from "./invoiceRecognizedProjectionTables";

const WORKER_SCHEDULER_VERSION = 3;
const BATCH_SIZE = 1_000;
const LEASE_MINUTES = 10;
const SYSTEM_RETRY_SECONDS = 30;
const MAX_SYSTEM_ERRORS = 3;
const RECONCILE_INTERVAL_MS = 60_000;
const ORPHAN_RECONCILE_INTERVAL_MS = 10 * 60_000;
const RETENTION_CLEANUP_INTERVAL_MS = 24 * 60 * 60_000;
const RETENTION_CLEANUP_CONTINUE_DELAY_MS = 60_000;
const RETENTION_DELETE_BATCH_SIZE = 10_000;
const RETENTION_DROP_TABLE_BATCH_SIZE = 12;

type ClaimedProjectionTask = {
  id: number;
  orderFileId: number;
  fieldSnapshot: unknown;
  generation: number;
  cursorPartitionDate: string | null;
  cursorDetailId: number;
  systemErrorCount: number;
};

type DetailRow = RowDataPacket & {
  id: number;
  orderFileId: number;
  billNo: string | null;
  partitionDate: string;
  rawData: unknown;
  sourceTable: string;
};

type NextWakeRow = RowDataPacket & {
  delayMs: string | number | null;
};

type WorkerState = {
  started: boolean;
  running: boolean;
  wakeRequested: boolean;
  schedulerVersion: number;
  lastReconcileAt: number;
  lastOrphanReconcileAt: number;
  nextRetentionCleanupAt: number;
  orphanTableName: string | null;
  orphanCursorOrderFileId: number;
  processTask: (task: ClaimedProjectionTask) => Promise<void>;
  timer?: NodeJS.Timeout;
};

const globalWorkerState = globalThis as typeof globalThis & {
  __ticketRecognizedInvoiceProjectionWorker?: WorkerState;
};

function getWorkerState() {
  globalWorkerState.__ticketRecognizedInvoiceProjectionWorker ??= {
    started: false,
    running: false,
    wakeRequested: false,
    schedulerVersion: WORKER_SCHEDULER_VERSION,
    lastReconcileAt: 0,
    nextRetentionCleanupAt: 0,
    // 孤儿清理按维护索引小批次推进，不在进程启动时争抢数据库。
    lastOrphanReconcileAt: Date.now(),
    orphanTableName: null,
    orphanCursorOrderFileId: 0,
    processTask: processProjectionBatch,
  };
  return globalWorkerState.__ticketRecognizedInvoiceProjectionWorker;
}

async function getNextPollDelayMs() {
  const connection = await createMysqlConnection();
  try {
    const [rows] = await connection.query<NextWakeRow[]>(
      `SELECT
         TIMESTAMPDIFF(MICROSECOND, NOW(), MIN(scheduled.next_at)) / 1000 AS delayMs
       FROM (
         SELECT available_at AS next_at
         FROM invoice_recognized_projection_jobs
         WHERE status IN ('queued', 'retry_wait')
         UNION ALL
         SELECT lease_expires_at AS next_at
         FROM invoice_recognized_projection_jobs
         WHERE status = 'running'
           AND lease_expires_at IS NOT NULL
       ) scheduled`,
    );
    return normalizeProjectionPollDelayMs(rows[0]?.delayMs);
  } finally {
    await connection.end();
  }
}

function schedulePoll(leaseOwner: string, delayMs: number) {
  const state = getWorkerState();
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(() => {
    state.timer = undefined;
    void pollQueue(leaseOwner);
  }, Math.max(0, delayMs));
  state.timer.unref();
}

function normalizeDate(value: unknown) {
  return String(value ?? "").slice(0, 10);
}

function isProjectionArchiveTable(tableName: string) {
  return /^recognized_invoice_orders_archive_\d{6}$/.test(tableName);
}

function quoteTableName(tableName: string) {
  if (tableName !== "recognized_invoice_orders" && !isProjectionArchiveTable(tableName)) {
    throw new Error("票据窄表名称异常");
  }
  return `\`${tableName}\``;
}

async function ensureProjectionArchiveTable(
  connection: Awaited<ReturnType<typeof createTicketProjectionConnection>>,
  tableName: string,
) {
  if (!isProjectionArchiveTable(tableName)) throw new Error("票据窄表归档名称异常");
  await connection.query(
    `CREATE TABLE IF NOT EXISTS ${quoteTableName(tableName)} LIKE recognized_invoice_orders`,
  );
}

async function listProjectionTables() {
  const connection = await createTicketProjectionConnection();
  try {
    const [rows] = await connection.query<(RowDataPacket & { tableName: string })[]>(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND (
           table_name = 'recognized_invoice_orders'
           OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
         )
       ORDER BY table_name`,
    );
    return rows
      .map((row) => String(row.tableName || ""))
      .filter((tableName) => tableName === "recognized_invoice_orders" || isProjectionArchiveTable(tableName));
  } finally {
    await connection.end();
  }
}

async function reconcileWaitingProjectionJobs() {
  const connection = await createMysqlConnection();
  try {
    const cutoffDate = getInvoiceOrderRetentionCutoffDate();
    const [waitingRows] = await connection.query<(RowDataPacket & { id: number })[]>(
      `SELECT projection_job.id
       FROM invoice_recognized_projection_jobs projection_job
       WHERE projection_job.status = 'waiting_recognition'
         AND EXISTS (
           SELECT 1
           FROM bill_details detail
           WHERE detail.order_file_id = projection_job.order_file_id
             AND detail.partition_date >= ?
             AND detail.detail_split_file_id IS NULL
             AND detail.match_result_id IS NOT NULL
           LIMIT 1
         )
       ORDER BY projection_job.id
       LIMIT 20`,
      [cutoffDate],
    );
    if (waitingRows.length > 0) {
      const placeholders = waitingRows.map(() => "?").join(", ");
      await connection.execute(
        `UPDATE invoice_recognized_projection_jobs
         SET generation = generation + 1,
             status = 'queued',
             available_at = NOW(),
             last_error = NULL
         WHERE id IN (${placeholders})`,
        waitingRows.map((row) => Number(row.id)),
      );
    }
  } finally {
    await connection.end();
  }
}

async function claimNextTask(leaseOwner: string): Promise<ClaimedProjectionTask | null> {
  const connection = await createMysqlConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'queued', lease_owner = NULL, lease_expires_at = NULL,
           available_at = NOW(), last_error = '任务租约过期，已自动恢复'
       WHERE status = 'running'
         AND lease_expires_at IS NOT NULL
         AND lease_expires_at < NOW()`,
    );
    const [rows] = await connection.query<(RowDataPacket & {
      id: number;
      orderFileId: number;
      fieldSnapshot: unknown;
      generation: number;
      cursorPartitionDate: string | null;
      cursorDetailId: number;
      systemErrorCount: number;
    })[]>(
      `SELECT
         id,
         order_file_id AS orderFileId,
         field_snapshot AS fieldSnapshot,
         generation,
         cursor_partition_date AS cursorPartitionDate,
         cursor_detail_id AS cursorDetailId,
         system_error_count AS systemErrorCount
       FROM invoice_recognized_projection_jobs
       WHERE status IN ('queued', 'retry_wait') AND available_at <= NOW()
       ORDER BY available_at, id
       LIMIT 1
       FOR UPDATE SKIP LOCKED`,
    );
    const row = rows[0];
    if (!row) {
      await connection.commit();
      return null;
    }
    await connection.execute(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'running', processing_generation = generation,
           attempt_count = attempt_count + 1,
           lease_owner = ?, lease_expires_at = DATE_ADD(NOW(), INTERVAL ? MINUTE),
           started_at = COALESCE(started_at, NOW()), finished_at = NULL
       WHERE id = ?`,
      [leaseOwner, LEASE_MINUTES, row.id],
    );
    await connection.commit();
    return {
      id: Number(row.id),
      orderFileId: Number(row.orderFileId),
      fieldSnapshot: row.fieldSnapshot,
      generation: Number(row.generation || 0),
      cursorPartitionDate: row.cursorPartitionDate ? normalizeDate(row.cursorPartitionDate) : null,
      cursorDetailId: Number(row.cursorDetailId || 0),
      systemErrorCount: Number(row.systemErrorCount || 0),
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function listPartitionDates(orderFileId: number) {
  const connection = await createMysqlConnection();
  try {
    const cutoffDate = getInvoiceOrderRetentionCutoffDate();
    const [rows] = await connection.query<(RowDataPacket & { partitionDate: string })[]>(
      `SELECT partition_date AS partitionDate
       FROM order_file_partitions
       WHERE order_file_id = ? AND detail_count > 0
         AND partition_date >= ?
       ORDER BY partition_date`,
      [orderFileId, cutoffDate],
    );
    const recorded = rows
      .map((row) => normalizeDate(row.partitionDate))
      .filter((partitionDate) => isInvoiceOrderPartitionRetained(partitionDate, cutoffDate));
    if (recorded.length > 0) return recorded;

    const [archiveRows] = await connection.query<(RowDataPacket & { tableName: string })[]>(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name REGEXP '^bill_details_archive_[0-9]{6}$'
       ORDER BY table_name`,
    );
    const sourceTables = [
      "bill_details",
      ...archiveRows
        .map((row) => String(row.tableName || ""))
        .filter((tableName) => (
          /^bill_details_archive_\d{6}$/.test(tableName)
          && isMonthlyArchiveTableRetained(tableName, cutoffDate)
        )),
    ];
    const dates = new Set<string>();
    for (const tableName of sourceTables) {
      const [partitionRows] = await connection.query<(RowDataPacket & { partitionDate: string })[]>(
        `SELECT DISTINCT partition_date AS partitionDate
         FROM ${tableName}
         WHERE order_file_id = ?
           AND partition_date >= ?
           AND detail_split_file_id IS NULL`,
        [orderFileId, cutoffDate],
      );
      for (const row of partitionRows) dates.add(normalizeDate(row.partitionDate));
    }
    return Array.from(dates)
      .filter((partitionDate) => isInvoiceOrderPartitionRetained(partitionDate, cutoffDate))
      .sort();
  } finally {
    await connection.end();
  }
}

async function getDetailSources(partitionDate: string) {
  const connection = await createMysqlConnection();
  try {
    const sources = ["bill_details"];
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
    return sources;
  } finally {
    await connection.end();
  }
}

async function loadDetailBatch(task: ClaimedProjectionTask, partitionDate: string) {
  const sources = await getDetailSources(partitionDate);
  const rowsById = new Map<number, DetailRow>();
  const connection = await createMysqlConnection();
  try {
    for (const tableName of sources) {
      const [rows] = await connection.query<DetailRow[]>(
        `SELECT
           detail.id,
           detail.order_file_id AS orderFileId,
           detail.bill_no AS billNo,
           detail.partition_date AS partitionDate,
           detail.raw_data AS rawData
         FROM ${tableName} detail
         WHERE detail.order_file_id = ?
           AND detail.partition_date = ?
           AND detail.detail_split_file_id IS NULL
           AND detail.match_result_id IS NOT NULL
           AND detail.id > ?
         ORDER BY detail.id
         LIMIT ?`,
        [task.orderFileId, partitionDate, task.cursorDetailId, BATCH_SIZE],
      );
      for (const row of rows) {
        const id = Number(row.id);
        if (!rowsById.has(id)) rowsById.set(id, { ...row, sourceTable: tableName });
      }
    }
    return Array.from(rowsById.values())
      .sort((left, right) => Number(left.id) - Number(right.id))
      .slice(0, BATCH_SIZE);
  } finally {
    await connection.end();
  }
}

function targetTableForDetail(detail: DetailRow) {
  return /^bill_details_archive_\d{6}$/.test(detail.sourceTable)
    ? getRecognizedInvoiceProjectionArchiveTable(detail.partitionDate)
    : "recognized_invoice_orders";
}

async function writeProjectionRows(task: ClaimedProjectionTask, batch: DetailRow[]) {
  const snapshot = normalizeInvoiceOrderFieldSnapshot(task.fieldSnapshot);
  const rowsByTable = new Map<string, Array<{
    detail: DetailRow;
    primaryOrderNo: string | null;
    financialFlowNo: string | null;
    businessFlowNo: string | null;
    merchantOrderNo: string | null;
  }>>();
  for (const detail of batch) {
    const projection = buildRecognizedInvoiceOrderProjection({
      rawData: detail.rawData,
      billNo: detail.billNo,
      fieldSnapshot: snapshot,
    });
    if (!Object.values(projection).some(Boolean)) continue;
    const tableName = targetTableForDetail(detail);
    const rows = rowsByTable.get(tableName) ?? [];
    rows.push({ detail, ...projection });
    rowsByTable.set(tableName, rows);
  }

  const connection = await createTicketProjectionConnection();
  try {
    for (const tableName of rowsByTable.keys()) {
      if (isProjectionArchiveTable(tableName)) await ensureProjectionArchiveTable(connection, tableName);
    }
    await connection.beginTransaction();
    for (const [tableName, rows] of rowsByTable) {
      if (rows.length === 0) continue;
      const placeholders = rows.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      const values = rows.flatMap((row) => [
        normalizeDate(row.detail.partitionDate),
        Number(row.detail.id),
        Number(row.detail.orderFileId || task.orderFileId),
        row.primaryOrderNo,
        row.financialFlowNo,
        row.businessFlowNo,
        row.merchantOrderNo,
        task.generation,
      ]);
      await connection.query(
        `INSERT INTO ${quoteTableName(tableName)} (
           partition_date, bill_detail_id, order_file_id, primary_order_no,
           financial_flow_no, business_flow_no, merchant_order_no, source_generation
         ) VALUES ${placeholders}
         ON DUPLICATE KEY UPDATE
           order_file_id = VALUES(order_file_id),
           primary_order_no = VALUES(primary_order_no),
           financial_flow_no = VALUES(financial_flow_no),
           business_flow_no = VALUES(business_flow_no),
           merchant_order_no = VALUES(merchant_order_no),
           source_generation = VALUES(source_generation)`,
        values,
      );
    }
    await connection.commit();
    return Array.from(rowsByTable.values()).reduce((sum, rows) => sum + rows.length, 0);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

async function resetForNewGeneration(task: ClaimedProjectionTask) {
  const connection = await createMysqlConnection();
  try {
    await connection.execute(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'queued', processing_generation = 0,
           cursor_partition_date = NULL, cursor_detail_id = 0,
           projected_detail_count = 0, system_error_count = 0,
           available_at = NOW(), lease_owner = NULL, lease_expires_at = NULL,
           last_error = NULL, finished_at = NULL
       WHERE id = ? AND generation <> ?`,
      [task.id, task.generation],
    );
  } finally {
    await connection.end();
  }
}

async function finalizeProjectionTask(task: ClaimedProjectionTask) {
  const sourceConnection = await createMysqlConnection();
  try {
    const [[state]] = await sourceConnection.query<(RowDataPacket & { generation: number })[]>(
      `SELECT generation FROM invoice_recognized_projection_jobs WHERE id = ? LIMIT 1`,
      [task.id],
    );
    if (!state || Number(state.generation) !== task.generation) {
      await resetForNewGeneration(task);
      return;
    }
  } finally {
    await sourceConnection.end();
  }

  const projectionTables = await listProjectionTables();
  const targetConnection = await createTicketProjectionConnection();
  try {
    await targetConnection.beginTransaction();
    for (const tableName of projectionTables) {
      await targetConnection.execute(
        `DELETE FROM ${quoteTableName(tableName)}
         WHERE order_file_id = ? AND source_generation <> ?`,
        [task.orderFileId, task.generation],
      );
    }
    await targetConnection.commit();
  } catch (error) {
    await targetConnection.rollback();
    throw error;
  } finally {
    await targetConnection.end();
  }

  const connection = await createMysqlConnection();
  try {
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'succeeded', processing_generation = generation,
           system_error_count = 0, lease_owner = NULL, lease_expires_at = NULL,
           last_error = NULL, finished_at = NOW()
       WHERE id = ? AND generation = ? AND processing_generation = ?`,
      [task.id, task.generation, task.generation],
    );
    if (result.affectedRows !== 1) await resetForNewGeneration(task);
  } finally {
    await connection.end();
  }
}

async function markPartitionFinished(
  task: ClaimedProjectionTask,
  partitions: string[],
  currentPartition: string,
) {
  const currentIndex = partitions.indexOf(currentPartition);
  const nextPartition = currentIndex >= 0 ? partitions[currentIndex + 1] : undefined;
  if (!nextPartition) {
    await finalizeProjectionTask(task);
    return;
  }
  const connection = await createMysqlConnection();
  try {
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'queued', cursor_partition_date = ?, cursor_detail_id = 0,
           system_error_count = 0, available_at = DATE_ADD(NOW(), INTERVAL 1 SECOND),
           lease_owner = NULL, lease_expires_at = NULL, last_error = NULL
       WHERE id = ? AND generation = ? AND processing_generation = ?`,
      [nextPartition, task.id, task.generation, task.generation],
    );
    if (result.affectedRows !== 1) await resetForNewGeneration(task);
  } finally {
    await connection.end();
  }
}

async function processProjectionBatch(task: ClaimedProjectionTask) {
  const partitions = await listPartitionDates(task.orderFileId);
  if (partitions.length === 0) {
    await finalizeProjectionTask(task);
    return;
  }
  const currentPartition = task.cursorPartitionDate && partitions.includes(task.cursorPartitionDate)
    ? task.cursorPartitionDate
    : partitions[0];
  const batch = await loadDetailBatch(task, currentPartition);
  if (batch.length === 0) {
    await markPartitionFinished(task, partitions, currentPartition);
    return;
  }

  const projectedCount = await writeProjectionRows(task, batch);
  const lastDetailId = Number(batch[batch.length - 1]?.id || task.cursorDetailId);
  const connection = await createMysqlConnection();
  try {
    const [result] = await connection.execute<ResultSetHeader>(
      `UPDATE invoice_recognized_projection_jobs
       SET status = 'queued', cursor_partition_date = ?, cursor_detail_id = ?,
           projected_detail_count = projected_detail_count + ?,
           system_error_count = 0, available_at = DATE_ADD(NOW(), INTERVAL 1 SECOND),
           lease_owner = NULL, lease_expires_at = NULL, last_error = NULL
       WHERE id = ? AND generation = ? AND processing_generation = ?`,
      [currentPartition, lastDetailId, projectedCount, task.id, task.generation, task.generation],
    );
    if (result.affectedRows !== 1) await resetForNewGeneration(task);
  } finally {
    await connection.end();
  }
}

async function moveArchivedProjectionDays() {
  const cutoffDate = getInvoiceOrderRetentionCutoffDate();
  const targetConnection = await createTicketProjectionConnection();
  let hotDates: string[] = [];
  try {
    const [rows] = await targetConnection.query<Array<RowDataPacket & { partitionDate: string }>>(
      `SELECT DISTINCT partition_date AS partitionDate
       FROM recognized_invoice_orders
       WHERE partition_date >= ?
       ORDER BY partition_date
       LIMIT 30`,
      [cutoffDate],
    );
    hotDates = rows.map((row) => normalizeDate(row.partitionDate)).filter(Boolean);
  } finally {
    await targetConnection.end();
  }
  if (hotDates.length === 0) return;

  const placeholders = hotDates.map(() => "?").join(", ");
  const sourceConnection = await createMysqlConnection();
  let archiveDates: string[] = [];
  try {
    const [rows] = await sourceConnection.query<Array<RowDataPacket & { archiveDate: string }>>(
      `SELECT DISTINCT archive_date AS archiveDate
       FROM bill_detail_archive_runs
       WHERE status = 'completed' AND archive_date IN (${placeholders})`,
      hotDates,
    );
    archiveDates = rows.map((row) => normalizeDate(row.archiveDate)).filter(Boolean);
  } finally {
    await sourceConnection.end();
  }
  if (archiveDates.length === 0) return;

  const moveConnection = await createTicketProjectionConnection();
  try {
    for (const archiveDate of archiveDates) {
      const tableName = getRecognizedInvoiceProjectionArchiveTable(archiveDate);
      await ensureProjectionArchiveTable(moveConnection, tableName);
      await moveConnection.beginTransaction();
      try {
        await moveConnection.execute(
          `INSERT INTO ${quoteTableName(tableName)}
           SELECT * FROM recognized_invoice_orders WHERE partition_date = ?
           ON DUPLICATE KEY UPDATE
             order_file_id = VALUES(order_file_id),
             primary_order_no = VALUES(primary_order_no),
             financial_flow_no = VALUES(financial_flow_no),
             business_flow_no = VALUES(business_flow_no),
             merchant_order_no = VALUES(merchant_order_no),
             source_generation = VALUES(source_generation)`,
          [archiveDate],
        );
        await moveConnection.execute(
          `DELETE FROM recognized_invoice_orders WHERE partition_date = ?`,
          [archiveDate],
        );
        await moveConnection.commit();
      } catch (error) {
        await moveConnection.rollback();
        throw error;
      }
    }
  } finally {
    await moveConnection.end();
  }
}

async function cleanupExpiredProjectionData() {
  const cutoffDate = getInvoiceOrderRetentionCutoffDate();
  const boundaryTable = getRecognizedInvoiceProjectionArchiveTable(cutoffDate);
  const connection = await createTicketProjectionConnection();
  try {
    const [tableRows] = await connection.query<(RowDataPacket & { tableName: string })[]>(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
       ORDER BY table_name`,
    );
    const archiveTables = tableRows
      .map((row) => String(row.tableName || ""))
      .filter(isProjectionArchiveTable);
    const expiredTables = archiveTables.filter((tableName) => (
      isMonthlyArchiveTableFullyExpired(tableName, cutoffDate)
    ));
    const tablesToDrop = expiredTables.slice(0, RETENTION_DROP_TABLE_BATCH_SIZE);
    for (const tableName of tablesToDrop) {
      await connection.query(`DROP TABLE IF EXISTS ${quoteTableName(tableName)}`);
    }

    let deletedRowCount = 0;
    let needsContinuation = expiredTables.length > tablesToDrop.length;
    const partiallyExpiredTables = [
      "recognized_invoice_orders",
      ...(archiveTables.includes(boundaryTable) ? [boundaryTable] : []),
    ];
    for (const tableName of partiallyExpiredTables) {
      const [result] = await connection.execute<ResultSetHeader>(
        `DELETE FROM ${quoteTableName(tableName)}
         WHERE partition_date < ?
         ORDER BY partition_date, bill_detail_id
         LIMIT ?`,
        [cutoffDate, RETENTION_DELETE_BATCH_SIZE],
      );
      deletedRowCount += result.affectedRows;
      if (result.affectedRows >= RETENTION_DELETE_BATCH_SIZE) needsContinuation = true;
    }
    if (tablesToDrop.length > 0 || deletedRowCount > 0) {
      console.log(
        `[RecognizedInvoiceProjectionQueue] 已按 ${cutoffDate} 清理过期投影：`
        + `删除月表 ${tablesToDrop.length} 张，删除临界/热表记录 ${deletedRowCount} 条`,
      );
    }
    return needsContinuation;
  } finally {
    await connection.end();
  }
}

async function cleanupOrphanProjectionFiles(state: WorkerState) {
  const projectionTables = await listProjectionTables();
  if (projectionTables.length === 0) return;
  const currentTableIndex = state.orphanTableName
    ? projectionTables.indexOf(state.orphanTableName)
    : -1;
  const tableName = currentTableIndex >= 0 ? projectionTables[currentTableIndex] : projectionTables[0];
  const targetConnection = await createTicketProjectionConnection();
  let orderFileIds: number[] = [];
  try {
    const [rows] = await targetConnection.query<(RowDataPacket & { orderFileId: number })[]>(
      `SELECT DISTINCT order_file_id AS orderFileId
       FROM ${quoteTableName(tableName)}
       WHERE order_file_id > ?
       ORDER BY order_file_id
       LIMIT 1000`,
      [state.orphanTableName === tableName ? state.orphanCursorOrderFileId : 0],
    );
    orderFileIds = rows.map((row) => Number(row.orderFileId)).filter(Boolean);
  } finally {
    await targetConnection.end();
  }
  if (orderFileIds.length === 0) {
    const nextTable = projectionTables[(projectionTables.indexOf(tableName) + 1) % projectionTables.length];
    state.orphanTableName = nextTable;
    state.orphanCursorOrderFileId = 0;
    return;
  }
  state.orphanTableName = tableName;
  state.orphanCursorOrderFileId = orderFileIds[orderFileIds.length - 1];

  const sourceConnection = await createMysqlConnection();
  const existingIds = new Set<number>();
  try {
    const placeholders = orderFileIds.map(() => "?").join(", ");
    const [rows] = await sourceConnection.query<(RowDataPacket & { id: number })[]>(
      `SELECT id FROM order_files WHERE id IN (${placeholders})`,
      orderFileIds,
    );
    for (const row of rows) existingIds.add(Number(row.id));
  } finally {
    await sourceConnection.end();
  }
  const orphanIds = orderFileIds.filter((id) => !existingIds.has(id));
  if (orphanIds.length === 0) return;

  const cleanupConnection = await createTicketProjectionConnection();
  try {
    const placeholders = orphanIds.map(() => "?").join(", ");
    await cleanupConnection.execute(
      `DELETE FROM ${quoteTableName(tableName)} WHERE order_file_id IN (${placeholders})`,
      orphanIds,
    );
  } finally {
    await cleanupConnection.end();
  }
}

async function handleFailure(task: ClaimedProjectionTask, error: unknown) {
  const message = (error instanceof Error ? error.message : "已认账订单投影任务失败").slice(0, 1000);
  const nextErrorCount = task.systemErrorCount + 1;
  const connection = await createMysqlConnection();
  try {
    if (nextErrorCount >= MAX_SYSTEM_ERRORS) {
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE invoice_recognized_projection_jobs
         SET status = 'failed', system_error_count = ?, lease_owner = NULL,
             lease_expires_at = NULL, last_error = ?, finished_at = NOW()
         WHERE id = ? AND generation = ? AND processing_generation = ?`,
        [nextErrorCount, message, task.id, task.generation, task.generation],
      );
      if (result.affectedRows !== 1) await resetForNewGeneration(task);
    } else {
      const [result] = await connection.execute<ResultSetHeader>(
        `UPDATE invoice_recognized_projection_jobs
         SET status = 'retry_wait', system_error_count = ?,
             available_at = DATE_ADD(NOW(), INTERVAL ? SECOND),
             lease_owner = NULL, lease_expires_at = NULL, last_error = ?
         WHERE id = ? AND generation = ? AND processing_generation = ?`,
        [nextErrorCount, SYSTEM_RETRY_SECONDS, message, task.id, task.generation, task.generation],
      );
      if (result.affectedRows !== 1) await resetForNewGeneration(task);
    }
  } finally {
    await connection.end();
  }
}

async function pollQueue(leaseOwner: string) {
  const state = getWorkerState();
  if (state.running) {
    state.wakeRequested = true;
    return;
  }
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = undefined;
  }
  state.running = true;
  state.wakeRequested = false;
  let nextPollDelayMs = INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS;
  try {
    if (Date.now() - state.lastReconcileAt >= RECONCILE_INTERVAL_MS) {
      await runWithCrossAppDbHeavyLock("invoice-recognized-projection-reconcile", async () => {
        await reconcileWaitingProjectionJobs();
        await moveArchivedProjectionDays();
      });
      state.lastReconcileAt = Date.now();
    }
    if (Date.now() - state.lastOrphanReconcileAt >= ORPHAN_RECONCILE_INTERVAL_MS) {
      await runWithCrossAppDbHeavyLock(
        "invoice-recognized-projection-orphan-cleanup",
        () => cleanupOrphanProjectionFiles(state),
      );
      state.lastOrphanReconcileAt = Date.now();
    }
    if (Date.now() >= state.nextRetentionCleanupAt) {
      const needsContinuation = await runWithCrossAppDbHeavyLock(
        "invoice-recognized-projection-retention-cleanup",
        cleanupExpiredProjectionData,
      );
      state.nextRetentionCleanupAt = Date.now() + (
        needsContinuation ? RETENTION_CLEANUP_CONTINUE_DELAY_MS : RETENTION_CLEANUP_INTERVAL_MS
      );
    }
    // 取得认账优先锁之后再领取任务，避免任务在等待共享锁时耗尽租约。
    await runWithCrossAppDbHeavyLock("invoice-recognized-projection", async () => {
      const task = await claimNextTask(leaseOwner);
      if (!task) return;
      try {
        // 每轮仅处理一个小批次，释放锁后再领取下一批。
        await state.processTask(task);
      } catch (error) {
        console.error(`[RecognizedInvoiceProjectionQueue] order file ${task.orderFileId} failed:`, error);
        await handleFailure(task, error);
      }
    });
    nextPollDelayMs = await getNextPollDelayMs();
  } catch (error) {
    console.error("[RecognizedInvoiceProjectionQueue] 领取或协调任务失败:", error);
  } finally {
    state.running = false;
    const wakeImmediately = state.wakeRequested;
    state.wakeRequested = false;
    schedulePoll(leaseOwner, wakeImmediately ? 0 : nextPollDelayMs);
  }
}

export function startInvoiceRecognizedProjectionWorker() {
  const state = getWorkerState();
  state.processTask = processProjectionBatch;
  if (state.schedulerVersion !== WORKER_SCHEDULER_VERSION) {
    if (state.timer) clearInterval(state.timer);
    state.timer = undefined;
    state.started = false;
    state.wakeRequested = false;
    state.nextRetentionCleanupAt = 0;
    state.schedulerVersion = WORKER_SCHEDULER_VERSION;
  }
  if (state.started) return;
  state.started = true;
  const leaseOwner = `ticket-recognized-projection-${process.pid}-${randomUUID().slice(0, 8)}`;
  void pollQueue(leaseOwner);
  schedulePoll(leaseOwner, INVOICE_PROJECTION_FALLBACK_POLL_INTERVAL_MS);
}
