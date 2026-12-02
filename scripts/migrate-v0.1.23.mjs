import { existsSync, readFileSync } from "node:fs";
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
if (!['--check', '--migrate'].includes(action)) {
  throw new Error("用法：node scripts/migrate-v0.1.23.mjs [--check|--migrate]");
}

const migrationPath = "db/migrations/migrate-v0.1.23-invoice-only-order-source.sql";
const requiredTables = [
  "invoice_order_candidates",
  "invoice_order_allocations",
  "invoice_order_claims",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
  "invoice_only_rules",
  "invoice_only_order_files",
  "invoice_only_order_details",
];
const taskTables = [
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_refund_lookup_tasks",
];
const mainTables = [
  "invoice_order_candidates",
  "invoice_order_allocations",
  "invoice_order_claims",
];
const oldMainIndexes = new Map([
  ["invoice_order_candidates.ioc_request_input_detail_uq", "0:request_id,request_input_id,bill_detail_id"],
  ["invoice_order_candidates.ioc_detail_request_idx", "1:bill_detail_id,request_id"],
  ["invoice_order_allocations.ioa_request_detail_uq", "0:request_id,bill_detail_id"],
  ["invoice_order_allocations.ioa_detail_status_idx", "1:bill_detail_id,status,id"],
  ["invoice_order_claims.PRIMARY", "0:bill_detail_id"],
  ["invoice_order_claims.iocla_request_status_idx", "1:request_id,status,bill_detail_id"],
]);
const currentMainIndexes = new Map([
  ["invoice_order_candidates.ioc_request_input_detail_uq", "0:request_id,request_input_id,source_type,bill_detail_id"],
  ["invoice_order_candidates.ioc_detail_request_idx", "1:source_type,bill_detail_id,request_id"],
  ["invoice_order_allocations.ioa_request_detail_uq", "0:request_id,source_type,bill_detail_id"],
  ["invoice_order_allocations.ioa_detail_status_idx", "1:source_type,bill_detail_id,status,id"],
  ["invoice_order_claims.PRIMARY", "0:source_type,bill_detail_id"],
  ["invoice_order_claims.iocla_request_status_idx", "1:request_id,status,source_type,bill_detail_id"],
]);
const currentNonClaimIndexes = new Map(
  [...currentMainIndexes].filter(([key]) => !key.startsWith("invoice_order_claims.")),
);
const oldClaimRequestIndexSignature = "1:request_id,status,bill_detail_id";
const currentClaimPrimarySignature = "0:source_type,bill_detail_id";
const currentClaimRequestIndexSignature = "1:request_id,status,source_type,bill_detail_id";
const claimTemporaryIndexName = "iocla_request_status_v0123_tmp";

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
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[已隐藏连接信息]");
  }
  return message.replace(/mysql:\/\/[^@\s]+@/g, "mysql://***@");
}

function parseSqlStatements(source) {
  let delimiter = ";";
  let buffer = [];
  const statements = [];
  for (const line of source.split(/\r?\n/)) {
    const delimiterMatch = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (delimiterMatch) {
      if (buffer.join("\n").trim()) throw new Error("DELIMITER 前存在未结束 SQL");
      delimiter = delimiterMatch[1];
      continue;
    }
    buffer.push(line);
    const joined = buffer.join("\n").trimEnd();
    if (joined.endsWith(delimiter)) {
      const statement = joined.slice(0, -delimiter.length).trim();
      if (statement) statements.push(statement);
      buffer = [];
    }
  }
  if (buffer.join("\n").trim()) throw new Error("迁移文件末尾存在未结束 SQL");
  return statements;
}

function countMatchingIndexes(actual, expected) {
  return [...expected].filter(([key, signature]) => actual.get(key) === signature).length;
}

