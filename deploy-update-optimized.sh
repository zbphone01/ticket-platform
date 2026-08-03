#!/bin/bash

set -Eeuo pipefail

APP_DIR="${APP_DIR:-/home/ubuntu/ticket-platform}"
PM2_NAME="${PM2_NAME:-ticket-platform}"
APP_PORT="${APP_PORT:-3002}"
ACCESS_HOST="${ACCESS_HOST:-82.156.247.16}"
TAR_INPUT="${1:-ticket-platform-v0.1.10-local.tar.gz}"
NPM_INSTALL_MIN_MEMORY_MB="${NPM_INSTALL_MIN_MEMORY_MB:-512}"
NPM_INSTALL_MIN_DISK_MB="${NPM_INSTALL_MIN_DISK_MB:-1024}"
NPM_INSTALL_MIN_INODES="${NPM_INSTALL_MIN_INODES:-10000}"
NPM_INSTALL_TIMEOUT_SECONDS="${NPM_INSTALL_TIMEOUT_SECONDS:-900}"
NPM_INSTALL_MAX_OLD_SPACE_MB="${NPM_INSTALL_MAX_OLD_SPACE_MB:-384}"
NPM_FETCH_TIMEOUT_MS="${NPM_FETCH_TIMEOUT_MS:-60000}"
NPM_FETCH_RETRIES="${NPM_FETCH_RETRIES:-2}"

if [[ "$TAR_INPUT" = /* ]]; then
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
  cleanup_stage
  exit "$exit_code"
}

trap 'handle_failure $? $LINENO' ERR
trap 'handle_failure 130 $LINENO' INT TERM HUP
trap cleanup_stage EXIT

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
ok "预构建产物完整"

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
ok "运行依赖检查通过"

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

if [ "$APP_EXISTS" -eq 1 ]; then
  pm2 stop "$PM2_NAME"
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
  NODE_ENV=production PORT="$APP_PORT" pm2 restart "$PM2_NAME" --update-env
else
  NODE_ENV=production PORT="$APP_PORT" pm2 start "$APP_DIR/dist/ticketBoot.js" --name "$PM2_NAME" --cwd "$APP_DIR" --update-env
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
curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT$ENTRY_ASSET" -o "$STAGE_DIR/.health-entry.js"
curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D" -o "$STAGE_DIR/.health-auth.json"
ok "页面、入口资源和认证接口检查通过"

info "Step 7/7: 保存 PM2 状态并清理旧备份..."
pm2 save
DEPLOY_SUCCEEDED=1
prune_successful_backups
pm2 status

echo ""
echo "票据平台部署完成"
echo "  访问: http://$ACCESS_HOST:$APP_PORT/"
echo "  日志: pm2 logs $PM2_NAME"
echo "  回滚: $ROLLBACK_DIST"
