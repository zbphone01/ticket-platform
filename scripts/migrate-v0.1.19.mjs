import { readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

function isLocalSandbox(parsed) {
  return process.argv.includes("--local-sandbox")
    && parsed.protocol === "mysql:"
    && ["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
    && parsed.username === "finance_sandbox"
    && parsed.pathname === "/finance_recon_sandbox"
    && !parsed.search;
}

const action = process.argv[2] ?? "--check";
if (!["--check", "--migrate"].includes(action)) {
  throw new Error("用法：node scripts/migrate-v0.1.19.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.19-payment-voucher.sql";
const requiredBaseTables = [
  "invoice_requests",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_requests",
  "invoice_refund_lookup_tasks",
  "invoice_refund_status_events",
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
  if (!isLocalSandbox(parsed) && (username !== "finance_user" || databaseName !== "finance_recon")) {
    throw new Error(`只允许迁移 finance_user / finance_recon，当前为 ${username || "-"} / ${databaseName || "-"}`);
  }
  return parsed;
}

function redactError(error, secrets) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) if (secret) message = message.split(secret).join("[已隐藏连接信息]");
  return message.replace(/mysql:\/\/[^@\s]+@/g, "mysql://***@");
}

function parseSqlStatements(sql) {
  return sql
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

async function inspectDatabase(connection) {
  const tableNames = [...requiredBaseTables, "invoice_payment_vouchers"];
  const placeholders = tableNames.map(() => "?").join(", ");
  const [baseRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    tableNames,
  );
  const existingTables = new Set(baseRows.map((row) => String(row.tableName)));
  const [tableRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name = 'invoice_payment_vouchers'`,
  );
  const [columnRows] = await connection.query(
    `SELECT column_name AS columnName, data_type AS dataType, is_nullable AS isNullable
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'invoice_payment_vouchers'`,
  );
  const [indexRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_payment_vouchers'
       AND index_name = 'ipv_request_uq'
       AND non_unique = 0`,
  );
  const [foreignKeyRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.key_column_usage
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_payment_vouchers'
       AND constraint_name = 'ipv_request_fk'
       AND referenced_table_name = 'invoice_requests'`,
  );
  let runningTaskCount = 0;
  for (const tableName of [
    "invoice_match_tasks",
    "invoice_order_lookup_tasks",
    "invoice_refund_lookup_tasks",
  ]) {
    if (!existingTables.has(tableName)) continue;
    const [taskRows] = await connection.query(
      `SELECT COUNT(*) AS count FROM ${tableName} WHERE status = 'running'`,
    );
    runningTaskCount += Number(taskRows[0]?.count ?? 0);
  }
  return {
    baseTableCount: requiredBaseTables.filter((table) => existingTables.has(table)).length,
    tableExists: Number(tableRows[0]?.count ?? 0) === 1,
    columns: columnRows,
    uniqueIndexCount: Number(indexRows[0]?.count ?? 0),
    foreignKeyCount: Number(foreignKeyRows[0]?.count ?? 0),
    runningTaskCount,
  };
}

function assertBaseReady(inspection) {
  if (inspection.baseTableCount !== requiredBaseTables.length) {
    throw new Error(
      `v0.1.18 基础表不完整：应为 ${requiredBaseTables.length} 张，实际为 ${inspection.baseTableCount} 张`,
    );
  }
  if (inspection.runningTaskCount !== 0) {
    throw new Error(`当前有 ${inspection.runningTaskCount} 个运行中的查找任务，请等待完成后重试`);
  }
}

function assertMigrationComplete(inspection) {
  if (!inspection.tableExists) throw new Error("缺少 invoice_payment_vouchers 表");
  const requiredColumns = new Set([
    "id", "request_id", "content_sha256", "storage_key", "mime_type", "size_bytes",
    "pixel_width", "pixel_height", "uploader_id", "created_at", "updated_at",
  ]);
  const actualColumns = new Set(inspection.columns.map((row) => String(row.columnName)));
  for (const column of requiredColumns) {
    if (!actualColumns.has(column)) throw new Error(`支付凭证表缺少字段：${column}`);
  }
  if (inspection.columns.some((row) => ["blob", "tinyblob", "mediumblob", "longblob"].includes(String(row.dataType)))) {
    throw new Error("支付凭证表不应包含 BLOB 字段");
  }
  if (inspection.uniqueIndexCount !== 1) throw new Error("支付凭证申请唯一索引不完整");
  if (inspection.foreignKeyCount !== 1) throw new Error("支付凭证申请外键不完整");
}

const databaseUrl = fileEnv.DATABASE_URL?.trim();
let target;
try {
  target = parseDatabaseUrl(databaseUrl);
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exit(1);
}

const connection = await mysql.createConnection({ uri: target.toString() });
try {
  const before = await inspectDatabase(connection);
  assertBaseReady(before);
  if (action === "--check") {
    if (before.tableExists) {
      assertMigrationComplete(before);
      console.log("✅ v0.1.19 支付凭证数据库结构已完整，无运行中查找任务。");
    } else {
      console.log("✅ v0.1.18 基础结构和队列状态通过，可以执行 v0.1.19 支付凭证迁移。");
    }
  } else if (before.tableExists) {
    assertMigrationComplete(before);
    console.log("✅ 支付凭证数据库结构已经存在，无需重复迁移。");
  } else {
    const statements = parseSqlStatements(readFileSync(migrationPath, "utf8"));
    for (const statement of statements) await connection.query(statement);
    const after = await inspectDatabase(connection);
    assertMigrationComplete(after);
    console.log(`✅ 支付凭证迁移执行并回读通过，共执行 ${statements.length} 条 SQL。`);
  }
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exitCode = 1;
} finally {
  await connection.end();
}
