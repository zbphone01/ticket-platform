import { readFileSync } from "node:fs";
import process from "node:process";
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
  throw new Error("用法：node scripts/migrate-v0.1.16.mjs [--check|--migrate]");
}

let fileEnv = {};
try {
  fileEnv = parseEnv(readFileSync(".env"));
} catch (error) {
  console.error(`❌ 无法读取 .env：${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

const mainMigrationPath = "db/migrations/migrate-v0.1.16-order-fact-lookup.sql";
const cleanupMigrationPath = "db/migrations/migrate-v0.1.16-drop-recognized-invoice-projection.sql";
const databaseUrl = fileEnv.DATABASE_URL?.trim();
const legacyTicketDatabaseUrl = (
  process.env.LEGACY_TICKET_DATABASE_URL
  ?? fileEnv.TICKET_DATABASE_URL
)?.trim();

function parseDatabaseUrl(rawValue, variableName) {
  if (!rawValue) throw new Error(`${variableName} 未配置`);
  let parsed;
  try {
    parsed = new URL(rawValue);
  } catch {
    throw new Error(`${variableName} 不是有效的数据库连接地址`);
  }
  if (parsed.protocol !== "mysql:") {
    throw new Error(`${variableName} 必须使用 mysql:// 协议`);
  }
  const username = decodeURIComponent(parsed.username);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  if (!username || !databaseName) {
    throw new Error(`${variableName} 缺少数据库用户或数据库名`);
  }
  if (/sandbox/i.test(databaseName) && !(variableName === "DATABASE_URL" && isLocalSandbox(parsed))) {
    throw new Error(`${variableName} 指向沙盒数据库 ${databaseName}`);
  }
  return { rawValue, parsed, username, databaseName };
}

function sameDatabase(left, right) {
  const leftPort = left.parsed.port || "3306";
  const rightPort = right.parsed.port || "3306";
  return left.parsed.hostname.toLowerCase() === right.parsed.hostname.toLowerCase()
    && leftPort === rightPort
    && left.databaseName === right.databaseName;
}

function redactError(error, secretValues) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secretValue of secretValues) {
    if (secretValue) message = message.split(secretValue).join("[已隐藏连接信息]");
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

async function executeSqlFile(connection, path) {
  const sql = readFileSync(path, "utf8");
  const statements = parseSqlStatements(sql);
  if (statements.length === 0) throw new Error(`迁移文件为空：${path}`);
  for (const statement of statements) await connection.query(statement);
}

async function getProjectionTableCount(connection) {
  const [rows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND (
         table_name = 'recognized_invoice_orders'
         OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
       )`,
  );
  return Number(rows[0]?.count ?? 0);
}

async function inspectSharedDatabase(connection) {
  const [factRows] = await connection.query(
    `SELECT (
       SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'bill_details'
         AND column_name IN ('invoice_other_order_no_1', 'invoice_other_order_no_2')
     ) + (
       SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'order_files'
         AND column_name = 'invoice_order_no_field_snapshot'
     ) AS count`,
  );
  const [archiveRows] = await connection.query(
    `SELECT archive.table_name AS tableName
     FROM information_schema.tables archive
     LEFT JOIN information_schema.columns column_info
       ON column_info.table_schema = archive.table_schema
      AND column_info.table_name = archive.table_name
      AND column_info.column_name IN ('invoice_other_order_no_1', 'invoice_other_order_no_2')
     WHERE archive.table_schema = DATABASE()
       AND archive.table_name REGEXP '^bill_details_archive_[0-9]{6}$'
       AND RIGHT(archive.table_name, 6) >= DATE_FORMAT(
         DATE_SUB(DATE_FORMAT(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 8 HOUR), '%Y-%m-01'), INTERVAL 24 MONTH),
         '%Y%m'
       )
     GROUP BY archive.table_name
     HAVING COUNT(column_info.column_name) <> 2`,
  );
  const [claimRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_order_claims'
       AND column_name IN ('partition_date', 'order_no', 'other_order_no_1', 'other_order_no_2')`,
  );
  const [queueRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_order_lookup_tasks'`,
  );
  const [runningRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM invoice_match_tasks
     WHERE status = 'running'`,
  );
  const [orderTaskRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM invoice_match_tasks task
     INNER JOIN invoice_requests request ON request.id = task.request_id
     WHERE request.invoice_method = 'order'`,
  );
  const [projectionJobRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_recognized_projection_jobs'`,
  );

  return {
    factColumnCount: Number(factRows[0]?.count ?? 0),
    invalidArchiveTables: archiveRows.map((row) => String(row.tableName)),
    claimColumnCount: Number(claimRows[0]?.count ?? 0),
    queueTableCount: Number(queueRows[0]?.count ?? 0),
    runningTaskCount: Number(runningRows[0]?.count ?? 0),
    remainingOrderTaskCount: Number(orderTaskRows[0]?.count ?? 0),
    projectionJobTableCount: Number(projectionJobRows[0]?.count ?? 0),
    projectionTableCount: await getProjectionTableCount(connection),
  };
}