async function inspectDatabase(connection) {
  const tablePlaceholders = requiredTables.map(() => "?").join(", ");
  const [tableRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name IN (${tablePlaceholders})`,
    requiredTables,
  );
  const existingTables = new Set(tableRows.map((row) => String(row.tableName)));

  let runningTaskCount = 0;
  for (const tableName of taskTables) {
    if (!existingTables.has(tableName)) continue;
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS count FROM ${tableName} WHERE status = 'running'`,
    );
    runningTaskCount += Number(rows[0]?.count ?? 0);
  }
  const runningInvoiceOnlyUploads = existingTables.has("invoice_only_order_files")
    ? Number((await connection.query(
      "SELECT COUNT(*) AS count FROM invoice_only_order_files WHERE upload_status = 'processing'",
    ))[0][0]?.count ?? 0)
    : 0;

  const [invoiceOnlyColumnRows] = await connection.query(
    `SELECT COUNT(*) AS count
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND (
         (table_name = 'invoice_only_rules' AND column_name IN (
           'id', 'rule_name', 'date_field', 'time_field', 'income_field',
           'order_no_field', 'invoice_other_order_no_1_field',
           'invoice_other_order_no_2_field', 'description_field', 'creator_id',
           'is_active', 'created_at', 'updated_at'
         ))
         OR (table_name = 'invoice_only_order_files' AND column_name IN (
           'id', 'file_name', 'rule_id', 'bill_date', 'raw_columns',
           'invoice_order_no_field_snapshot', 'upload_status', 'entry_count',
           'processed_count', 'order_total_amount', 'failed_reason', 'uploader_id',
           'created_at'
         ))
         OR (table_name = 'invoice_only_order_details' AND column_name IN (
           'id', 'order_file_id', 'order_datetime', 'bill_no',
           'invoice_other_order_no_1', 'invoice_other_order_no_2',
           'description', 'total_amount', 'created_at'
         ))
       )`,
  );

  const mainPlaceholders = mainTables.map(() => "?").join(", ");
  const [sourceColumnRows] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND table_name IN (${mainPlaceholders})
       AND column_name = 'source_type'`,
    mainTables,
  );
  const mainSourceColumnCount = sourceColumnRows.length;
  const [mainIndexRows] = await connection.query(
    `SELECT table_name AS tableName, index_name AS indexName,
            non_unique AS nonUnique,
            GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND table_name IN (${mainPlaceholders})
       AND index_name IN (
         'ioc_request_input_detail_uq', 'ioc_detail_request_idx',
         'ioa_request_detail_uq', 'ioa_detail_status_idx',
         'PRIMARY', 'iocla_request_status_idx'
       )
     GROUP BY table_name, index_name, non_unique`,
    mainTables,
  );
  const mainIndexes = new Map(
    mainIndexRows.map((row) => [
      `${row.tableName}.${row.indexName}`,
      `${Number(row.nonUnique)}:${String(row.columns)}`,
    ]),
  );

  const [claimTableRows] = await connection.query(
    `SELECT claim_table.table_name AS tableName,
            COUNT(source_column.column_name) AS sourceColumnCount
     FROM information_schema.tables claim_table
     LEFT JOIN information_schema.columns source_column
       ON source_column.table_schema = claim_table.table_schema
      AND source_column.table_name = claim_table.table_name
      AND source_column.column_name = 'source_type'
     WHERE claim_table.table_schema = DATABASE()
       AND (
         claim_table.table_name = 'invoice_order_claims'
         OR claim_table.table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$'
       )
     GROUP BY claim_table.table_name
     ORDER BY claim_table.table_name`,
  );
  const [claimIndexRows] = await connection.query(
    `SELECT table_name AS tableName, index_name AS indexName,
            non_unique AS nonUnique,
            GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
     FROM information_schema.statistics
     WHERE table_schema = DATABASE()
       AND (
         table_name = 'invoice_order_claims'
         OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$'
       )
       AND index_name IN ('PRIMARY', 'iocla_request_status_idx', '${claimTemporaryIndexName}')
     GROUP BY table_name, index_name, non_unique`,
  );
  const claimIndexes = new Map(
    claimIndexRows.map((row) => [
      `${row.tableName}.${row.indexName}`,
      `${Number(row.nonUnique)}:${String(row.columns)}`,
    ]),
  );
  const oldClaimTables = [];
  const currentClaimTables = [];
  const recoverableClaimTables = [];
  const invalidClaimTables = [];
  for (const row of claimTableRows) {
    const tableName = String(row.tableName);
    const sourceColumnCount = Number(row.sourceColumnCount);
    const primary = claimIndexes.get(`${tableName}.PRIMARY`);
    const requestIndex = claimIndexes.get(`${tableName}.iocla_request_status_idx`);
    const temporaryIndex = claimIndexes.get(`${tableName}.${claimTemporaryIndexName}`);
    if (
      sourceColumnCount === 0
      && primary === "0:bill_detail_id"
      && requestIndex === oldClaimRequestIndexSignature
      && temporaryIndex === undefined
    ) {
      oldClaimTables.push(tableName);
    } else if (
      sourceColumnCount === 1
      && primary === currentClaimPrimarySignature
      && requestIndex === currentClaimRequestIndexSignature
      && temporaryIndex === undefined
    ) {
      currentClaimTables.push(tableName);
    } else if (
      sourceColumnCount === 1
      && primary === currentClaimPrimarySignature
      && (
        (requestIndex === oldClaimRequestIndexSignature
          && (temporaryIndex === undefined || temporaryIndex === currentClaimRequestIndexSignature))
        || (requestIndex === undefined && temporaryIndex === currentClaimRequestIndexSignature)
        || (requestIndex === currentClaimRequestIndexSignature
          && temporaryIndex === currentClaimRequestIndexSignature)
      )
    ) {
      recoverableClaimTables.push(tableName);
    } else {
      invalidClaimTables.push(tableName);
    }
  }

  let invalidSourceDataCount = 0;
  if (mainSourceColumnCount === mainTables.length) {
    const [[candidateRow]] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM invoice_order_candidates
       WHERE source_type NOT IN ('recognition_order', 'invoice_only')
          OR source_type <> IF(
            source_table = 'invoice_only_order_details',
            'invoice_only',
            'recognition_order'
          )`,
    );
    const [[allocationRow]] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM invoice_order_allocations
       WHERE source_type NOT IN ('recognition_order', 'invoice_only')
          OR source_type <> IF(
            source_table = 'invoice_only_order_details',
            'invoice_only',
            'recognition_order'
          )`,
    );
    const [[claimRow]] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM invoice_order_claims
       WHERE source_type NOT IN ('recognition_order', 'invoice_only')`,
    );
    invalidSourceDataCount = Number(candidateRow.count)
      + Number(allocationRow.count)
      + Number(claimRow.count);
  }

  return {
    baseTableCount: requiredTables.filter((table) => existingTables.has(table)).length,
    invoiceOnlyColumnCount: Number(invoiceOnlyColumnRows[0]?.count ?? 0),
    runningTaskCount,
    runningInvoiceOnlyUploads,
    mainSourceColumnCount,
    oldMainIndexCount: countMatchingIndexes(mainIndexes, oldMainIndexes),
    currentMainIndexCount: countMatchingIndexes(mainIndexes, currentMainIndexes),
    currentNonClaimIndexCount: countMatchingIndexes(mainIndexes, currentNonClaimIndexes),
    claimTableCount: claimTableRows.length,
    oldClaimTables,
    currentClaimTables,
    recoverableClaimTables,
    invalidClaimTables,
    invalidSourceDataCount,
  };
}

