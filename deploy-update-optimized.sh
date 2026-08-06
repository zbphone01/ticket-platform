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
  TAR_INPUT="${1:-ticket-platform-v0.1.14-local.tar.gz}"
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
  if [ "$APP_EXISTS" -eq 1 ]; then
    NODE_ENV=production PORT="$APP_PORT" pm2 restart "$PM2_NAME" --update-env >/dev/null 2>&1 || true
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
    node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('superjson'), import('zod')])"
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
  "invoice_order_candidates",
  "invoice_order_allocations",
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

function isVersionAtLeast(version, minimum) {
  const current = version.split(".").map(Number);
  const required = minimum.split(".").map(Number);
  return required.every((value, index) => (current[index] ?? 0) === value)
    || current.some((value, index) => {
      const requiredValue = required[index] ?? 0;
      if (value === requiredValue) return false;
      return value > requiredValue
        && current.slice(0, index).every((item, itemIndex) => item === (required[itemIndex] ?? 0));
    });
}

async function inspectProjectionDatabase(mainDatabaseUrl) {
  const ticketDatabaseUrl = fileEnv.TICKET_DATABASE_URL?.trim();
  const projectionDatabaseUrl = ticketDatabaseUrl || mainDatabaseUrl;
  const variableName = ticketDatabaseUrl ? "TICKET_DATABASE_URL" : "DATABASE_URL";
  const { databaseName } = parseDatabaseUrl(projectionDatabaseUrl, variableName);
  const connection = await mysql.createConnection(projectionDatabaseUrl);
  try {
    const [tableRows] = await connection.query(
      `SELECT table_name AS tableName
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND (
           table_name = 'recognized_invoice_orders'
           OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
         )
       ORDER BY table_name`,
    );
    const [columnRows] = await connection.query(
      `SELECT table_name AS tableName, column_name AS columnName
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND (
           table_name = 'recognized_invoice_orders'
           OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$'
         )
         AND column_name IN (
           'primary_order_no', 'financial_flow_no', 'business_flow_no', 'merchant_order_no',
           'order_no', 'other_order_no_1', 'other_order_no_2'
         )`,
    );
    const columnsByTable = new Map(tableRows.map((row) => [String(row.tableName), new Set()]));
    for (const row of columnRows) {
      columnsByTable.get(String(row.tableName))?.add(String(row.columnName));
    }
    const legacyColumns = [
      "primary_order_no",
      "financial_flow_no",
      "business_flow_no",
      "merchant_order_no",
    ];
    const currentColumns = ["order_no", "other_order_no_1", "other_order_no_2"];
    let legacyCount = 0;
    let currentCount = 0;
    const invalidTables = [];
    for (const [tableName, columns] of columnsByTable) {
      const isLegacy = legacyColumns.every((column) => columns.has(column))
        && currentColumns.every((column) => !columns.has(column));
      const isCurrent = currentColumns.every((column) => columns.has(column))
        && legacyColumns.every((column) => !columns.has(column));
      if (isLegacy) legacyCount += 1;
      else if (isCurrent) currentCount += 1;
      else invalidTables.push(tableName);
    }
    return {
      databaseName,
      tableCount: tableRows.length,
      legacyCount,
      currentCount,
      invalidTables,
    };
  } finally {
    await connection.end();
  }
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
  let descriptionColumnCount = 0;
  let runningTaskCount = 0;
  let waitingTaskCount = 0;
  let failedTaskCount = 0;
  try {
    const tablePlaceholders = REQUIRED_TABLES.map(() => "?").join(", ");
    const [tableRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name IN (${tablePlaceholders})`,
      REQUIRED_TABLES,
    );
    requiredTableCount = Number(tableRows[0]?.count ?? 0);

    const [columnRows] = await connection.query(
      `SELECT COUNT(*) AS count
       FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND column_name = 'description_field_name'
         AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')`,
    );
    descriptionColumnCount = Number(columnRows[0]?.count ?? 0);

    if (requiredTableCount === REQUIRED_TABLES.length) {
      const [taskRows] = await connection.query(
        `SELECT
           SUM(status = 'running') AS runningTaskCount,
           SUM(status IN ('queued', 'retry_wait')) AS waitingTaskCount,
           SUM(status = 'failed') AS failedTaskCount
         FROM invoice_match_tasks`,
      );
      runningTaskCount = Number(taskRows[0]?.runningTaskCount ?? 0);
      waitingTaskCount = Number(taskRows[0]?.waitingTaskCount ?? 0);
      failedTaskCount = Number(taskRows[0]?.failedTaskCount ?? 0);
    }
  } finally {
    await connection.end();
  }

  const projectionStatus = await inspectProjectionDatabase(databaseUrl);

  console.log(
    `数据库检查结果：表=${requiredTableCount}/${REQUIRED_TABLES.length}，`
      + `字段=${descriptionColumnCount}/2，运行中=${runningTaskCount}，`
      + `排队或等待重试=${waitingTaskCount}，失败=${failedTaskCount}`,
  );
  console.log(
    `票据窄表检查结果：数据库=${projectionStatus.databaseName}，`
      + `表=${projectionStatus.tableCount}，旧字段=${projectionStatus.legacyCount}，`
      + `v0.1.13 字段=${projectionStatus.currentCount}，异常=${projectionStatus.invalidTables.length}`,
  );

  if (requiredTableCount !== REQUIRED_TABLES.length) {
    hardFailures.push(
      `必需业务表不完整：应为 ${REQUIRED_TABLES.length} 张，实际为 ${requiredTableCount} 张`,
    );
  }
  if (descriptionColumnCount !== 2) {
    hardFailures.push(
      `v0.1.10 字段不完整：description_field_name 应为 2 列，实际为 ${descriptionColumnCount} 列`,
    );
  }
  if (projectionStatus.tableCount === 0) {
    hardFailures.push("票据窄表数据库缺少 recognized_invoice_orders");
  }
  if (projectionStatus.invalidTables.length > 0) {
    hardFailures.push(`窄表字段状态异常：${projectionStatus.invalidTables.join("、")}`);
  }
  if (projectionStatus.legacyCount > 0 && projectionStatus.currentCount > 0) {
    hardFailures.push("窄表处于新旧字段混合状态，请完成或恢复 v0.1.13 迁移");
  }
  if (targetAppVersion) {
    const targetNeedsCurrentSchema = isVersionAtLeast(targetAppVersion, "0.1.13");
    if (targetNeedsCurrentSchema && projectionStatus.currentCount !== projectionStatus.tableCount) {
      hardFailures.push(`目标版本 v${targetAppVersion} 需要先完成 v0.1.13 窄表字段迁移`);
    }
    if (!targetNeedsCurrentSchema && projectionStatus.legacyCount !== projectionStatus.tableCount) {
      hardFailures.push(`目标版本 v${targetAppVersion} 需要先恢复 v0.1.12 旧窄表字段`);
    }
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

  if (targetAppVersion) {
    console.log(`✅ 数据库检查通过，字段结构与目标版本 v${targetAppVersion} 一致，可以继续部署。`);
  } else if (projectionStatus.legacyCount === projectionStatus.tableCount) {
    console.log("✅ 数据库前置检查通过，可以继续执行 v0.1.13 迁移；迁移完成前禁止部署代码。");
  } else {
    console.log("✅ 数据库检查通过，v0.1.13 迁移已完成，可以继续部署。");
  }
}

main().catch((error) => {
  console.error(
    `❌ 数据库连接或查询失败，禁止继续部署：${redactError(error, [
      fileEnv.DATABASE_URL,
      fileEnv.TICKET_DATABASE_URL,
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
if pm2 describe "$PM2_NAME" >/dev/null 2>&1; then APP_EXISTS=1; fi
[ -f "$TAR_FILE" ] || { err "未找到 $TAR_FILE"; false; }
[ -f ".env" ] || { err ".env 不存在，请链接或复制认账平台环境文件"; false; }

ARCHIVE_CONTENTS="$(tar --warning=no-unknown-keyword -tzf "$TAR_FILE")"
if grep -Eq '(^/|(^|/)\.\.(/|$))' <<<"$ARCHIVE_CONTENTS"; then
  err "部署包包含不安全路径"
  false
fi
if grep -Eq '(^|/)(\.env([^/]+)?|node_modules|\.git|releases)(/|$)|(^|/)\._[^/]*$' <<<"$ARCHIVE_CONTENTS"; then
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
