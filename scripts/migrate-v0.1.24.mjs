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
  throw new Error("用法：node scripts/migrate-v0.1.24.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.24-ticket-information-settings.sql";
const requiredBaseTables = [
  "invoice_requests",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
];
const taskTables = [
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
];
const legacySettingColumns = [
  "id",
  "auto_fill_project_info",
  "auto_fill_donation_date",
  "updated_by",
  "updated_at",
];
const requiredSettingColumns = [
  "id",
  "auto_fill_project_info",
  "auto_fill_donation_date",
  "ticket_code",
  "reviewer_mode",
  "custom_reviewer",
  "payee",
  "updated_by",
  "updated_at",
];
const legacyRequestColumns = [
  "auto_fill_project_info_snapshot",
  "auto_fill_donation_date_snapshot",
];
const requiredRequestColumns = [
  ...legacyRequestColumns,
  "ticket_code_snapshot",
  "reviewer_mode_snapshot",
  "custom_reviewer_snapshot",
  "payee_snapshot",
  "reviewer_id",
  "reviewer_account",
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
  return parsed;
}

function redactError(error, secrets) {
  let message = error instanceof Error ? error.message : String(error);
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
  const tableNames = [...requiredBaseTables, "ticket_platform_settings"];
  const placeholders = tableNames.map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${placeholders})`,
    tableNames,
  );
  const existingTables = new Set(tableRows.map((row) => String(row.tableName)));
  const [settingColumnRows] = await connection.query(
    `SELECT
       column_name AS columnName,
       column_type AS columnType,
       is_nullable AS isNullable,
       column_default AS columnDefault
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'ticket_platform_settings'`,
  );
  const [requestColumnRows] = await connection.query(
    `SELECT
       column_name AS columnName,
       column_type AS columnType,
       is_nullable AS isNullable,
       column_default AS columnDefault
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name = 'invoice_requests'
       AND column_name IN (
         'auto_fill_project_info_snapshot',
         'auto_fill_donation_date_snapshot',
         'ticket_code_snapshot',
         'reviewer_mode_snapshot',
         'custom_reviewer_snapshot',
         'payee_snapshot',
         'reviewer_id',
         'reviewer_account'
       )`,
  );
  const [primaryKeyRows] = await connection.query(
    `SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name = 'ticket_platform_settings'
       AND index_name = 'PRIMARY'`,
  );

  let settingRowCount = 0;
  let invalidSettingCount = 0;
  let invalidReviewerModeCount = 0;
  const settingColumnNames = new Set(settingColumnRows.map((row) => String(row.columnName)));
  if (
    existingTables.has("ticket_platform_settings")
    && settingColumnNames.has("auto_fill_project_info")
    && settingColumnNames.has("auto_fill_donation_date")
  ) {
    const [settingRows] = await connection.query(
      `SELECT
         SUM(id = 1) AS settingRowCount,
         SUM(
           auto_fill_project_info NOT IN (0, 1)
           OR auto_fill_donation_date NOT IN (0, 1)
         ) AS invalidSettingCount
       FROM ticket_platform_settings`,
    );
    settingRowCount = Number(settingRows[0]?.settingRowCount ?? 0);
    invalidSettingCount = Number(settingRows[0]?.invalidSettingCount ?? 0);
  }
  if (settingColumnNames.has("reviewer_mode")) {
    const [reviewerModeRows] = await connection.query(
      `SELECT SUM(reviewer_mode NOT IN ('review_account', 'custom')) AS invalidReviewerModeCount
       FROM ticket_platform_settings`,
    );
    invalidReviewerModeCount = Number(reviewerModeRows[0]?.invalidReviewerModeCount ?? 0);
  }

  let runningTaskCount = 0;
  for (const tableName of taskTables) {
    if (!existingTables.has(tableName)) continue;
    const [taskRows] = await connection.query(
      `SELECT COUNT(*) AS count FROM ${tableName} WHERE status = 'running'`,
    );
    runningTaskCount += Number(taskRows[0]?.count ?? 0);
  }

  return {
    baseTableCount: requiredBaseTables.filter((table) => existingTables.has(table)).length,
    settingsTableExists: existingTables.has("ticket_platform_settings"),
    settingColumns: settingColumnRows,
    requestColumns: requestColumnRows,
    settingsPrimaryKey: String(primaryKeyRows[0]?.columns ?? ""),
    settingRowCount,
    invalidSettingCount,
    invalidReviewerModeCount,
    runningTaskCount,
  };
}

function hasExactColumns(rows, expectedColumns) {
  const actualColumns = new Set(rows.map((row) => String(row.columnName)));
  return actualColumns.size === expectedColumns.length
    && expectedColumns.every((column) => actualColumns.has(column));
}

function schemaState(inspection) {
  if (!inspection.settingsTableExists && inspection.requestColumns.length === 0) return "not-migrated";
  if (
    inspection.settingsTableExists
    && hasExactColumns(inspection.settingColumns, requiredSettingColumns)
    && hasExactColumns(inspection.requestColumns, requiredRequestColumns)
  ) return "current";
  if (
    inspection.settingsTableExists
    && hasExactColumns(inspection.settingColumns, legacySettingColumns)
    && hasExactColumns(inspection.requestColumns, legacyRequestColumns)
  ) return "draft-v1";
  return "partial";
}

function assertReadyForMigration(inspection) {
  if (inspection.baseTableCount !== requiredBaseTables.length) {
    throw new Error(
      `v0.1.23 基础表不完整：应为 ${requiredBaseTables.length} 张，实际为 ${inspection.baseTableCount} 张`,
    );
  }
  if (inspection.runningTaskCount !== 0) {
    throw new Error(`当前有 ${inspection.runningTaskCount} 个运行中的查找任务，请等待完成后重试`);
  }
  if (schemaState(inspection) === "partial") {
    throw new Error("票据信息设置结构处于部分迁移状态，禁止自动继续，请先人工核对数据库结构");
  }
}

function assertBooleanColumn(row, label) {
  if (!row || row.columnType !== "tinyint(1)" || row.isNullable !== "NO" || String(row.columnDefault) !== "1") {
    throw new Error(`${label} 类型、可空约束或默认值不正确`);
  }
}

function assertColumn(row, label, expected) {
  if (
    !row
    || row.columnType !== expected.columnType
    || row.isNullable !== expected.isNullable
    || row.columnDefault !== expected.columnDefault
  ) {
    throw new Error(`${label} 类型、可空约束或默认值不正确`);
  }
}

function assertMigrationComplete(inspection) {
  if (schemaState(inspection) !== "current") throw new Error("票据信息设置迁移结构不完整");
  const settingColumns = new Map(
    inspection.settingColumns.map((row) => [String(row.columnName), row]),
  );
  for (const column of requiredSettingColumns) {
    if (!settingColumns.has(column)) throw new Error(`ticket_platform_settings 缺少字段：${column}`);
  }
  assertBooleanColumn(settingColumns.get("auto_fill_project_info"), "自动填写项目信息设置");
  assertBooleanColumn(settingColumns.get("auto_fill_donation_date"), "自动填写捐赠日期设置");
  assertColumn(settingColumns.get("ticket_code"), "票据代码设置", {
    columnType: "varchar(50)", isNullable: "NO", columnDefault: "",
  });
  assertColumn(settingColumns.get("reviewer_mode"), "复核人模式设置", {
    columnType: "enum('review_account','custom')",
    isNullable: "NO",
    columnDefault: "review_account",
  });
  assertColumn(settingColumns.get("custom_reviewer"), "自定义复核人设置", {
    columnType: "varchar(100)", isNullable: "NO", columnDefault: "",
  });
  assertColumn(settingColumns.get("payee"), "收款人设置", {
    columnType: "varchar(100)", isNullable: "NO", columnDefault: "",
  });
  if (inspection.settingsPrimaryKey !== "id") throw new Error("ticket_platform_settings 主键必须为 id");
  if (
    inspection.settingRowCount !== 1
    || inspection.invalidSettingCount !== 0
    || inspection.invalidReviewerModeCount !== 0
  ) {
    throw new Error("ticket_platform_settings 缺少 id=1 默认设置或设置值无效");
  }

  const requestColumns = new Map(
    inspection.requestColumns.map((row) => [String(row.columnName), row]),
  );
  assertBooleanColumn(
    requestColumns.get("auto_fill_project_info_snapshot"),
    "开票申请项目信息快照",
  );
  assertBooleanColumn(
    requestColumns.get("auto_fill_donation_date_snapshot"),
    "开票申请捐赠日期快照",
  );
  for (const [column, label, columnType] of [
    ["ticket_code_snapshot", "开票申请票据代码快照", "varchar(50)"],
    ["reviewer_mode_snapshot", "开票申请复核人模式快照", "enum('review_account','custom')"],
    ["custom_reviewer_snapshot", "开票申请自定义复核人快照", "varchar(100)"],
    ["payee_snapshot", "开票申请收款人快照", "varchar(100)"],
    ["reviewer_id", "开票申请实际复核人 ID", "bigint unsigned"],
    ["reviewer_account", "开票申请实际复核账号", "varchar(100)"],
  ]) {
    assertColumn(requestColumns.get(column), label, {
      columnType,
      isNullable: "YES",
      columnDefault: null,
    });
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

const connection = await mysql.createConnection({ uri: target.toString() });
try {
  const before = await inspectDatabase(connection);
  assertReadyForMigration(before);
  if (action === "--check") {
    if (schemaState(before) === "current") {
      assertMigrationComplete(before);
      console.log("✅ v0.1.24 票据信息设置数据库结构已完整，无运行中查找任务。");
    } else if (schemaState(before) === "draft-v1") {
      console.log("✅ 已识别 v0.1.24 初版票据信息设置结构，可以安全补充票据代码、复核人和收款人设置。");
    } else {
      console.log("✅ v0.1.23 基础结构和队列状态通过，可以执行 v0.1.24 票据信息设置迁移。");
    }
  } else if (schemaState(before) === "current") {
    assertMigrationComplete(before);
    console.log("✅ v0.1.24 票据信息设置数据库结构已经存在，无需重复迁移。");
  } else {
    const statementCount = await executeMigration(connection);
    const after = await inspectDatabase(connection);
    assertReadyForMigration(after);
    assertMigrationComplete(after);
    console.log(`✅ 票据信息设置迁移执行并回读通过，共执行 ${statementCount} 条 SQL。`);
  }
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exitCode = 1;
} finally {
  await connection.end();
}