function classifyState(state) {
  const needsMigration = state.mainSourceColumnCount === 0
    && state.oldMainIndexCount === oldMainIndexes.size
    && state.claimTableCount > 0
    && state.oldClaimTables.length === state.claimTableCount
    && state.invalidClaimTables.length === 0;
  const current = state.mainSourceColumnCount === mainTables.length
    && state.currentMainIndexCount === currentMainIndexes.size
    && state.claimTableCount > 0
    && state.currentClaimTables.length === state.claimTableCount
    && state.invalidClaimTables.length === 0
    && state.invalidSourceDataCount === 0;
  const recoverable = state.mainSourceColumnCount === mainTables.length
    && state.currentNonClaimIndexCount === currentNonClaimIndexes.size
    && state.claimTableCount > 0
    && state.currentClaimTables.length + state.recoverableClaimTables.length === state.claimTableCount
    && state.recoverableClaimTables.length > 0
    && state.invalidClaimTables.length === 0
    && state.invalidSourceDataCount === 0;
  if (needsMigration) return "needs-migration";
  if (current) return "current";
  if (recoverable) return "recoverable";
  return "invalid";
}

function quoteClaimTableName(tableName) {
  if (
    tableName !== "invoice_order_claims"
    && !/^invoice_order_claims_archive_[0-9]{6}$/.test(tableName)
  ) {
    throw new Error(`拒绝修复非预期占用表：${tableName}`);
  }
  return `\`${tableName}\``;
}

