#!/bin/bash

set -Eeuo pipefail

APP_DIR="${APP_DIR:-/home/ubuntu/ticket-platform}"
PM2_NAME="${PM2_NAME:-ticket-platform}"
APP_PORT="${APP_PORT:-3002}"
ACCESS_HOST="${ACCESS_HOST:-82.156.247.16}"
CHECK_DATABASE_ONLY=0
if [ "${1:-}" = "--check-database" ]; then
  CHECK_DATABASE_ONLY=1
  TAR_INPUT=""
else
  TAR_INPUT="${1:-ticket-platform-v0.1.29-local.tar.gz}"
fi
NPM_INSTALL_MIN_MEMORY_MB="${NPM_INSTALL_MIN_MEMORY_MB:-512}"
NPM_INSTALL_MIN_DISK_MB="${NPM_INSTALL_MIN_DISK_MB:-1024}"
NPM_INSTALL_MIN_INODES="${NPM_INSTALL_MIN_INODES:-10000}"
NPM_INSTALL_TIMEOUT_SECONDS="${NPM_INSTALL_TIMEOUT_SECONDS:-900}"
NPM_INSTALL_MAX_OLD_SPACE_MB="${NPM_INSTALL_MAX_OLD_SPACE_MB:-384}"
NPM_FETCH_TIMEOUT_MS="${NPM_FETCH_TIMEOUT_MS:-60000}"
NPM_FETCH_RETRIES="${NPM_FETCH_RETRIES:-2}"

if [ "$CHECK_DATABASE_ONLY" -eq 1 ]; then
  TAR_FILE=""
