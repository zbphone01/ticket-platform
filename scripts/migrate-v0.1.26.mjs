import { readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

const argumentsList = process.argv.slice(2);
const action = argumentsList.find((argument) => ["--check", "--migrate"].includes(argument))
  ?? "--check";
const discardLegacyData = argumentsList.includes("--discard-legacy-data");
const unknownArguments = argumentsList.filter(
  (argument) => !["--check", "--migrate", "--discard-legacy-data"].includes(argument),
);
if (unknownArguments.length > 0 || argumentsList.filter((argument) => ["--check", "--migrate"].includes(argument)).length > 1) {
  throw new Error(
    "用法：node scripts/migrate-v0.1.26.mjs [--check|--migrate] [--discard-legacy-data]",
  );
}

const migrationPath = "db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql";
const oldRefundTables = [
  "invoice_refund_requests",
  "invoice_refund_lookup_tasks",
  "invoice_refund_status_events",
];
const newRefundTables = [
  "invoice_refund_tasks",
  "invoice_refund_results",
  "invoice_refund_orders",
  "invoice_refund_task_operations",
];
const baseTables = ["invoice_requests", "invoice_order_allocations", "invoice_order_claims"];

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
    throw new Error(
      `只允许迁移 finance_user / finance_recon 或 finance_sandbox / finance_recon_sandbox，当前为 ${username || "-"} / ${databaseName || "-"}`,
    );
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
  const allTables = [...baseTables, ...oldRefundTables, ...newRefundTables];
  const placeholders = allTables.map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    allTables,
  );
  const tables = new Set(tableRows.map((row) => String(row.tableName)));
  const [claimColumnRows] = await connection.query(
    `SELECT table_name AS tableName, column_type AS columnType
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND column_name = 'status'
       AND (table_name = 'invoice_order_claims'
         OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$')
     ORDER BY table_name`,
  );
  let runningTaskCount = 0;
  if (tables.has("invoice_refund_lookup_tasks")) {
    const [rows] = await connection.query(
      "SELECT COUNT(*) AS count FROM invoice_refund_lookup_tasks WHERE status = 'running'",
    );
    runningTaskCount += Number(rows[0]?.count ?? 0);
  }
  if (tables.has("invoice_refund_tasks")) {
    const [rows] = await connection.query(
      "SELECT COUNT(*) AS count FROM invoice_refund_tasks WHERE queue_status = 'running'",
    );
    runningTaskCount += Number(rows[0]?.count ?? 0);
  }
  let oldRefundRowCount = 0;
  for (const tableName of oldRefundTables) {
    if (!tables.has(tableName)) continue;
    const [rows] = await connection.query(`SELECT COUNT(*) AS count FROM ${tableName}`);
    oldRefundRowCount += Number(rows[0]?.count ?? 0);
  }
  return {
    baseTableCount: baseTables.filter((table) => tables.has(table)).length,
    oldTableCount: oldRefundTables.filter((table) => tables.has(table)).length,
    newTableCount: newRefundTables.filter((table) => tables.has(table)).length,
    oldRefundRowCount,
    runningTaskCount,
    claimColumns: claimColumnRows,
  };
}

function schemaState(inspection) {
  const claimsCurrent = inspection.claimColumns.length > 0
    && inspection.claimColumns.every((row) => String(row.columnType) === "enum('reserved','invoiced','refunded')");
  if (inspection.oldTableCount === oldRefundTables.length && inspection.newTableCount === 0) return "legacy";
  if (inspection.oldTableCount === 0 && inspection.newTableCount === newRefundTables.length && claimsCurrent) return "current";
  return "partial";
}

function assertReady(inspection, options = {}) {
  if (inspection.baseTableCount !== baseTables.length) {
    throw new Error(`退款迁移基础表不完整：应为 ${baseTables.length} 张，实际为 ${inspection.baseTableCount} 张`);
  }
  if (inspection.runningTaskCount !== 0) throw new Error("当前存在运行中的退款查找任务，请等待完成后重试");
  if (inspection.oldRefundRowCount !== 0 && !options.discardLegacyData) {
    throw new Error(
      `三张旧退款表共有 ${inspection.oldRefundRowCount} 条数据；`
        + "只有明确接受丢弃旧数据时才可增加 --discard-legacy-data",
    );
  }
  if (schemaState(inspection) === "partial") throw new Error("退款表结构处于混合或部分迁移状态，禁止自动继续");
}

function assertComplete(inspection) {
  if (schemaState(inspection) !== "current") throw new Error("批量退款红冲迁移结构不完整");
  if (inspection.claimColumns.length === 0) throw new Error("未找到订单占用热表或归档表状态字段");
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
  console.log(`退款迁移检查：状态=${schemaState(before)}，旧表=${before.oldTableCount}/3，新表=${before.newTableCount}/4，占用表=${before.claimColumns.length}，旧数据=${before.oldRefundRowCount}，运行任务=${before.runningTaskCount}`);
  if (schemaState(before) === "legacy" && before.oldRefundRowCount > 0 && discardLegacyData) {
    console.log(`⚠️ 已显式确认不备份并丢弃 ${before.oldRefundRowCount} 条旧退款表数据`);
  }
  if (action === "--check") {
    if (schemaState(before) === "current") assertComplete(before);
    else assertReady(before, { discardLegacyData });
    console.log(schemaState(before) === "current" ? "✅ 批量退款红冲结构已完成" : "✅ 数据库可以执行批量退款红冲迁移");
  } else {
    if (schemaState(before) === "current") {
      assertComplete(before);
      console.log("✅ 批量退款红冲结构已存在，无需重复迁移");
    } else {
      assertReady(before, { discardLegacyData });
      const statements = parseSqlStatements(readFileSync(migrationPath, "utf8"));
      for (const statement of statements) await connection.query(statement);
      const after = await inspectDatabase(connection);
      assertComplete(after);
      console.log(`✅ 批量退款红冲迁移完成：新表=${after.newTableCount}/4，占用表=${after.claimColumns.length}`);
    }
  }
} catch (error) {
  console.error(`❌ ${redactError(error, secrets)}`);
  process.exitCode = 1;
} finally {
  if (connection) await connection.end();
}