async function getIndexSignature(connection, tableName, indexName) {
  const [rows] = await connection.query(
    `SELECT non_unique AS nonUnique,
            GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?
     GROUP BY non_unique`,
    [tableName, indexName],
  );
  if (rows.length === 0) return undefined;
  if (rows.length !== 1) throw new Error(`索引 ${tableName}.${indexName} 结构不唯一`);
  return `${Number(rows[0].nonUnique)}:${String(rows[0].columns)}`;
}

async function repairRecoverableClaimIndexes(connection, tableNames) {
  for (const tableName of tableNames) {
    const quotedTable = quoteClaimTableName(tableName);
    const primary = await getIndexSignature(connection, tableName, "PRIMARY");
    let requestIndex = await getIndexSignature(connection, tableName, "iocla_request_status_idx");
    let temporaryIndex = await getIndexSignature(connection, tableName, claimTemporaryIndexName);
    if (primary !== currentClaimPrimarySignature) {
      throw new Error(`占用表 ${tableName} 主键不是可恢复的 v0.1.23 结构`);
    }
    if (temporaryIndex !== undefined && temporaryIndex !== currentClaimRequestIndexSignature) {
      throw new Error(`占用表 ${tableName} 临时索引结构异常，拒绝自动修复`);
    }
    if (requestIndex === currentClaimRequestIndexSignature) {
      if (temporaryIndex !== undefined) {
        await connection.query(
          `ALTER TABLE ${quotedTable} DROP INDEX \`${claimTemporaryIndexName}\``,
        );
      }
      continue;
    }
    if (requestIndex !== undefined && requestIndex !== oldClaimRequestIndexSignature) {
      throw new Error(`占用表 ${tableName} 请求索引不是可恢复结构，拒绝自动修复`);
    }
    if (temporaryIndex === undefined) {
      await connection.query(
        `ALTER TABLE ${quotedTable} ADD KEY \`${claimTemporaryIndexName}\` `
          + "(`request_id`, `status`, `source_type`, `bill_detail_id`)",
      );
      temporaryIndex = currentClaimRequestIndexSignature;
    }
    if (requestIndex === oldClaimRequestIndexSignature) {
      await connection.query(
        `ALTER TABLE ${quotedTable} DROP INDEX \`iocla_request_status_idx\``,
      );
      requestIndex = undefined;
    }
    if (requestIndex === undefined && temporaryIndex === currentClaimRequestIndexSignature) {
      await connection.query(
        `ALTER TABLE ${quotedTable} RENAME INDEX \`${claimTemporaryIndexName}\` `
          + "TO `iocla_request_status_idx`",
      );
    }
  }
  await connection.query("DROP PROCEDURE IF EXISTS `migrate_v0123_invoice_only_order_source`");
}

function assertBaseReady(state) {
  if (state.baseTableCount !== requiredTables.length) {
    throw new Error(
      `基础表不完整：应为 ${requiredTables.length} 张，实际为 ${state.baseTableCount} 张；`
        + "必须先完成认账平台 v10.72 三表迁移",
    );
  }
  if (state.invoiceOnlyColumnCount !== 35) {
    throw new Error(`认账平台 v10.72 不认账表字段不完整：应为 35 列，实际为 ${state.invoiceOnlyColumnCount} 列`);
  }
  if (state.runningTaskCount !== 0) {
    throw new Error(`当前有 ${state.runningTaskCount} 个运行中的查找任务，请等待完成后重试`);
  }
  if (state.runningInvoiceOnlyUploads !== 0) {
    throw new Error(`当前有 ${state.runningInvoiceOnlyUploads} 个不认账明细文件正在解析，请等待完成后重试`);
  }
}

