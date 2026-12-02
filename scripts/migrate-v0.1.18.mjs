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
  throw new Error("用法：node scripts/migrate-v0.1.18.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.18-refund-red-flush.sql";
const requiredBaseTables = [
  "invoice_requests",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
];
const refundTables = [
  "invoice_refund_requests",
  "invoice_refund_lookup_tasks",
  "invoice_refund_status_events",
];
const refundIndexes = [
  "irr_idempotency_uq",
  "irr_invoice_request_uq",
  "irr_status_submitted_idx",
  "irr_applicant_submitted_idx",
  "irlt_request_uq",
  "irlt_status_available_idx",
  "irlt_lease_idx",
  "irse_request_created_idx",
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
    throw new Error(
      `只允许迁移 finance_user / finance_recon，当前为 ${username || "-"} / ${databaseName || "-"}`,
    );
  }
  return { rawValue, parsed, username, databaseName };
}

function redactError(error, secrets) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[已隐藏连接信息]");
  }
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
  const placeholders = [...requiredBaseTables, ...refundTables].map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    [...requiredBaseTables, ...refundTables],
  );
  const existingTables = new Set(tableRows.map((row) => String(row.tableName)));
  const baseTableCount = requiredBaseTables.filter((table) => existingTables.has(table)).length;
  const refundTableCount = refundTables.filter((table) => existingTables.has(table)).length;

  const [invoiceNoRows] = await connection.query(
    `SELECT column_type AS columnType, is_nullable AS isNullable
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_requests'
       AND column_name = 'invoice_no'`,
  );
  const [invoiceNoIndexRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_requests'
       AND column_name = 'invoice_no'`,
  );
  const indexPlaceholders = refundIndexes.map(() => "?").join(", ");
  const [refundIndexRows] = await connection.query(
    `SELECT COUNT(DISTINCT CONCAT(table_name, ':', index_name)) AS count
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name IN ('invoice_refund_requests','invoice_refund_lookup_tasks','invoice_refund_status_events')
       AND index_name IN (${indexPlaceholders})`,
    refundIndexes,
  );
  const [foreignKeyRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.key_column_usage
     WHERE table_schema = DATABASE()
       AND table_name IN ('invoice_refund_requests','invoice_refund_lookup_tasks','invoice_refund_status_events')
       AND referenced_table_name IS NOT NULL`,
  );

  const taskTables = ["invoice_match_tasks", "invoice_order_lookup_tasks"];
  if (existingTables.has("invoice_refund_lookup_tasks")) taskTables.push("invoice_refund_lookup_tasks");
  let runningTaskCount = 0;
  for (const tableName of taskTables) {
    if (!existingTables.has(tableName)) continue;
    const [taskRows] = await connection.query(`SELECT COUNT(*) AS count FROM ${tableName} WHERE status = 'running'`);
    runningTaskCount += Number(taskRows[0]?.count ?? 0);
  }

  return {
    baseTableCount,
    refundTableCount,
    invoiceNo: invoiceNoRows[0] ?? null,
    invoiceNoIndexCount: Number(invoiceNoIndexRows[0]?.count ?? 0),
    refundIndexCount: Number(refundIndexRows[0]?.count ?? 0),
    refundForeignKeyCount: Number(foreignKeyRows[0]?.count ?? 0),
    runningTaskCount,
  };
}

function schemaState(inspection) {
  const invoiceNoCount = inspection.invoiceNo ? 1 : 0;
  if (invoiceNoCount === 0 && inspection.refundTableCount === 0) return "not_migrated";
  if (invoiceNoCount === 1 && inspection.refundTableCount === refundTables.length) return "migrated";
  return "partial";
}

function assertReadyForMigration(inspection) {
  if (inspection.baseTableCount !== requiredBaseTables.length) {
    throw new Error(
      `v0.1.17 基础表不完整：应为 ${requiredBaseTables.length} 张，实际为 ${inspection.baseTableCount} 张`,
    );
  }
  if (inspection.runningTaskCount !== 0) {
    throw new Error(`当前有 ${inspection.runningTaskCount} 个运行中的查找任务，请等待完成后重试`);
  }
  if (schemaState(inspection) === "partial") {
    throw new Error("退款红冲结构处于部分迁移状态，禁止自动继续，请先人工核对数据库结构");
  }
}

function assertMigrationComplete(inspection) {
  if (schemaState(inspection) !== "migrated") throw new Error("退款红冲迁移结构不完整");
  if (inspection.invoiceNo.columnType !== "varchar(20)" || inspection.invoiceNo.isNullable !== "YES") {
    throw new Error("invoice_requests.invoice_no 类型或可空约束不正确");
  }
  if (inspection.invoiceNoIndexCount !== 0) {
    throw new Error(`invoice_requests.invoice_no 不应建立索引，实际索引条目为 ${inspection.invoiceNoIndexCount}`);
  }
  if (inspection.refundIndexCount !== refundIndexes.length) {
    throw new Error(`退款红冲索引不完整：应为 ${refundIndexes.length} 个，实际为 ${inspection.refundIndexCount} 个`);
  }
  if (inspection.refundForeignKeyCount !== 3) {
    throw new Error(`退款红冲外键不完整：应为 3 个，实际为 ${inspection.refundForeignKeyCount} 个`);
  }
}

async function executeMigration(connection) {
  const statements = parseSqlStatements(readFileSync(migrationPath, "utf8"));
  if (statements.length === 0) throw new Error(`迁移文件为空：${migrationPath}`);
  for (const statement of statements) await connection.query(statement);
  return statements.length;
}

const databaseUrl = fileEnv.DATABASE_URL?.trim();
let target;
try {
  target = parseDatabaseUrl(databaseUrl);
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exit(1);
}

const connection = await mysql.createConnection({ uri: target.parsed.toString() });
try {
  const before = await inspectDatabase(connection);
  assertReadyForMigration(before);
  if (action === "--check") {
    if (schemaState(before) === "migrated") {
      assertMigrationComplete(before);
      console.log("✅ v0.1.18 退款红冲数据库结构已完整，无运行中查找任务。");
    } else {
      console.log("✅ v0.1.17 基础结构和队列状态通过，可以执行 v0.1.18 迁移。");
    }
  } else if (schemaState(before) === "migrated") {
    assertMigrationComplete(before);
    console.log("✅ v0.1.18 退款红冲数据库结构已经存在，无需重复迁移。");
  } else {
    const statementCount = await executeMigration(connection);
    const after = await inspectDatabase(connection);
    assertReadyForMigration(after);
    assertMigrationComplete(after);
    console.log(`✅ v0.1.18 退款红冲迁移执行并回读通过，共执行 ${statementCount} 条 SQL。`);
  }
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exitCode = 1;
} finally {
  await connection.end();
}
