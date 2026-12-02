import { readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

const argumentsList = process.argv.slice(2);
const action = argumentsList.find((argument) => ["--check", "--migrate"].includes(argument)) ?? "--check";
if (argumentsList.some((argument) => !["--check", "--migrate"].includes(argument))
  || argumentsList.filter((argument) => ["--check", "--migrate"].includes(argument)).length > 1) {
  throw new Error("用法：node scripts/migrate-v0.1.27.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.27-refund-review-workflow.sql";
const requiredTables = [
  "invoice_refund_tasks",
  "invoice_refund_results",
  "invoice_refund_orders",
  "invoice_refund_task_operations",
];

let fileEnv = {};
try {
  fileEnv = parseEnv(readFileSync(".env"));
} catch (error) {
  console.error(`❌ 无法读取 .env：${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

function parseDatabaseUrl(rawValue) {
  if (!rawValue) throw new Error("DATABASE_URL 未配置");
  let parsed;
  try {
    parsed = new URL(rawValue.replace(/^mysql2:/, "mysql:"));
  } catch {
    throw new Error("DATABASE_URL 不是有效的数据库连接地址");
  }
  if (parsed.protocol !== "mysql:") throw new Error("DATABASE_URL 必须使用 mysql:// 协议");
  const username = decodeURIComponent(parsed.username);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  const allowedTargets = new Set([
    "finance_user/finance_recon",
    "finance_sandbox/finance_recon_sandbox",
  ]);
  if (!allowedTargets.has(`${username}/${databaseName}`)) {
    throw new Error(`只允许迁移 finance_user / finance_recon 或 finance_sandbox / finance_recon_sandbox，当前为 ${username || "-"} / ${databaseName || "-"}`);
  }
  return parsed;
}

function redactError(error, secrets) {
  let message = error instanceof Error ? (error.message || error.code || error.name) : String(error);
  for (const secret of secrets) if (secret) message = message.split(secret).join("[已隐藏连接信息]");
  return message.replace(/mysql:\/\/[^@\s]+@/g, "mysql://***@");
}

function parseSqlStatements(sql) {
  const statements = [];
  let delimiter = ";";
  let buffer = "";
  for (const line of sql.split(/\r?\n/)) {
    const delimiterMatch = line.trim().match(/^DELIMITER\s+(.+)$/i);
    if (delimiterMatch) {
      if (buffer.trim()) throw new Error("DELIMITER 切换前存在未完整 SQL");
      delimiter = delimiterMatch[1];
      continue;
    }
    buffer += `${line}\n`;
    const trimmed = buffer.trimEnd();
    if (!trimmed.endsWith(delimiter)) continue;
    const statement = trimmed.slice(0, -delimiter.length).trim();
    if (statement) statements.push(statement);
    buffer = "";
  }
  if (buffer.trim()) throw new Error("迁移文件存在未完整 SQL");
  return statements;
}

async function inspectDatabase(connection) {
  const placeholders = requiredTables.map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    requiredTables,
  );
  const [columnRows] = await connection.query(
    `SELECT table_name AS tableName, column_name AS columnName, column_type AS columnType
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND ((table_name = 'invoice_refund_tasks' AND column_name = 'status')
         OR (table_name = 'invoice_refund_results' AND column_name = 'status')
         OR (table_name = 'invoice_refund_task_operations' AND column_name = 'action'))`,
  );
  const [indexRows] = await connection.query(
    `SELECT table_name AS tableName, index_name AS indexName, non_unique AS nonUnique
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND index_name IN ('irfr_invoice_request_uq','irfr_invoice_request_idx',
         'irfo_identity_uq','irfo_identity_idx','irfo_allocation_uq','irfo_allocation_idx')
     GROUP BY table_name, index_name, non_unique`,
  );
  let activeQueueCount = 0;
  let pendingConfirmationCount = 0;
  if (tableRows.length === requiredTables.length) {
    const [queueRows] = await connection.query(
      `SELECT
         SUM(queue_status IN ('queued','running','retry_wait')) AS activeQueueCount,
         SUM(status = 'pending_confirmation') AS pendingConfirmationCount
       FROM invoice_refund_tasks`,
    );
    activeQueueCount = Number(queueRows[0]?.activeQueueCount ?? 0);
    pendingConfirmationCount = Number(queueRows[0]?.pendingConfirmationCount ?? 0);
  }
  return { tableRows, columnRows, indexRows, activeQueueCount, pendingConfirmationCount };
}

function valueByColumn(inspection, tableName, columnName) {
  return String(inspection.columnRows.find((row) => row.tableName === tableName && row.columnName === columnName)?.columnType || "");
}

function hasIndex(inspection, indexName, nonUnique) {
  return inspection.indexRows.some((row) => row.indexName === indexName && Number(row.nonUnique) === nonUnique);
}

function schemaState(inspection) {
  if (inspection.tableRows.length !== requiredTables.length) return "incomplete";
  const taskStatus = valueByColumn(inspection, "invoice_refund_tasks", "status");
  const resultStatus = valueByColumn(inspection, "invoice_refund_results", "status");
  const operationAction = valueByColumn(inspection, "invoice_refund_task_operations", "action");
  const current = taskStatus.includes("'no_refund_needed'") && taskStatus.includes("'completed'")
    && !taskStatus.includes("'pending_confirmation'") && !taskStatus.includes("'partially_red_flushed'")
    && !taskStatus.includes("'red_flushed'")
    && resultStatus.includes("'rejected'") && operationAction.includes("'matched'")
    && operationAction.includes("'rejected'")
    && hasIndex(inspection, "irfr_invoice_request_idx", 1)
    && hasIndex(inspection, "irfo_identity_idx", 1)
    && hasIndex(inspection, "irfo_allocation_idx", 1)
    && !hasIndex(inspection, "irfr_invoice_request_uq", 0)
    && !hasIndex(inspection, "irfo_identity_uq", 0)
    && !hasIndex(inspection, "irfo_allocation_uq", 0);
  if (current) return "current";
  const legacy = !taskStatus.includes("'no_refund_needed'") && !resultStatus.includes("'rejected'")
    && !operationAction.includes("'matched'")
    && hasIndex(inspection, "irfr_invoice_request_uq", 0)
    && hasIndex(inspection, "irfo_identity_uq", 0)
    && hasIndex(inspection, "irfo_allocation_uq", 0);
  return legacy ? "legacy" : "partial";
}

function assertReady(inspection) {
  const state = schemaState(inspection);
  if (state === "incomplete") throw new Error("退款四张基础表不完整，必须先完成 v0.1.26 迁移");
  if (state === "partial") throw new Error("退款审核结构处于混合或部分迁移状态，禁止自动继续");
  if (inspection.activeQueueCount !== 0) throw new Error("当前存在排队、运行或重试中的退款查找任务，请等待任务结束后重试");
  if (inspection.pendingConfirmationCount !== 0) throw new Error("当前存在待确认退款任务，请先使用旧版本完成确认后再升级");
}

const databaseUrl = String(fileEnv.DATABASE_URL || process.env.DATABASE_URL || "");
let parsed;
try {
  parsed = parseDatabaseUrl(databaseUrl);
} catch (error) {
  console.error(`❌ ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

const secrets = [databaseUrl, parsed.password, parsed.username];
let connection;
try {
  connection = await mysql.createConnection({ uri: databaseUrl.replace(/^mysql2:/, "mysql:") });
  const before = await inspectDatabase(connection);
  console.log(`退款审核迁移检查：状态=${schemaState(before)}，活动队列=${before.activeQueueCount}，待确认任务=${before.pendingConfirmationCount}`);
  assertReady(before);
  if (action === "--check") {
    console.log(schemaState(before) === "current" ? "✅ 退款审核结构已完成" : "✅ 数据库可以执行退款审核迁移");
  } else if (schemaState(before) === "current") {
    console.log("✅ 退款审核结构已存在，无需重复迁移");
  } else {
    for (const statement of parseSqlStatements(readFileSync(migrationPath, "utf8"))) await connection.query(statement);
    const after = await inspectDatabase(connection);
    assertReady(after);
    if (schemaState(after) !== "current") throw new Error("退款审核迁移后结构回读不完整");
    console.log("✅ 退款审核迁移完成：任务可直接待审、无匹配无需红冲、结果支持驳回和任务完成收敛");
  }
} catch (error) {
  console.error(`❌ ${redactError(error, secrets)}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end();
}
