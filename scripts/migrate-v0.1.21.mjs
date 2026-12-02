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
  throw new Error("用法：node scripts/migrate-v0.1.21.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.21-public-platform-summary.sql";
const requiredBaseTables = [
  "invoice_requests",
  "invoice_flow_allocations",
  "invoice_order_candidates",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
  "match_results",
  "projects",
  "fundraising_platforms",
];
const taskTables = [
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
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
  const tableNames = [...requiredBaseTables, "invoice_platform_allocations"];
  const placeholders = tableNames.map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    tableNames,
  );
  const existingTables = new Set(tableRows.map((row) => String(row.tableName)));
  let runningTaskCount = 0;
  for (const tableName of taskTables) {
    if (!existingTables.has(tableName)) continue;
    const [taskRows] = await connection.query(
      `SELECT COUNT(*) AS count FROM ${tableName} WHERE status = 'running'`,
    );
    runningTaskCount += Number(taskRows[0]?.count ?? 0);
  }

  if (!existingTables.has("invoice_platform_allocations")) {
    return {
      baseTableCount: requiredBaseTables.filter((table) => existingTables.has(table)).length,
      tableExists: false,
      columns: [],
      indexes: [],
      foreignKeyCount: 0,
      runningTaskCount,
      allocationCount: 0,
      allocationAmount: "0.00",
      invalidAllocationCount: 0,
    };
  }

  const [columnRows] = await connection.query(
    `SELECT column_name AS columnName
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'invoice_platform_allocations'`,
  );
  const [indexRows] = await connection.query(
    `SELECT
       index_name AS indexName,
       non_unique AS nonUnique,
       GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columnNames
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = 'invoice_platform_allocations'
     GROUP BY index_name, non_unique`,
  );
  const [foreignKeyRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.key_column_usage
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_platform_allocations'
       AND constraint_name = 'ipa_request_fk'
       AND column_name = 'request_id'
       AND referenced_table_name = 'invoice_requests'
       AND referenced_column_name = 'id'`,
  );
  const [allocationRows] = await connection.query(
    `SELECT
       COUNT(*) AS allocationCount,
       COALESCE(SUM(allocation.invoiced_amount), 0.00) AS allocationAmount,
       SUM(
         allocation.invoiced_amount <= 0
         OR request.id IS NULL
         OR request.status <> 'invoice_success'
       ) AS invalidAllocationCount
     FROM invoice_platform_allocations allocation
     LEFT JOIN invoice_requests request ON request.id = allocation.request_id`,
  );
  return {
    baseTableCount: requiredBaseTables.filter((table) => existingTables.has(table)).length,
    tableExists: true,
    columns: columnRows,
    indexes: indexRows,
    foreignKeyCount: Number(foreignKeyRows[0]?.count ?? 0),
    runningTaskCount,
    allocationCount: Number(allocationRows[0]?.allocationCount ?? 0),
    allocationAmount: String(allocationRows[0]?.allocationAmount ?? "0.00"),
    invalidAllocationCount: Number(allocationRows[0]?.invalidAllocationCount ?? 0),
  };
}

function assertBaseReady(inspection) {
  if (inspection.baseTableCount !== requiredBaseTables.length) {
    throw new Error(
      `v0.1.20 基础表不完整：应为 ${requiredBaseTables.length} 张，实际为 ${inspection.baseTableCount} 张`,
    );
  }
  if (inspection.runningTaskCount !== 0) {
    throw new Error(`当前有 ${inspection.runningTaskCount} 个运行中的查找任务，请等待完成后重试`);
  }
}

function assertMigrationComplete(inspection) {
  if (!inspection.tableExists) throw new Error("缺少 invoice_platform_allocations 表");
  const requiredColumns = new Set([
    "id",
    "request_id",
    "platform_id",
    "platform_name_snapshot",
    "invoiced_amount",
    "created_at",
    "updated_at",
  ]);
  const actualColumns = new Set(inspection.columns.map((row) => String(row.columnName)));
  for (const column of requiredColumns) {
    if (!actualColumns.has(column)) throw new Error(`公益平台开票分配表缺少字段：${column}`);
  }
  const uniqueIndex = inspection.indexes.find((row) => String(row.indexName) === "ipa_request_platform_uq");
  if (!uniqueIndex || Number(uniqueIndex.nonUnique) !== 0 || uniqueIndex.columnNames !== "request_id,platform_id") {
    throw new Error("公益平台开票分配申请平台唯一索引不完整");
  }
  const platformIndex = inspection.indexes.find((row) => String(row.indexName) === "ipa_platform_request_idx");
  if (!platformIndex || platformIndex.columnNames !== "platform_id,request_id") {
    throw new Error("公益平台开票分配平台查询索引不完整");
  }
  if (inspection.foreignKeyCount !== 1) throw new Error("公益平台开票分配申请外键不完整");
  if (inspection.invalidAllocationCount !== 0) {
    throw new Error(`存在 ${inspection.invalidAllocationCount} 条无效公益平台开票分配`);
  }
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
      console.log(
        `✅ v0.1.21 公益平台开票分配结构已完整：${before.allocationCount} 条，金额 ¥${before.allocationAmount}，无运行中查找任务。`,
      );
    } else {
      console.log("✅ v0.1.20 基础结构和队列状态通过，可以执行 v0.1.21 公益平台汇总迁移。");
    }
  } else {
    const statements = parseSqlStatements(readFileSync(migrationPath, "utf8"));
    for (const statement of statements) await connection.query(statement);
    const after = await inspectDatabase(connection);
    assertBaseReady(after);
    assertMigrationComplete(after);
    console.log(
      `✅ 公益平台汇总迁移执行并回读通过，共执行 ${statements.length} 条 SQL；`
        + `当前分配 ${after.allocationCount} 条，金额 ¥${after.allocationAmount}。`,
    );
  }
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exitCode = 1;
} finally {
  await connection.end();
}