function printState(state) {
  console.log(
    `v0.1.23 迁移检查：基础表=${state.baseTableCount}/${requiredTables.length}，`
      + `不认账字段=${state.invoiceOnlyColumnCount}/35，主表来源字段=${state.mainSourceColumnCount}/3，`
      + `旧索引=${state.oldMainIndexCount}/6，新索引=${state.currentMainIndexCount}/6，`
      + `占用表旧结构=${state.oldClaimTables.length}/${state.claimTableCount}，`
      + `新结构=${state.currentClaimTables.length}/${state.claimTableCount}，`
      + `可恢复结构=${state.recoverableClaimTables.length}/${state.claimTableCount}，`
      + `异常来源数据=${state.invalidSourceDataCount}，运行任务=${state.runningTaskCount}，`
      + `上传解析中=${state.runningInvoiceOnlyUploads}`,
  );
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
  printState(before);
  const beforeKind = classifyState(before);
  if (beforeKind === "invalid") {
    throw new Error(`数据库处于新旧混合或非预期状态：${JSON.stringify(before)}`);
  }

  if (action === "--check") {
    if (beforeKind === "current") {
      console.log("✅ v0.1.23 不认账订单来源迁移已完成，无需再次迁移，可以部署。");
    } else if (beforeKind === "recoverable") {
      console.log("✅ 已识别 v0.1.23 外键索引中断的可恢复状态，可以执行 --migrate 继续修复；当前不能部署。");
    } else {
      if (!existsSync(migrationPath)) throw new Error(`缺少迁移文件：${migrationPath}`);
      console.log("✅ v0.1.22 前置结构和任务状态通过，可以执行 v0.1.23 不认账订单来源迁移。");
    }
  } else if (beforeKind === "current") {
    console.log("✅ v0.1.23 不认账订单来源迁移已完成，无需再次迁移，可以部署。");
  } else if (beforeKind === "recoverable") {
    await repairRecoverableClaimIndexes(connection, before.recoverableClaimTables);
    const after = await inspectDatabase(connection);
    assertBaseReady(after);
    printState(after);
    if (classifyState(after) !== "current") {
      throw new Error(`索引中断修复后回读失败：${JSON.stringify(after)}`);
    }
    console.log("✅ v0.1.23 外键索引中断状态修复并回读通过。");
  } else {
    if (!existsSync(migrationPath)) throw new Error(`缺少迁移文件：${migrationPath}`);
    const statements = parseSqlStatements(readFileSync(migrationPath, "utf8"));
    const migrationSql = statements.join("\n");
    if (
      !/CREATE\s+PROCEDURE\s+`?migrate_v0123_invoice_only_order_source`?/i.test(migrationSql)
      || !/ADD\s+COLUMN\s+`source_type`/i.test(migrationSql)
      || !/ADD\s+PRIMARY\s+KEY\s*\(`source_type`,\s*`bill_detail_id`\)/i.test(migrationSql)
      || !migrationSql.includes(claimTemporaryIndexName)
      || /(?:DROP|TRUNCATE)\s+TABLE\s+`?invoice_only_order_details`?/i.test(migrationSql)
    ) {
      throw new Error("迁移文件内容与 v0.1.23 来源字段和联合索引预期不一致");
    }
    for (const statement of statements) await connection.query(statement);
    const after = await inspectDatabase(connection);
    assertBaseReady(after);
    printState(after);
    if (classifyState(after) !== "current") {
      throw new Error(`迁移后回读失败：${JSON.stringify(after)}`);
    }
    console.log(`✅ v0.1.23 不认账订单来源迁移完成并回读通过，共执行 ${statements.length} 条 SQL。`);
  }
} catch (error) {
  console.error(`❌ ${redactError(error, [databaseUrl])}`);
  process.exitCode = 1;
} finally {
  await connection.end();
}