function classifySharedState(state) {
  if (state.factColumnCount !== 3) {
    throw new Error(`认账 v10.71 前置字段不完整：${state.factColumnCount}/3`);
  }
  if (state.invalidArchiveTables.length > 0) {
    throw new Error(`最近 24 个月归档表缺少其他订单号字段：${state.invalidArchiveTables.join("、")}`);
  }
  if (state.projectionJobTableCount !== 0) {
    throw new Error("认账 v10.71 迁移未删除 invoice_recognized_projection_jobs");
  }
  if (state.runningTaskCount !== 0) {
    throw new Error(`invoice_match_tasks 仍有 ${state.runningTaskCount} 个 running 任务`);
  }

  const oldStructure = state.claimColumnCount === 0 && state.queueTableCount === 0;
  const newStructure = state.claimColumnCount === 4 && state.queueTableCount === 1;
  if (oldStructure) return "old";
  if (
    newStructure
    && state.remainingOrderTaskCount === 0
    && state.projectionTableCount === 0
  ) return "new";
  throw new Error(
    `检测到部分迁移状态：窄表字段=${state.claimColumnCount}/4，`
      + `订单队列表=${state.queueTableCount}/1，旧队列订单任务=${state.remainingOrderTaskCount}，`
      + `投影表=${state.projectionTableCount}。禁止重复执行主迁移，请用备份恢复后重试。`,
  );
}

async function main() {
  const sharedConfig = parseDatabaseUrl(databaseUrl, "DATABASE_URL");
  if (!isLocalSandbox(sharedConfig.parsed) && (sharedConfig.username !== "finance_user" || sharedConfig.databaseName !== "finance_recon")) {
    throw new Error(
      `DATABASE_URL 必须指向 finance_user / finance_recon，当前为 `
        + `${sharedConfig.username} / ${sharedConfig.databaseName}`,
    );
  }
  const legacyConfig = legacyTicketDatabaseUrl
    ? parseDatabaseUrl(legacyTicketDatabaseUrl, "TICKET_DATABASE_URL/LEGACY_TICKET_DATABASE_URL")
    : null;
  const distinctLegacyDatabase = legacyConfig && !sameDatabase(sharedConfig, legacyConfig)
    ? legacyConfig
    : null;

  if (distinctLegacyDatabase && isLocalSandbox(sharedConfig.parsed)) throw new Error("本机沙盒模式不支持独立旧库");
  const sharedConnection = await mysql.createConnection(sharedConfig.rawValue);
  let sharedState;
  let sharedStateKind;
  try {
    sharedState = await inspectSharedDatabase(sharedConnection);
    sharedStateKind = classifySharedState(sharedState);
    console.log(
      `共享库检查：事实字段=${sharedState.factColumnCount}/3，`
        + `异常归档表=${sharedState.invalidArchiveTables.length}，`
        + `旧投影任务表=${sharedState.projectionJobTableCount}，`
        + `窄表字段=${sharedState.claimColumnCount}/4，订单队列表=${sharedState.queueTableCount}/1，`
        + `旧队列订单任务=${sharedState.remainingOrderTaskCount}，投影表=${sharedState.projectionTableCount}`,
    );

    if (action === "--migrate" && sharedStateKind === "old") {
      console.log(`开始执行 ${mainMigrationPath} ...`);
      await executeSqlFile(sharedConnection, mainMigrationPath);
      sharedState = await inspectSharedDatabase(sharedConnection);
      sharedStateKind = classifySharedState(sharedState);
      if (sharedStateKind !== "new") throw new Error("共享库主迁移后回读未通过");
      console.log("✅ 共享库主迁移完成并回读通过。");
    }
  } finally {
    await sharedConnection.end();
  }

  let legacyProjectionTableCount = 0;
  if (distinctLegacyDatabase) {
    const legacyConnection = await mysql.createConnection(distinctLegacyDatabase.rawValue);
    try {
      legacyProjectionTableCount = await getProjectionTableCount(legacyConnection);
      console.log(`独立旧票据库投影表=${legacyProjectionTableCount}`);
      if (action === "--migrate" && legacyProjectionTableCount > 0) {
        console.log(`开始执行 ${cleanupMigrationPath} ...`);
        await executeSqlFile(legacyConnection, cleanupMigrationPath);
        legacyProjectionTableCount = await getProjectionTableCount(legacyConnection);
        if (legacyProjectionTableCount !== 0) throw new Error("独立旧票据库投影表未清理完整");
        console.log("✅ 独立旧票据库投影表清理完成。");
      }
    } finally {
      await legacyConnection.end();
    }
  } else {
    console.log(legacyConfig
      ? "独立旧票据库检查：TICKET_DATABASE_URL 与 DATABASE_URL 指向同库，无需额外清理。"
      : "独立旧票据库检查：未配置 TICKET_DATABASE_URL，无额外清理目标。");
  }

  if (action === "--check") {
    if (sharedStateKind === "old" || legacyProjectionTableCount > 0) {
      console.log("ℹ️ v0.1.16 数据库迁移尚未完成；停止票据应用并备份后执行 --migrate。");
      return;
    }
    console.log("✅ v0.1.16 数据库迁移已完成，无需重复执行。");
    return;
  }

  if (sharedStateKind !== "new" || legacyProjectionTableCount !== 0) {
    throw new Error("v0.1.16 数据库迁移后回读未通过");
  }
  console.log("✅ v0.1.16 所有适用的数据库迁移已完成。");
}

main().catch((error) => {
  console.error(`❌ ${redactError(error, [databaseUrl, legacyTicketDatabaseUrl])}`);
  process.exitCode = 1;
});