elif [[ "$TAR_INPUT" = /* ]]; then
  TAR_FILE="$TAR_INPUT"
else
  TAR_FILE="$APP_DIR/$TAR_INPUT"
fi

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

info() { echo -e "${BLUE}[INFO]${NC} $1"; }
ok() { echo -e "${GREEN}[OK]${NC}   $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
err() { echo -e "${RED}[ERR]${NC}  $1"; }

DEPLOY_ID="$(date +%Y%m%d_%H%M%S)_$$"
BACKUP_DIR="$APP_DIR/backups"
STAGE_DIR="$APP_DIR/.deploy-stage.$DEPLOY_ID"
ROLLBACK_DIST="$BACKUP_DIR/dist.rollback.$DEPLOY_ID"
FAILED_DIST="$BACKUP_DIR/dist.failed.$DEPLOY_ID"
ROLLBACK_NODE_MODULES="$BACKUP_DIR/node_modules.rollback.$DEPLOY_ID"
FAILED_NODE_MODULES="$BACKUP_DIR/node_modules.failed.$DEPLOY_ID"

APP_EXISTS=0
APP_WAS_ONLINE=0
APP_STOPPED_BY_SCRIPT=0
APP_STARTED_BY_SCRIPT=0
RUNTIME_SWITCH_STARTED=0
NODE_MODULES_SWITCH_STARTED=0
DEPLOY_SUCCEEDED=0

safe_remove_tree() {
  local target="$1"
  case "$target" in
    "$APP_DIR"/.deploy-stage.*|\
    "$BACKUP_DIR"/dist.rollback.*|\
    "$BACKUP_DIR"/dist.failed.*|\
    "$BACKUP_DIR"/node_modules.rollback.*|\
    "$BACKUP_DIR"/node_modules.failed.*)
      rm -rf -- "$target"
      ;;
    *)
      err "拒绝清理非部署临时目录：$target"
      return 1
      ;;
  esac
}

cleanup_stage() {
  if [ -d "$STAGE_DIR" ]; then
    safe_remove_tree "$STAGE_DIR" || true
  fi
}

restore_app_after_rollback() {
  if [ "$APP_EXISTS" -eq 1 ] && [ "$APP_WAS_ONLINE" -eq 1 ]; then
    NODE_ENV=production PORT="$APP_PORT" pm2 restart "$PM2_NAME" --update-env >/dev/null 2>&1 || true
  elif [ "$APP_EXISTS" -eq 1 ]; then
    warn "部署前应用已停止，回滚后保持停止，避免旧代码连接新数据库结构"
  elif [ "$APP_STARTED_BY_SCRIPT" -eq 1 ]; then
    pm2 delete "$PM2_NAME" >/dev/null 2>&1 || true
  fi
  pm2 save >/dev/null 2>&1 || true
}

rollback_runtime() {
  warn "恢复票据平台部署前运行产物..."

  if [ "$NODE_MODULES_SWITCH_STARTED" -eq 1 ] || [ -e "$ROLLBACK_NODE_MODULES" ]; then
    if [ -e "$ROLLBACK_NODE_MODULES" ]; then
      if [ -e "$APP_DIR/node_modules" ]; then
        [ -e "$FAILED_NODE_MODULES" ] && safe_remove_tree "$FAILED_NODE_MODULES"
        mv "$APP_DIR/node_modules" "$FAILED_NODE_MODULES"
      fi
      mv "$ROLLBACK_NODE_MODULES" "$APP_DIR/node_modules"
    else
      warn "部署前没有 node_modules 备份，保留新安装依赖"
    fi
  fi

  if [ "$RUNTIME_SWITCH_STARTED" -eq 1 ] || [ -e "$ROLLBACK_DIST" ]; then
    if [ -e "$APP_DIR/dist" ]; then
      [ -e "$FAILED_DIST" ] && safe_remove_tree "$FAILED_DIST"
      mv "$APP_DIR/dist" "$FAILED_DIST"
    fi
    if [ -e "$ROLLBACK_DIST" ]; then
      mv "$ROLLBACK_DIST" "$APP_DIR/dist"
    fi
  fi

  restore_app_after_rollback
  warn "已恢复部署前状态；失败产物保留在 backups/"
}

handle_failure() {
  local exit_code="$1"
  local line_no="${2:-unknown}"
  trap - ERR INT TERM HUP
  set +e
  err "部署在第 $line_no 行失败，退出码 $exit_code"
  if [ "$DEPLOY_SUCCEEDED" -eq 0 ] && {
    [ "$RUNTIME_SWITCH_STARTED" -eq 1 ] ||
    [ "$NODE_MODULES_SWITCH_STARTED" -eq 1 ] ||
    [ "$APP_STOPPED_BY_SCRIPT" -eq 1 ] ||
    [ "$APP_STARTED_BY_SCRIPT" -eq 1 ] ||
    [ -e "$ROLLBACK_DIST" ] ||
    [ -e "$ROLLBACK_NODE_MODULES" ]
  }; then
    rollback_runtime
  fi
  exit "$exit_code"
}

require_positive_integer() {
  local name="$1"
  local value="$2"
  if [[ ! "$value" =~ ^[1-9][0-9]*$ ]]; then
    err "$name 必须是正整数，当前值：$value"
    return 1
  fi
}

check_runtime_dependencies() {
  local work_dir="$1"
  (
    cd "$work_dir"
    node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('sharp'), import('superjson'), import('zod')])"
  )
}

check_database_readiness() {
  local work_dir="$1"
  local target_app_version="${2:-}"
  (
    cd "$work_dir"
    TARGET_APP_VERSION="$target_app_version" node --input-type=module <<'NODE'
import { readFileSync } from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

let fileEnv = {};
try {
  fileEnv = parseEnv(readFileSync(".env"));
} catch (error) {
  console.error(`❌ 无法读取 .env，禁止继续部署：${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

const REQUIRED_TABLES = [
  "invoice_requests",
  "invoice_match_tasks",
  "invoice_order_lookup_tasks",
  "invoice_order_claims",
  "invoice_order_candidates",
  "invoice_order_allocations",
  "invoice_payment_vouchers",
  "invoice_platform_allocations",
  "bank_accounts",
  "invoice_only_rules",
  "invoice_only_order_files",
  "invoice_only_order_details",
];
const LEGACY_REFUND_TABLES = [
  "invoice_refund_requests",
  "invoice_refund_lookup_tasks",
  "invoice_refund_status_events",
];
const REQUIRED_REFUND_TABLES = [
  "invoice_refund_tasks",
  "invoice_refund_results",
  "invoice_refund_orders",
  "invoice_refund_task_operations",
];
const LEGACY_TICKET_SETTING_COLUMNS = [
  "id",
  "auto_fill_project_info",
  "auto_fill_donation_date",
  "updated_by",
  "updated_at",
];
const REQUIRED_TICKET_SETTING_COLUMNS = [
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
const LEGACY_TICKET_REQUEST_COLUMNS = [
  "auto_fill_project_info_snapshot",
  "auto_fill_donation_date_snapshot",
];
const REQUIRED_TICKET_REQUEST_COLUMNS = [
  ...LEGACY_TICKET_REQUEST_COLUMNS,
  "ticket_code_snapshot",
  "reviewer_mode_snapshot",
  "custom_reviewer_snapshot",
  "payee_snapshot",
  "reviewer_id",
  "reviewer_account",
];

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
  if (/sandbox/i.test(databaseName)) {
    throw new Error(`${variableName} 指向沙盒数据库 ${databaseName}`);
  }
  return { parsed, username, databaseName };
}

function redactError(error, secretValues) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secretValue of secretValues) {
    if (secretValue) message = message.split(secretValue).join("[已隐藏连接信息]");
  }
  return message.replace(/mysql:\/\/[^@\s]+@/g, "mysql://***@");
}

function hasExactColumns(rows, expectedColumns) {
  const actualColumns = new Set(rows.map((row) => String(row.columnName)));
  return actualColumns.size === expectedColumns.length
    && expectedColumns.every((column) => actualColumns.has(column));
}

function columnMatches(row, expected) {
  return Boolean(row)
    && row.columnType === expected.columnType
    && row.isNullable === expected.isNullable
    && row.columnDefault === expected.columnDefault;
}

async function main() {
  const databaseUrl = fileEnv.DATABASE_URL?.trim();
  const { username, databaseName } = parseDatabaseUrl(databaseUrl, "DATABASE_URL");
  const targetAppVersion = process.env.TARGET_APP_VERSION?.trim() || "";
  const hardFailures = [];

  if (username !== "finance_user") {
    hardFailures.push(`DATABASE_URL 用户应为 finance_user，实际为 ${username}`);
  }
  if (databaseName !== "finance_recon") {
    hardFailures.push(`DATABASE_URL 数据库应为 finance_recon，实际为 ${databaseName}`);
  }
  if (hardFailures.length > 0) {
    for (const failure of hardFailures) console.error(`❌ ${failure}`);
    console.error("❌ 数据库环境检查未通过，禁止继续部署。");
    process.exitCode = 1;
    return;
  }

  const connection = await mysql.createConnection(databaseUrl);
  let requiredTableCount = 0;
  let ticketSettingsTableCount = 0;
  let ticketSettingColumnCount = 0;
  let ticketRequestSnapshotColumnCount = 0;
  let ticketSettingsState = "partial";
  let ticketSettingsMigrationComplete = false;
  let needsTicketSettingsMigration = false;
  let ticketSettingsDraftV1 = false;
  let descriptionColumnCount = 0;
  let orderClaimColumnCount = 0;
  let orderFactColumnCount = 0;
  let invoiceNoColumnCount = 0;
  let voucherColumnCount = 0;
  let voucherBlobColumnCount = 0;
  let voucherUniqueIndexCount = 0;
  let voucherForeignKeyCount = 0;
  let platformAllocationColumnCount = 0;
  let platformAllocationUniqueIndexCount = 0;
  let platformAllocationIndexCount = 0;
  let platformAllocationForeignKeyCount = 0;
  let bankAccountColumnCount = 0;
  let bankFlowAccountColumnCount = 0;
  let invoiceOnlyColumnCount = 0;
  let orderSourceColumnCount = 0;
  let orderSourceIndexCount = 0;
  let currentNonClaimSourceIndexCount = 0;
  let claimSourceTableCount = 0;
  let claimSourceCompleteCount = 0;
  let claimSourceRecoverableCount = 0;
  let claimSourceAbsentCount = 0;
  let claimSourceOldCount = 0;
  let recoverableClaimSourceTables = [];
  let invalidClaimSourceTables = [];
  let invalidRefundClaimStatusTables = [];
  let legacyRefundTableCount = 0;
  let requiredRefundTableCount = 0;
  let oldRefundRowCount = 0;
  let refundMigrationState = "partial";
  let refundReviewMigrationState = "unavailable";
  let refundReviewActiveQueueCount = 0;
  let refundPendingConfirmationCount = 0;
  let needsOrderSourceMigration = false;
  let recoverableOrderSourceMigration = false;
  let orderSourceMigrationComplete = false;
  let invalidOrderArchiveTables = [];
  let runningTaskCount = 0;
  let waitingTaskCount = 0;
  let failedTaskCount = 0;
  try {
    const inspectedTables = [
      ...REQUIRED_TABLES,
      ...LEGACY_REFUND_TABLES,
      ...REQUIRED_REFUND_TABLES,
    ];
    const tablePlaceholders = inspectedTables.map(() => "?").join(", ");
    const [tableRows] = await connection.query(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name IN (${tablePlaceholders})`,
      inspectedTables,
    );
    const databaseTables = new Set(tableRows.map((row) => String(row.tableName)));
    requiredTableCount = REQUIRED_TABLES.filter((tableName) => databaseTables.has(tableName)).length;
    legacyRefundTableCount = LEGACY_REFUND_TABLES
      .filter((tableName) => databaseTables.has(tableName)).length;
    requiredRefundTableCount = REQUIRED_REFUND_TABLES
      .filter((tableName) => databaseTables.has(tableName)).length;
    for (const tableName of LEGACY_REFUND_TABLES) {
      if (!databaseTables.has(tableName)) continue;
      const [oldRefundRows] = await connection.query(`SELECT COUNT(*) AS count FROM ${tableName}`);
      oldRefundRowCount += Number(oldRefundRows[0]?.count ?? 0);
    }

    const [ticketSettingsTableRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name = 'ticket_platform_settings'`,
    );
    ticketSettingsTableCount = Number(ticketSettingsTableRows[0]?.count ?? 0);
    const [ticketSettingColumnRows] = await connection.query(
      `SELECT column_name AS columnName, column_type AS columnType,
              is_nullable AS isNullable, column_default AS columnDefault
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'ticket_platform_settings'`,
    );
    const [ticketRequestSnapshotColumnRows] = await connection.query(
      `SELECT column_name AS columnName, column_type AS columnType,
              is_nullable AS isNullable, column_default AS columnDefault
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
    ticketSettingColumnCount = ticketSettingColumnRows.length;
    ticketRequestSnapshotColumnCount = ticketRequestSnapshotColumnRows.length;
    if (ticketSettingsTableCount === 0 && ticketRequestSnapshotColumnCount === 0) {
      ticketSettingsState = "not-migrated";
    } else if (
      ticketSettingsTableCount === 1
      && hasExactColumns(ticketSettingColumnRows, LEGACY_TICKET_SETTING_COLUMNS)
      && hasExactColumns(ticketRequestSnapshotColumnRows, LEGACY_TICKET_REQUEST_COLUMNS)
    ) {
      ticketSettingsState = "draft-v1";
    } else if (
      ticketSettingsTableCount === 1
      && hasExactColumns(ticketSettingColumnRows, REQUIRED_TICKET_SETTING_COLUMNS)
      && hasExactColumns(ticketRequestSnapshotColumnRows, REQUIRED_TICKET_REQUEST_COLUMNS)
    ) {
      ticketSettingsState = "current";
    }
    needsTicketSettingsMigration = ["not-migrated", "draft-v1"].includes(ticketSettingsState);
    ticketSettingsDraftV1 = ticketSettingsState === "draft-v1";

    if (ticketSettingsState === "current") {
      const settingColumns = new Map(
        ticketSettingColumnRows.map((row) => [String(row.columnName), row]),
      );
      const requestColumns = new Map(
        ticketRequestSnapshotColumnRows.map((row) => [String(row.columnName), row]),
      );
      const [ticketSettingsPrimaryKeyRows] = await connection.query(
        `SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns
         FROM information_schema.statistics
         WHERE table_schema = DATABASE()
           AND table_name = 'ticket_platform_settings'
           AND index_name = 'PRIMARY'`,
      );
      const [ticketSettingsValueRows] = await connection.query(
        `SELECT
           SUM(id = 1) AS settingRowCount,
           SUM(
             auto_fill_project_info NOT IN (0, 1)
             OR auto_fill_donation_date NOT IN (0, 1)
             OR reviewer_mode NOT IN ('review_account', 'custom')
           ) AS invalidSettingCount
         FROM ticket_platform_settings`,
      );
      const booleanColumnMatches = (columnName) => columnMatches(settingColumns.get(columnName), {
        columnType: "tinyint(1)", isNullable: "NO", columnDefault: "1",
      });
      const requestBooleanColumnMatches = (columnName) => columnMatches(requestColumns.get(columnName), {
        columnType: "tinyint(1)", isNullable: "NO", columnDefault: "1",
      });
      ticketSettingsMigrationComplete =
        String(ticketSettingsPrimaryKeyRows[0]?.columns ?? "") === "id"
        && Number(ticketSettingsValueRows[0]?.settingRowCount ?? 0) === 1
        && Number(ticketSettingsValueRows[0]?.invalidSettingCount ?? 0) === 0
        && booleanColumnMatches("auto_fill_project_info")
        && booleanColumnMatches("auto_fill_donation_date")
        && columnMatches(settingColumns.get("ticket_code"), {
          columnType: "varchar(50)", isNullable: "NO", columnDefault: "",
        })
        && columnMatches(settingColumns.get("reviewer_mode"), {
          columnType: "enum('review_account','custom')",
          isNullable: "NO",
          columnDefault: "review_account",
        })
        && columnMatches(settingColumns.get("custom_reviewer"), {
          columnType: "varchar(100)", isNullable: "NO", columnDefault: "",
        })
        && columnMatches(settingColumns.get("payee"), {
          columnType: "varchar(100)", isNullable: "NO", columnDefault: "",
        })
        && requestBooleanColumnMatches("auto_fill_project_info_snapshot")
        && requestBooleanColumnMatches("auto_fill_donation_date_snapshot")
        && columnMatches(requestColumns.get("ticket_code_snapshot"), {
          columnType: "varchar(50)", isNullable: "YES", columnDefault: null,
        })
        && columnMatches(requestColumns.get("reviewer_mode_snapshot"), {
          columnType: "enum('review_account','custom')",
          isNullable: "YES",
          columnDefault: null,
        })
        && columnMatches(requestColumns.get("custom_reviewer_snapshot"), {
          columnType: "varchar(100)", isNullable: "YES", columnDefault: null,
        })
        && columnMatches(requestColumns.get("payee_snapshot"), {
          columnType: "varchar(100)", isNullable: "YES", columnDefault: null,
        })
        && columnMatches(requestColumns.get("reviewer_id"), {
          columnType: "bigint unsigned", isNullable: "YES", columnDefault: null,
        })
        && columnMatches(requestColumns.get("reviewer_account"), {
          columnType: "varchar(100)", isNullable: "YES", columnDefault: null,
        });
    }

    const [columnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND column_name = 'description_field_name'
         AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')`,
    );
    descriptionColumnCount = Number(columnRows[0]?.count ?? 0);

    const [claimColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_order_claims'
         AND column_name IN ('partition_date', 'order_no', 'other_order_no_1', 'other_order_no_2')`,
    );
    orderClaimColumnCount = Number(claimColumnRows[0]?.count ?? 0);

    const [factColumnRows] = await connection.query(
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
    orderFactColumnCount = Number(factColumnRows[0]?.count ?? 0);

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
    invoiceOnlyColumnCount = Number(invoiceOnlyColumnRows[0]?.count ?? 0);

    const [orderSourceColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND column_name = 'source_type'
         AND table_name IN (
           'invoice_order_candidates',
           'invoice_order_allocations',
           'invoice_order_claims'
         )`,
    );
    orderSourceColumnCount = Number(orderSourceColumnRows[0]?.count ?? 0);

    const [orderSourceIndexRows] = await connection.query(
      `SELECT table_name AS tableName, index_name AS indexName,
              non_unique AS nonUnique,
              GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
       FROM information_schema.statistics
       WHERE table_schema = DATABASE()
         AND table_name IN (
           'invoice_order_candidates',
           'invoice_order_allocations',
           'invoice_order_claims'
         )
         AND index_name IN (
           'ioc_request_input_detail_uq', 'ioc_detail_request_idx',
           'ioa_request_detail_uq', 'ioa_detail_status_idx',
           'PRIMARY', 'iocla_request_status_idx'
         )
       GROUP BY table_name, index_name, non_unique`,
    );
    const expectedOrderSourceIndexes = new Map([
      ["invoice_order_candidates.ioc_request_input_detail_uq", "0:request_id,request_input_id,source_type,bill_detail_id"],
      ["invoice_order_candidates.ioc_detail_request_idx", "1:source_type,bill_detail_id,request_id"],
      ["invoice_order_allocations.ioa_request_detail_uq", "0:request_id,source_type,bill_detail_id"],
      ["invoice_order_allocations.ioa_detail_status_idx", "1:source_type,bill_detail_id,status,id"],
      ["invoice_order_claims.PRIMARY", "0:source_type,bill_detail_id"],
      ["invoice_order_claims.iocla_request_status_idx", "1:request_id,status,source_type,bill_detail_id"],
    ]);
    const expectedNonClaimSourceIndexes = new Map(
      [...expectedOrderSourceIndexes].filter(([key]) => !key.startsWith("invoice_order_claims.")),
    );
    const orderSourceIndexes = new Map(
      orderSourceIndexRows.map((row) => [
        `${row.tableName}.${row.indexName}`,
        `${Number(row.nonUnique)}:${String(row.columns)}`,
      ]),
    );
    orderSourceIndexCount = [...expectedOrderSourceIndexes].filter(
      ([key, signature]) => orderSourceIndexes.get(key) === signature,
    ).length;
    currentNonClaimSourceIndexCount = [...expectedNonClaimSourceIndexes].filter(
      ([key, signature]) => orderSourceIndexes.get(key) === signature,
    ).length;

    const [claimSourceRows] = await connection.query(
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
       GROUP BY claim_table.table_name`,
    );
    const [claimSourceIndexRows] = await connection.query(
      `SELECT table_name AS tableName, index_name AS indexName,
              non_unique AS nonUnique,
              GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') AS columns
       FROM information_schema.statistics
       WHERE table_schema = DATABASE()
         AND (
           table_name = 'invoice_order_claims'
           OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$'
         )
         AND index_name IN (
           'PRIMARY', 'iocla_request_status_idx', 'iocla_request_status_v0123_tmp'
         )
       GROUP BY table_name, index_name, non_unique`,
    );
    const [claimStatusRows] = await connection.query(
      `SELECT table_name AS tableName, column_type AS columnType
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND column_name = 'status'
         AND (
           table_name = 'invoice_order_claims'
           OR table_name REGEXP '^invoice_order_claims_archive_[0-9]{6}$'
         )`,
    );
    invalidRefundClaimStatusTables = claimStatusRows
      .filter((row) => String(row.columnType) !== "enum('reserved','invoiced','refunded')")
      .map((row) => String(row.tableName));
    const legacyClaimStatuses = claimStatusRows.length > 0
      && claimStatusRows.every(
        (row) => String(row.columnType) === "enum('reserved','invoiced')",
      );
    const currentClaimStatuses = claimStatusRows.length > 0
      && invalidRefundClaimStatusTables.length === 0;
    if (
      legacyRefundTableCount === LEGACY_REFUND_TABLES.length
      && requiredRefundTableCount === 0
      && legacyClaimStatuses
    ) {
      refundMigrationState = "legacy";
    } else if (
      legacyRefundTableCount === 0
      && requiredRefundTableCount === REQUIRED_REFUND_TABLES.length
      && currentClaimStatuses
    ) {
      refundMigrationState = "current";
    }
    if (requiredRefundTableCount === REQUIRED_REFUND_TABLES.length) {
      const [refundReviewColumnRows] = await connection.query(
        `SELECT table_name AS tableName, column_name AS columnName, column_type AS columnType
         FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND ((table_name = 'invoice_refund_tasks' AND column_name = 'status')
             OR (table_name = 'invoice_refund_results' AND column_name = 'status')
             OR (table_name = 'invoice_refund_task_operations' AND column_name = 'action'))`,
      );
      const refundReviewColumns = new Map(
        refundReviewColumnRows.map((row) => [
          `${String(row.tableName)}.${String(row.columnName)}`,
          String(row.columnType),
        ]),
      );
      const [refundReviewIndexRows] = await connection.query(
        `SELECT index_name AS indexName, non_unique AS nonUnique
         FROM information_schema.statistics
         WHERE table_schema = DATABASE()
           AND index_name IN (
             'irfr_invoice_request_uq', 'irfr_invoice_request_idx',
             'irfo_identity_uq', 'irfo_identity_idx',
             'irfo_allocation_uq', 'irfo_allocation_idx'
           )
         GROUP BY index_name, non_unique`,
      );
      const hasRefundReviewIndex = (indexName, nonUnique) => refundReviewIndexRows.some(
        (row) => String(row.indexName) === indexName && Number(row.nonUnique) === nonUnique,
      );
      const taskStatusType = refundReviewColumns.get("invoice_refund_tasks.status") ?? "";
      const resultStatusType = refundReviewColumns.get("invoice_refund_results.status") ?? "";
      const operationActionType = refundReviewColumns.get("invoice_refund_task_operations.action") ?? "";
      const refundReviewCurrent = taskStatusType.includes("'no_refund_needed'")
        && taskStatusType.includes("'completed'")
        && !taskStatusType.includes("'pending_confirmation'")
        && !taskStatusType.includes("'partially_red_flushed'")
        && !taskStatusType.includes("'red_flushed'")
        && resultStatusType.includes("'rejected'")
        && operationActionType.includes("'matched'")
        && operationActionType.includes("'rejected'")
        && hasRefundReviewIndex("irfr_invoice_request_idx", 1)
        && hasRefundReviewIndex("irfo_identity_idx", 1)
        && hasRefundReviewIndex("irfo_allocation_idx", 1)
        && !hasRefundReviewIndex("irfr_invoice_request_uq", 0)
        && !hasRefundReviewIndex("irfo_identity_uq", 0)
        && !hasRefundReviewIndex("irfo_allocation_uq", 0);
      const refundReviewLegacy = !taskStatusType.includes("'no_refund_needed'")
        && !resultStatusType.includes("'rejected'")
        && !operationActionType.includes("'matched'")
        && hasRefundReviewIndex("irfr_invoice_request_uq", 0)
        && hasRefundReviewIndex("irfo_identity_uq", 0)
        && hasRefundReviewIndex("irfo_allocation_uq", 0);
      refundReviewMigrationState = refundReviewCurrent
        ? "current"
        : (refundReviewLegacy ? "legacy" : "partial");

      const [refundReviewTaskRows] = await connection.query(
        `SELECT
           SUM(queue_status IN ('queued','running','retry_wait')) AS activeQueueCount,
           SUM(status = 'pending_confirmation') AS pendingConfirmationCount
         FROM invoice_refund_tasks`,
      );
      refundReviewActiveQueueCount = Number(refundReviewTaskRows[0]?.activeQueueCount ?? 0);
      refundPendingConfirmationCount = Number(
        refundReviewTaskRows[0]?.pendingConfirmationCount ?? 0,
      );
    }
    const claimSourceIndexes = new Map(
      claimSourceIndexRows.map((row) => [
        `${row.tableName}.${row.indexName}`,
        `${Number(row.nonUnique)}:${String(row.columns)}`,
      ]),
    );
    claimSourceTableCount = claimSourceRows.length;
    claimSourceAbsentCount = claimSourceRows.filter(
      (row) => Number(row.sourceColumnCount) === 0,
    ).length;
    claimSourceOldCount = claimSourceRows.filter((row) => {
      const tableName = String(row.tableName);
      return Number(row.sourceColumnCount) === 0
        && claimSourceIndexes.get(`${tableName}.PRIMARY`) === "0:bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_idx`)
          === "1:request_id,status,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_v0123_tmp`) === undefined;
    }).length;
    claimSourceCompleteCount = claimSourceRows.filter((row) => {
      const tableName = String(row.tableName);
      return Number(row.sourceColumnCount) === 1
        && claimSourceIndexes.get(`${tableName}.PRIMARY`) === "0:source_type,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_idx`)
          === "1:request_id,status,source_type,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_v0123_tmp`) === undefined;
    }).length;
    recoverableClaimSourceTables = claimSourceRows.filter((row) => {
      const tableName = String(row.tableName);
      const sourceColumnCount = Number(row.sourceColumnCount);
      const primary = claimSourceIndexes.get(`${tableName}.PRIMARY`);
      const requestIndex = claimSourceIndexes.get(`${tableName}.iocla_request_status_idx`);
      const temporaryIndex = claimSourceIndexes.get(
        `${tableName}.iocla_request_status_v0123_tmp`,
      );
      return sourceColumnCount === 1
        && primary === "0:source_type,bill_detail_id"
        && (
          (requestIndex === "1:request_id,status,bill_detail_id"
            && (temporaryIndex === undefined
              || temporaryIndex === "1:request_id,status,source_type,bill_detail_id"))
          || (requestIndex === undefined
            && temporaryIndex === "1:request_id,status,source_type,bill_detail_id")
          || (requestIndex === "1:request_id,status,source_type,bill_detail_id"
            && temporaryIndex === "1:request_id,status,source_type,bill_detail_id")
        );
    }).map((row) => String(row.tableName));
    claimSourceRecoverableCount = recoverableClaimSourceTables.length;
    invalidClaimSourceTables = claimSourceRows.filter((row) => {
      const tableName = String(row.tableName);
      const sourceColumnCount = Number(row.sourceColumnCount);
      if (recoverableClaimSourceTables.includes(tableName)) return false;
      const oldStructure = sourceColumnCount === 0
        && claimSourceIndexes.get(`${tableName}.PRIMARY`) === "0:bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_idx`)
          === "1:request_id,status,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_v0123_tmp`) === undefined;
      const currentStructure = sourceColumnCount === 1
        && claimSourceIndexes.get(`${tableName}.PRIMARY`) === "0:source_type,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_idx`)
          === "1:request_id,status,source_type,bill_detail_id"
        && claimSourceIndexes.get(`${tableName}.iocla_request_status_v0123_tmp`) === undefined;
      return !oldStructure && !currentStructure;
    }).map((row) => String(row.tableName));
    needsOrderSourceMigration = orderSourceColumnCount === 0
      && orderSourceIndexCount === 0
      && claimSourceTableCount > 0
      && claimSourceAbsentCount === claimSourceTableCount
      && claimSourceOldCount === claimSourceTableCount;
    orderSourceMigrationComplete = orderSourceColumnCount === 3
      && orderSourceIndexCount === expectedOrderSourceIndexes.size
      && claimSourceTableCount > 0
      && claimSourceCompleteCount === claimSourceTableCount;
    recoverableOrderSourceMigration = orderSourceColumnCount === 3
      && currentNonClaimSourceIndexCount === expectedNonClaimSourceIndexes.size
      && claimSourceTableCount > 0
      && claimSourceCompleteCount + claimSourceRecoverableCount === claimSourceTableCount
      && claimSourceRecoverableCount > 0
      && invalidClaimSourceTables.length === 0;

    const [invoiceNoColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_requests'
         AND column_name = 'invoice_no'`,
    );
    invoiceNoColumnCount = Number(invoiceNoColumnRows[0]?.count ?? 0);
    const [voucherColumnRows] = await connection.query(
      `SELECT
         SUM(column_name IN (
           'id', 'request_id', 'content_sha256', 'storage_key', 'mime_type',
           'size_bytes', 'pixel_width', 'pixel_height', 'uploader_id', 'created_at', 'updated_at'
         )) AS requiredColumnCount,
         SUM(data_type IN ('tinyblob', 'blob', 'mediumblob', 'longblob')) AS blobColumnCount
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_payment_vouchers'`,
    );
    voucherColumnCount = Number(voucherColumnRows[0]?.requiredColumnCount ?? 0);
    voucherBlobColumnCount = Number(voucherColumnRows[0]?.blobColumnCount ?? 0);
    const [voucherUniqueIndexRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.statistics
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_payment_vouchers'
         AND index_name = 'ipv_request_uq'
         AND non_unique = 0`,
    );
    voucherUniqueIndexCount = Number(voucherUniqueIndexRows[0]?.count ?? 0);
    const [voucherForeignKeyRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.key_column_usage
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_payment_vouchers'
         AND constraint_name = 'ipv_request_fk'
         AND referenced_table_name = 'invoice_requests'`,
    );
    voucherForeignKeyCount = Number(voucherForeignKeyRows[0]?.count ?? 0);
    const [platformAllocationColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_platform_allocations'
         AND column_name IN (
           'id', 'request_id', 'platform_id', 'platform_name_snapshot',
           'invoiced_amount', 'created_at', 'updated_at'
         )`,
    );
    platformAllocationColumnCount = Number(platformAllocationColumnRows[0]?.count ?? 0);
    const [platformAllocationIndexRows] = await connection.query(
      `SELECT
         COUNT(DISTINCT CASE
           WHEN index_name = 'ipa_request_platform_uq' AND non_unique = 0 THEN index_name
         END) AS uniqueIndexCount,
         COUNT(DISTINCT CASE
           WHEN index_name = 'ipa_platform_request_idx' THEN index_name
         END) AS platformIndexCount
       FROM information_schema.statistics
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_platform_allocations'`,
    );
    platformAllocationUniqueIndexCount = Number(platformAllocationIndexRows[0]?.uniqueIndexCount ?? 0);
    platformAllocationIndexCount = Number(platformAllocationIndexRows[0]?.platformIndexCount ?? 0);
    const [platformAllocationForeignKeyRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.key_column_usage
       WHERE table_schema = DATABASE()
         AND table_name = 'invoice_platform_allocations'
         AND constraint_name = 'ipa_request_fk'
         AND referenced_table_name = 'invoice_requests'`,
    );
    platformAllocationForeignKeyCount = Number(platformAllocationForeignKeyRows[0]?.count ?? 0);
    const [bankAccountColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'bank_accounts'
         AND column_name IN ('id', 'bank_name')`,
    );
    bankAccountColumnCount = Number(bankAccountColumnRows[0]?.count ?? 0);
    const [bankFlowAccountColumnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'bank_flows'
         AND column_name = 'bank_account_id'`,
    );
    bankFlowAccountColumnCount = Number(bankFlowAccountColumnRows[0]?.count ?? 0);
    const [archiveColumnRows] = await connection.query(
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
    invalidOrderArchiveTables = archiveColumnRows.map((row) => String(row.tableName));

    if (requiredTableCount === REQUIRED_TABLES.length) {
      const taskSources = [
        "SELECT status FROM invoice_match_tasks",
        "SELECT status FROM invoice_order_lookup_tasks",
      ];
      if (legacyRefundTableCount === LEGACY_REFUND_TABLES.length) {
        taskSources.push("SELECT status FROM invoice_refund_lookup_tasks");
      }
      if (requiredRefundTableCount === REQUIRED_REFUND_TABLES.length) {
        taskSources.push("SELECT queue_status AS status FROM invoice_refund_tasks");
      }
      const [taskRows] = await connection.query(
        `SELECT
           SUM(status = 'running') AS runningTaskCount,
           SUM(status IN ('queued', 'retry_wait')) AS waitingTaskCount,
           SUM(status = 'failed') AS failedTaskCount
         FROM (${taskSources.join(" UNION ALL ")}) all_tasks`,
      );
      runningTaskCount = Number(taskRows[0]?.runningTaskCount ?? 0);
      waitingTaskCount = Number(taskRows[0]?.waitingTaskCount ?? 0);
      failedTaskCount = Number(taskRows[0]?.failedTaskCount ?? 0);
    }
  } finally {
    await connection.end();
  }

  console.log(
    `数据库检查结果：表=${requiredTableCount}/${REQUIRED_TABLES.length}，`
      + `退款结构=${refundMigrationState}，旧表=${legacyRefundTableCount}/3，`
      + `新表=${requiredRefundTableCount}/4，旧数据=${oldRefundRowCount}，`
      + `票据信息设置表=${ticketSettingsTableCount}/1，设置字段=${ticketSettingColumnCount}/9，`
      + `申请设置快照字段=${ticketRequestSnapshotColumnCount}/8，设置状态=${ticketSettingsState}，`
      + `描述字段=${descriptionColumnCount}/2，开票窄表字段=${orderClaimColumnCount}/4，`
      + `订单事实字段=${orderFactColumnCount}/3，模拟票据号码字段=${invoiceNoColumnCount}/1，`
      + `支付凭证字段=${voucherColumnCount}/11，唯一索引=${voucherUniqueIndexCount}/1，`
      + `外键=${voucherForeignKeyCount}/1，BLOB字段=${voucherBlobColumnCount}/0，`
      + `公益平台分配字段=${platformAllocationColumnCount}/7，唯一索引=${platformAllocationUniqueIndexCount}/1，`
      + `平台索引=${platformAllocationIndexCount}/1，外键=${platformAllocationForeignKeyCount}/1，`
      + `银行账号字段=${bankAccountColumnCount}/2，流水账号关联字段=${bankFlowAccountColumnCount}/1，`
      + `不认账表字段=${invoiceOnlyColumnCount}/35，来源字段=${orderSourceColumnCount}/3，`
      + `来源索引=${orderSourceIndexCount}/6，占用来源完成=${claimSourceCompleteCount}/${claimSourceTableCount}，`
      + `占用可恢复=${claimSourceRecoverableCount}/${claimSourceTableCount}，`
      + `退款占用状态异常=${invalidRefundClaimStatusTables.length}，`
      + `异常归档表=${invalidOrderArchiveTables.length}，`
      + `退款审核结构=${refundReviewMigrationState}，`
      + `退款活动队列=${refundReviewActiveQueueCount}，`
      + `退款待确认=${refundPendingConfirmationCount}，`
      + `运行中=${runningTaskCount}，`
      + `排队或等待重试=${waitingTaskCount}，失败=${failedTaskCount}`,
  );

  if (requiredTableCount !== REQUIRED_TABLES.length) {
    hardFailures.push(
      `必需业务表不完整：应为 ${REQUIRED_TABLES.length} 张，实际为 ${requiredTableCount} 张`,
    );
  }
  if (ticketSettingsState === "partial") {
    hardFailures.push(
      `v0.1.24 票据信息设置处于混合或异常状态：设置表 ${ticketSettingsTableCount}/1，`
        + `设置字段 ${ticketSettingColumnCount}/9，申请设置快照字段 ${ticketRequestSnapshotColumnCount}/8`,
    );
  }
  if (ticketSettingsState === "current" && !ticketSettingsMigrationComplete) {
    hardFailures.push("v0.1.24 票据信息设置字段类型、默认值、主键或默认设置记录不完整");
  }
  if (descriptionColumnCount !== 2) {
    hardFailures.push(
      `v0.1.10 字段不完整：description_field_name 应为 2 列，实际为 ${descriptionColumnCount} 列`,
    );
  }
  if (orderClaimColumnCount !== 4) {
    hardFailures.push(
      `订单开票窄表字段不完整：应为 4 列，实际为 ${orderClaimColumnCount} 列`,
    );
  }
  if (orderFactColumnCount !== 3) {
    hardFailures.push(
      `认账订单事实字段不完整：bill_details 两个其他单号和 order_files 字段快照应为 3 列，实际为 ${orderFactColumnCount} 列`,
    );
  }
  if (invoiceNoColumnCount !== 1) {
    hardFailures.push(
      `模拟票据号码字段不完整：invoice_requests.invoice_no 应为 1 列，实际为 ${invoiceNoColumnCount} 列`,
    );
  }
  if (voucherColumnCount !== 11) {
    hardFailures.push(
      `支付凭证表字段不完整：应为 11 列，实际为 ${voucherColumnCount} 列`,
    );
  }
  if (voucherBlobColumnCount !== 0) {
    hardFailures.push(`支付凭证表不应保存 BLOB，实际为 ${voucherBlobColumnCount} 列`);
  }
  if (voucherUniqueIndexCount !== 1) {
    hardFailures.push(`支付凭证申请唯一索引不完整：实际为 ${voucherUniqueIndexCount} 条`);
  }
  if (voucherForeignKeyCount !== 1) {
    hardFailures.push(`支付凭证申请外键不完整：实际为 ${voucherForeignKeyCount} 条`);
  }
  if (platformAllocationColumnCount !== 7) {
    hardFailures.push(`公益平台开票分配表字段不完整：应为 7 列，实际为 ${platformAllocationColumnCount} 列`);
  }
  if (platformAllocationUniqueIndexCount !== 1) {
    hardFailures.push(`公益平台开票分配唯一索引不完整：实际为 ${platformAllocationUniqueIndexCount} 条`);
  }
  if (platformAllocationIndexCount !== 1) {
    hardFailures.push(`公益平台开票分配平台索引不完整：实际为 ${platformAllocationIndexCount} 条`);
  }
  if (platformAllocationForeignKeyCount !== 1) {
    hardFailures.push(`公益平台开票分配申请外键不完整：实际为 ${platformAllocationForeignKeyCount} 条`);
  }
  if (bankAccountColumnCount !== 2) {
    hardFailures.push(`认账平台银行账号字段不完整：bank_accounts.id/bank_name 应为 2 列，实际为 ${bankAccountColumnCount} 列`);
  }
  if (bankFlowAccountColumnCount !== 1) {
    hardFailures.push(`认账平台流水账号关联字段不完整：bank_flows.bank_account_id 应为 1 列，实际为 ${bankFlowAccountColumnCount} 列`);
  }
  if (invoiceOnlyColumnCount !== 35) {
    hardFailures.push(`认账平台 v10.72 不认账表字段不完整：应为 35 列，实际为 ${invoiceOnlyColumnCount} 列`);
  }
  if (
    !orderSourceMigrationComplete
    && !needsOrderSourceMigration
    && !recoverableOrderSourceMigration
  ) {
    hardFailures.push(
      `v0.1.23 来源迁移处于混合或异常状态：来源字段 ${orderSourceColumnCount}/3，`
        + `来源索引 ${orderSourceIndexCount}/6，占用来源完成 ${claimSourceCompleteCount}/${claimSourceTableCount}，`
        + `占用可恢复 ${claimSourceRecoverableCount}/${claimSourceTableCount}`,
    );
  }
  if (invalidClaimSourceTables.length > 0) {
    hardFailures.push(`以下订单占用表来源字段或索引异常：${invalidClaimSourceTables.join("、")}`);
  }
  if (refundMigrationState === "partial") {
    hardFailures.push(
      `v0.1.26 退款结构处于混合或异常状态：旧表 ${legacyRefundTableCount}/3，`
        + `新表 ${requiredRefundTableCount}/4，占用状态异常 ${invalidRefundClaimStatusTables.length}`,
    );
  }
  if (refundMigrationState === "legacy" && targetAppVersion) {
    hardFailures.push("v0.1.26 批量退款红冲迁移尚未完成，禁止切换新版本代码");
  }
  if (refundMigrationState === "current" && refundReviewMigrationState === "partial") {
    hardFailures.push("v0.1.27 退款审核结构处于混合或部分迁移状态");
  }
  if (refundReviewMigrationState === "legacy" && refundReviewActiveQueueCount !== 0) {
    hardFailures.push(
      `当前有 ${refundReviewActiveQueueCount} 个排队、运行或等待重试的退款任务，`
        + "请等待任务结束后再执行 v0.1.27 迁移",
    );
  }
  if (refundReviewMigrationState === "legacy" && refundPendingConfirmationCount !== 0) {
    hardFailures.push(
      `当前有 ${refundPendingConfirmationCount} 个遗留待确认退款任务，`
        + "必须先使用 v0.1.26 完成确认",
    );
  }
  if (refundReviewMigrationState === "legacy" && targetAppVersion) {
    hardFailures.push("v0.1.27 退款审核迁移尚未完成，禁止切换新版本代码");
  }
  if ((needsOrderSourceMigration || recoverableOrderSourceMigration) && targetAppVersion) {
    hardFailures.push("v0.1.23 不认账订单来源迁移尚未完成，禁止切换新版本代码");
  }
  if (needsTicketSettingsMigration && targetAppVersion) {
    hardFailures.push("v0.1.24 票据信息设置迁移尚未完成，禁止切换新版本代码");
  }
  if (invalidOrderArchiveTables.length > 0) {
    hardFailures.push(`以下订单月归档表缺少两个其他单号字段：${invalidOrderArchiveTables.join("、")}`);
  }
  if (runningTaskCount !== 0) {
    hardFailures.push(`当前有 ${runningTaskCount} 个运行中的匹配任务，请等待任务完成后重新检查`);
  }
  if (waitingTaskCount !== 0) {
    console.log(`ℹ️ 当前有 ${waitingTaskCount} 个排队或等待重试任务；任务已持久化，不阻止部署。`);
  }
  if (failedTaskCount !== 0) {
    console.log(`⚠️ 当前有 ${failedTaskCount} 个失败任务；不阻止部署，但部署后需要检查 PM2 日志。`);
  }
  if (hardFailures.length > 0) {
    for (const failure of hardFailures) console.error(`❌ ${failure}`);
    console.error("❌ 数据库检查未通过，禁止继续部署。");
    process.exitCode = 1;
    return;
  }

  if (needsOrderSourceMigration) {
    console.log("✅ v0.1.22 前置结构检查通过，需要执行 scripts/migrate-v0.1.23.mjs --migrate；当前不能部署 v0.1.23。");
    return;
  }
  if (recoverableOrderSourceMigration) {
    console.log(
      "✅ 已识别 v0.1.23 外键索引中断的可恢复状态，"
        + "需要执行 scripts/migrate-v0.1.23.mjs --migrate 继续修复；当前不能部署 v0.1.23。",
    );
    return;
  }
  if (needsTicketSettingsMigration) {
    console.log(ticketSettingsDraftV1
      ? "✅ 已识别 v0.1.24 初版票据信息设置结构，需要执行 scripts/migrate-v0.1.24.mjs --migrate 补充迁移；当前不能部署 v0.1.24。"
      : "✅ v0.1.23 前置结构检查通过，需要执行 scripts/migrate-v0.1.24.mjs --migrate；当前不能部署 v0.1.24。");
    return;
  }
  if (refundMigrationState === "legacy") {
    console.log(
      `✅ v0.1.25 前置结构检查通过，旧退款表共 ${oldRefundRowCount} 条数据；`
        + "需要执行 scripts/migrate-v0.1.26.mjs --migrate --discard-legacy-data；"
        + "当前不能部署 v0.1.26。",
    );
    return;
  }
  if (refundReviewMigrationState === "legacy") {
    console.log(
      "✅ v0.1.26 批量退款结构检查通过；"
        + "需要先备份四张退款表，再执行 scripts/migrate-v0.1.27.mjs --migrate；"
        + "当前不能部署 v0.1.27。",
    );
    return;
  }
  console.log(targetAppVersion
    ? `✅ 数据库检查通过，可以继续部署目标版本 v${targetAppVersion}。`
    : "✅ v0.1.27 退款审核迁移已完成，数据库检查通过，可以继续部署。");
}

main().catch((error) => {
  console.error(
    `❌ 数据库连接或查询失败，禁止继续部署：${redactError(error, [
      fileEnv.DATABASE_URL,
    ])}`,
  );
  process.exitCode = 1;
});
NODE
  )
}

check_install_resources() {
  local available_memory_kb=""
  local swap_free_kb=""
  local free_disk_kb=""
  local free_inodes=""

  if [ -r /proc/meminfo ]; then
    available_memory_kb="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
    swap_free_kb="$(awk '/^SwapFree:/ {print $2}' /proc/meminfo)"
    if [[ ! "$available_memory_kb" =~ ^[0-9]+$ ]] || [[ ! "$swap_free_kb" =~ ^[0-9]+$ ]]; then
      err "无法解析 /proc/meminfo，拒绝在资源状态未知时执行 npm ci"
      return 1
    fi
    info "依赖安装资源：可用内存 $((available_memory_kb / 1024)) MB，空闲 Swap $((swap_free_kb / 1024)) MB"
    if [ "$available_memory_kb" -lt "$((NPM_INSTALL_MIN_MEMORY_MB * 1024))" ]; then
      err "可用内存不足 ${NPM_INSTALL_MIN_MEMORY_MB} MB，拒绝执行 npm ci；可先释放内存、增加 Swap，或审慎调整 NPM_INSTALL_MIN_MEMORY_MB"
      return 1
    fi
  else
    err "无法读取 /proc/meminfo，拒绝在资源状态未知时执行 npm ci"
    return 1
  fi

  free_disk_kb="$(df -Pk "$APP_DIR" | awk 'END {print $4}')"
  free_inodes="$(df -Pi "$APP_DIR" | awk 'END {print $4}')"
  if [[ ! "$free_disk_kb" =~ ^[0-9]+$ ]] || [[ ! "$free_inodes" =~ ^[0-9]+$ ]]; then
    err "无法解析应用盘空间或 inode，拒绝在资源状态未知时执行 npm ci"
    return 1
  fi
  info "依赖安装资源：应用盘可用 $((free_disk_kb / 1024)) MB、inode $free_inodes"
  if [ "$free_disk_kb" -lt "$((NPM_INSTALL_MIN_DISK_MB * 1024))" ]; then
    err "应用盘空间不足 ${NPM_INSTALL_MIN_DISK_MB} MB，拒绝执行 npm ci"
    return 1
  fi
  if [ "$free_inodes" -lt "$NPM_INSTALL_MIN_INODES" ]; then
    err "应用盘可用 inode 少于 $NPM_INSTALL_MIN_INODES，拒绝执行 npm ci"
    return 1
  fi
}

run_npm_install() {
  local -a install_command=(
    npm ci
    --omit=dev
    --no-audit
    --no-fund
    --prefer-offline
    "--fetch-timeout=$NPM_FETCH_TIMEOUT_MS"
    "--fetch-retries=$NPM_FETCH_RETRIES"
  )

  for required_command in npm ionice nice timeout; do
    command -v "$required_command" >/dev/null 2>&1 || {
      err "服务器缺少 $required_command，拒绝无资源保护地执行 npm ci"
      return 1
    }
  done

  install_command=(ionice -c2 -n7 "${install_command[@]}")
  install_command=(nice -n 10 "${install_command[@]}")
  install_command=(timeout --signal=TERM --kill-after=30s "${NPM_INSTALL_TIMEOUT_SECONDS}s" "${install_command[@]}")

  (
    cd "$STAGE_DIR"
    NODE_OPTIONS="--max-old-space-size=$NPM_INSTALL_MAX_OLD_SPACE_MB" \
      npm_config_jobs=1 \
      "${install_command[@]}"
  )
}

prune_successful_backups() {
  local -a dist_backups=()
  local -a node_backups=()
  local i

  mapfile -t dist_backups < <(ls -td "$BACKUP_DIR"/dist.rollback.* 2>/dev/null || true)
  for ((i = 1; i < ${#dist_backups[@]}; i++)); do
    safe_remove_tree "${dist_backups[$i]}" || warn "旧 dist 备份清理失败：${dist_backups[$i]}"
  done

  mapfile -t node_backups < <(ls -td "$BACKUP_DIR"/node_modules.rollback.* 2>/dev/null || true)
  for ((i = 1; i < ${#node_backups[@]}; i++)); do
    safe_remove_tree "${node_backups[$i]}" || warn "旧 node_modules 备份清理失败：${node_backups[$i]}"
  done
}

if [ "$CHECK_DATABASE_ONLY" -eq 1 ]; then
  cd "$APP_DIR"
  [ -f ".env" ] || { err ".env 不存在，请链接或复制认账平台环境文件"; exit 1; }
  if ! check_database_readiness "$APP_DIR"; then
    exit 1
  fi
  exit 0
fi

trap 'handle_failure $? $LINENO' ERR
trap 'handle_failure 130 $LINENO' INT TERM HUP
trap cleanup_stage EXIT

info "Step 1/7: 检查发布包与服务器环境..."
cd "$APP_DIR"
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then
  APP_EXISTS=1
  PM2_PID="$(pm2 pid "$PM2_NAME" 2>/dev/null || true)"
  if [[ "$PM2_PID" =~ ^[1-9][0-9]*$ ]]; then APP_WAS_ONLINE=1; fi
fi
[ -f "$TAR_FILE" ] || { err "未找到 $TAR_FILE"; false; }
[ -f ".env" ] || { err ".env 不存在，请链接或复制认账平台环境文件"; false; }

ARCHIVE_CONTENTS="$(tar --warning=no-unknown-keyword -tzf "$TAR_FILE")"
if grep -Eq '(^/|(^|/)\.\.(/|$))' <<<"$ARCHIVE_CONTENTS"; then
  err "部署包包含不安全路径"
  false
fi
if grep -Eq '(^|/)(\.env([^/]+)?|node_modules|\.git|releases|uploads)(/|$)|(^|/)\._[^/]*$' <<<"$ARCHIVE_CONTENTS"; then
  err "部署包包含禁止文件或目录"
  false
fi
grep -Eq '(^|/)dist/ticketBoot\.js$' <<<"$ARCHIVE_CONTENTS" || { err "部署包缺少 dist/ticketBoot.js"; false; }
grep -Eq '(^|/)dist/public/index\.html$' <<<"$ARCHIVE_CONTENTS" || { err "部署包缺少 dist/public/index.html"; false; }
grep -Eq '(^|/)dist/public/assets/[^/]+$' <<<"$ARCHIVE_CONTENTS" || { err "部署包缺少前端资源"; false; }
ok "发布包与服务器环境检查通过"

info "Step 2/7: 解压并校验预构建产物..."
mkdir -p "$BACKUP_DIR" "$STAGE_DIR"
tar --warning=no-unknown-keyword -xzf "$TAR_FILE" -C "$STAGE_DIR"
find "$STAGE_DIR" -name '._*' -type f -delete 2>/dev/null || true
[ -s "$STAGE_DIR/dist/ticketBoot.js" ] || { err "ticketBoot.js 为空或不存在"; false; }
[ -s "$STAGE_DIR/dist/public/index.html" ] || { err "index.html 为空或不存在"; false; }
find "$STAGE_DIR/dist/public/assets" -maxdepth 1 -type f -size +0c -print -quit | grep -q . || {
  err "前端资源为空或不存在"
  false
}
[ -s "$STAGE_DIR/package.json" ] || { err "package.json 不存在"; false; }
[ -s "$STAGE_DIR/package-lock.json" ] || { err "package-lock.json 不存在"; false; }
ARCHIVE_BASENAME="$(basename "$TAR_FILE")"
if [[ "$ARCHIVE_BASENAME" =~ ^ticket-platform-v([0-9]+\.[0-9]+\.[0-9]+)-local\.tar\.gz$ ]]; then
  EXPECTED_VERSION="${BASH_REMATCH[1]}"
else
  err "发布包文件名不符合 ticket-platform-vX.Y.Z-local.tar.gz：$ARCHIVE_BASENAME"
  false
fi
STAGED_PACKAGE_VERSION="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version' "$STAGE_DIR/package.json")"
STAGED_LOCK_VERSION="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version' "$STAGE_DIR/package-lock.json")"
STAGED_ROOT_LOCK_VERSION="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).packages[""].version' "$STAGE_DIR/package-lock.json")"
if [ "$STAGED_PACKAGE_VERSION" != "$EXPECTED_VERSION" ] \
  || [ "$STAGED_LOCK_VERSION" != "$EXPECTED_VERSION" ] \
  || [ "$STAGED_ROOT_LOCK_VERSION" != "$EXPECTED_VERSION" ]; then
  err "发布包文件名与 package.json/package-lock.json 版本不一致"
  false
fi
if [ -s "$STAGE_DIR/scripts/runtime-lock-fingerprint.mjs" ]; then
  FINGERPRINT_SCRIPT="$STAGE_DIR/scripts/runtime-lock-fingerprint.mjs"
elif [ -s "$APP_DIR/scripts/runtime-lock-fingerprint.mjs" ]; then
  FINGERPRINT_SCRIPT="$APP_DIR/scripts/runtime-lock-fingerprint.mjs"
  warn "目标发布包未包含生产依赖指纹脚本，使用当前应用中的脚本兼容旧版本回退"
else
  err "生产依赖指纹脚本不存在"
  false
fi
node --check "$STAGE_DIR/dist/ticketBoot.js"
ok "预构建产物完整，版本 v$EXPECTED_VERSION-local"

info "Step 3/7: 检查运行依赖..."
for config_pair in \
  "NPM_INSTALL_MIN_MEMORY_MB:$NPM_INSTALL_MIN_MEMORY_MB" \
  "NPM_INSTALL_MIN_DISK_MB:$NPM_INSTALL_MIN_DISK_MB" \
  "NPM_INSTALL_MIN_INODES:$NPM_INSTALL_MIN_INODES" \
  "NPM_INSTALL_TIMEOUT_SECONDS:$NPM_INSTALL_TIMEOUT_SECONDS" \
  "NPM_INSTALL_MAX_OLD_SPACE_MB:$NPM_INSTALL_MAX_OLD_SPACE_MB" \
  "NPM_FETCH_TIMEOUT_MS:$NPM_FETCH_TIMEOUT_MS" \
  "NPM_FETCH_RETRIES:$NPM_FETCH_RETRIES"; do
  require_positive_integer "${config_pair%%:*}" "${config_pair#*:}"
done

OLD_RUNTIME_FINGERPRINT=""
if [ -f "$APP_DIR/package-lock.json" ]; then
  OLD_RUNTIME_FINGERPRINT="$(node "$FINGERPRINT_SCRIPT" "$APP_DIR/package-lock.json")"
fi
NEW_RUNTIME_FINGERPRINT="$(node "$FINGERPRINT_SCRIPT" "$STAGE_DIR/package-lock.json")"
NEED_INSTALL=0
INSTALL_REASON=""
if [ "${FORCE_NPM_INSTALL:-0}" = "1" ]; then
  NEED_INSTALL=1
  INSTALL_REASON="FORCE_NPM_INSTALL=1"
elif [ ! -d "$APP_DIR/node_modules" ]; then
  NEED_INSTALL=1
  INSTALL_REASON="服务器缺少 node_modules"
elif [ "$OLD_RUNTIME_FINGERPRINT" != "$NEW_RUNTIME_FINGERPRINT" ]; then
  NEED_INSTALL=1
  INSTALL_REASON="生产依赖指纹发生变化"
fi

if [ "$NEED_INSTALL" -eq 1 ]; then
  info "需要安装生产依赖：$INSTALL_REASON"
  check_install_resources
  run_npm_install
  check_runtime_dependencies "$STAGE_DIR"
else
  info "生产依赖未变化，复用现有 node_modules"
  check_runtime_dependencies "$STAGE_DIR"
fi
ln -s "$APP_DIR/.env" "$STAGE_DIR/.env"
check_database_readiness "$STAGE_DIR" "$EXPECTED_VERSION"
ok "运行依赖与数据库检查通过"

info "Step 4/7: 更新源码并切换运行产物..."
tar --warning=no-unknown-keyword \
  --exclude='./dist' \
  --exclude='./.env' \
  --exclude='./.env.*' \
  --exclude='./node_modules' \
  --exclude='./backups' \
  --exclude='./logs' \
  --exclude='./releases' \
  -xzf "$TAR_FILE" -C "$APP_DIR" --overwrite

DEPLOYED_PACKAGE_VERSION="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version' "$APP_DIR/package.json")"
[ "$DEPLOYED_PACKAGE_VERSION" = "$EXPECTED_VERSION" ] || {
  err "正式目录 package.json 版本与发布包不一致"
  false
}

if [ "$APP_EXISTS" -eq 1 ]; then
  pm2 stop "$PM2_NAME" >/dev/null
  APP_STOPPED_BY_SCRIPT=1
fi
if [ -e "$APP_DIR/dist" ]; then mv "$APP_DIR/dist" "$ROLLBACK_DIST"; fi
RUNTIME_SWITCH_STARTED=1

if [ "$NEED_INSTALL" -eq 1 ]; then
  if [ -e "$APP_DIR/node_modules" ]; then mv "$APP_DIR/node_modules" "$ROLLBACK_NODE_MODULES"; fi
  NODE_MODULES_SWITCH_STARTED=1
  mv "$STAGE_DIR/node_modules" "$APP_DIR/node_modules"
fi

mv "$STAGE_DIR/dist" "$APP_DIR/dist"
[ -s "$APP_DIR/dist/ticketBoot.js" ] || { err "切换后的 ticketBoot.js 不完整"; false; }
[ -s "$APP_DIR/dist/public/index.html" ] || { err "切换后的 index.html 不完整"; false; }
ok "运行产物切换完成，回滚点：$ROLLBACK_DIST"

info "Step 5/7: 启动票据平台..."
if [ "$APP_EXISTS" -eq 1 ]; then
  NODE_ENV=production PORT="$APP_PORT" pm2 restart "$PM2_NAME" --update-env >/dev/null
else
  NODE_ENV=production PORT="$APP_PORT" pm2 start "$APP_DIR/dist/ticketBoot.js" --name "$PM2_NAME" --cwd "$APP_DIR" --update-env >/dev/null
  APP_STARTED_BY_SCRIPT=1
fi

info "Step 6/7: 执行健康检查..."
HTTP_OK=0
HEALTH_HTML="$STAGE_DIR/.health-index.html"
for _ in 1 2 3 4 5 6 7 8; do
  if curl -fsS -H 'Accept: text/html' --max-time 5 "http://127.0.0.1:$APP_PORT/" -o "$HEALTH_HTML" && grep -qi '<!doctype\|<html' "$HEALTH_HTML"; then
    HTTP_OK=1
    break
  fi
  sleep 1
done
[ "$HTTP_OK" -eq 1 ] || { err "HTML 健康检查失败"; false; }

ENTRY_ASSET="$(sed -nE 's#.*src="([^"]+\.js)".*#\1#p' "$APP_DIR/dist/public/index.html" | head -1)"
[ -n "$ENTRY_ASSET" ] || { err "无法识别入口脚本"; false; }
[[ "$ENTRY_ASSET" =~ ^/assets/[^/]+\.js$ ]] || { err "入口脚本路径不安全：$ENTRY_ASSET"; false; }
LOCAL_ENTRY_ASSET="$APP_DIR/dist/public$ENTRY_ASSET"
[ -s "$LOCAL_ENTRY_ASSET" ] || { err "正式目录入口脚本不存在"; false; }
curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT$ENTRY_ASSET" -o "$STAGE_DIR/.health-entry.js"
cmp -s "$LOCAL_ENTRY_ASSET" "$STAGE_DIR/.health-entry.js" || {
  err "线上入口脚本与 v$EXPECTED_VERSION-local 发布产物不一致"
  false
}
curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D" -o "$STAGE_DIR/.health-auth.json"
[ -s "$STAGE_DIR/.health-auth.json" ] || { err "认证接口响应为空"; false; }
ok "页面、入口资源、版本 v$EXPECTED_VERSION-local 和认证接口检查通过"

info "Step 7/7: 保存 PM2 状态并清理旧备份..."
pm2 save >/dev/null
DEPLOY_SUCCEEDED=1
prune_successful_backups
pm2 status

echo ""
echo "票据平台部署完成"
echo "  访问: http://$ACCESS_HOST:$APP_PORT/"
echo "  日志: pm2 logs $PM2_NAME"
echo "  回滚: $ROLLBACK_DIST"
