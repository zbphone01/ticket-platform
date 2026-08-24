# v0.1.27-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.27-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.27-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.27-local.md`
- 部署说明：`docs/DEPLOY_v0.1.27-local.md`
- 迁移脚本：`migrate-v0.1.27-refund-review-workflow.sql`
- 迁移执行器：`scripts/migrate-v0.1.27.mjs`
- 升级范围：仅适用于已部署 `v0.1.26-local` 且 v0.1.26 四张批量退款表完整的服务器；跨版本升级必须先按对应历史部署文档逐版处理。
- 迁移状态：发布时本地仅完成执行器和 SQL 自动测试；测试服务器1按本文档执行备份、迁移和回读，测试服务器2尚未迁移、未部署。
- 数据处理：迁移执行前必须停止票据应用，确认没有排队、运行、等待重试或遗留待确认的退款任务，并使用 `mysqldump` 备份四张退款表。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退边界：迁移中的 DDL 自动提交。v0.1.26 代码不得连接 v0.1.27 数据库结构；部署失败优先保持 PM2 停止并重新部署同一 v0.1.27 包。只有确认迁移后没有新写入时，才能停服后由备份恢复四表并回退代码。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.27-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.27-local.sh
test -x releases/deploy-update-optimized-v0.1.27-local.sh
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.27-local.md
test -s docs/DEPLOY_v0.1.27-local.md
node --check scripts/migrate-v0.1.27.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.27-local.tar.gz 0.1.27 \
  migrate-v0.1.27-refund-review-workflow.sql \
  scripts/migrate-v0.1.27.mjs
bash -n releases/deploy-update-optimized-v0.1.27-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.27-local.sh
cmp -s migrate-v0.1.27-refund-review-workflow.sql \
  <(tar -xOf releases/ticket-platform-v0.1.27-local.tar.gz migrate-v0.1.27-refund-review-workflow.sql)
cmp -s scripts/migrate-v0.1.27.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.27-local.tar.gz scripts/migrate-v0.1.27.mjs)

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.27-local.tar.gz \
  releases/deploy-update-optimized-v0.1.27-local.sh \
  migrate-v0.1.27-refund-review-workflow.sql \
  docs/VERSION_SNAPSHOT_v0.1.27-local.md \
  docs/DEPLOY_v0.1.27-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
scp -i "$TEST_SERVER1_KEY" \
  scripts/migrate-v0.1.27.mjs \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/scripts/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.26"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.27-local.tar.gz
test -s deploy-update-optimized-v0.1.27-local.sh
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
test -s VERSION_SNAPSHOT_v0.1.27-local.md
test -s DEPLOY_v0.1.27-local.md
bash -n deploy-update-optimized-v0.1.27-local.sh
node --check scripts/migrate-v0.1.27.mjs
command -v node
command -v npm
command -v pm2
command -v mysqldump
command -v gzip
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。数据库迁移必须在旧应用停止后执行；部署脚本检测到应用在本轮部署前已停止时，失败回滚后也保持停止，避免旧代码连接新结构。

### 3. 数据库检查和迁移（仅针对上个版本）

先用当前版本独立部署脚本识别 v0.1.26 待迁移、v0.1.27 已迁移或异常混合结构：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.27-local.sh
./deploy-update-optimized-v0.1.27-local.sh --check-database
```

- 若明确显示“v0.1.27 退款审核迁移已完成”，可跳过下面的停服、备份和迁移命令。
- 若显示退款审核结构为 `legacy` 并提示执行 v0.1.27 迁移，执行下列命令。备份连接信息只写入临时 `600` 权限配置，命令和日志不显示密码：

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
pm2 status
node scripts/migrate-v0.1.27.mjs --check

REFUND_BACKUP_DIR="/home/ubuntu/ticket-platform/backups/refund-v0.1.27"
REFUND_BACKUP_FILE="$REFUND_BACKUP_DIR/refund-tables-before-v0.1.27-$(date +%Y%m%d_%H%M%S).sql.gz"
REFUND_BACKUP_CNF="$(mktemp /tmp/ticket-refund-backup.XXXXXX.cnf)"
mkdir -p "$REFUND_BACKUP_DIR"
chmod 700 "$REFUND_BACKUP_DIR"
chmod 600 "$REFUND_BACKUP_CNF"
REFUND_BACKUP_CNF="$REFUND_BACKUP_CNF" node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";
const url = new URL(parse(readFileSync(".env")).DATABASE_URL.replace(/^mysql2:/, "mysql:"));
const quote = value => JSON.stringify(decodeURIComponent(value || ""));
writeFileSync(process.env.REFUND_BACKUP_CNF, `[client]\nuser=${quote(url.username)}\npassword=${quote(url.password)}\nhost=${quote(url.hostname)}\nport=${url.port || "3306"}\n`, { mode: 0o600 });
NODE
mysqldump --defaults-extra-file="$REFUND_BACKUP_CNF" \
  --single-transaction --skip-lock-tables --no-tablespaces \
  finance_recon \
  invoice_refund_tasks invoice_refund_results invoice_refund_orders invoice_refund_task_operations \
  | gzip -c > "$REFUND_BACKUP_FILE"
rm -f -- "$REFUND_BACKUP_CNF"
test -s "$REFUND_BACKUP_FILE"
gzip -t "$REFUND_BACKUP_FILE"
sha256sum "$REFUND_BACKUP_FILE"
node scripts/migrate-v0.1.27.mjs --migrate
node scripts/migrate-v0.1.27.mjs --check
```

最后一次检查必须显示 `状态=current`、活动队列 `0`、待确认任务 `0` 且退款审核结构已完成。如显示 `partial`、存在活动任务或待确认任务，不要手工补字段、重跑 SQL、启动 v0.1.26 或执行 `drizzle schema push`；保留当前数据库、PM2 停止状态和备份文件后排查。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.27-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.27-local.tar.gz \
  2>&1 | tee deploy-v0.1.27-local.log
pm2 save
grep -q '"version": "0.1.27"' package.json
grep -q '票据管理系统 v0.1.27-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.27.mjs --check
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用普通登录账号提交多个订单号，确认弹窗等待接口返回后出现确认按钮，返回列表立即显示排队任务。确认订单号每行一条、最多 3 条及全部弹窗；有匹配直接待审并显示已开票数，无匹配显示“无需红冲”。使用财务账号验证逐票“驳回 / 审核通过”和全部处理后“已完成”。

如代码部署失败，不得启动 v0.1.26；先确认 PM2 仍停止和 v0.1.27 数据库结构完整，然后使用同一发布包重试：

```bash
cd /home/ubuntu/ticket-platform
node scripts/migrate-v0.1.27.mjs --check
pm2 stop ticket-platform || true
./deploy-update-optimized-v0.1.27-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.27-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

只有迁移后尚未启动 v0.1.27、没有新数据写入且必须回退 v0.1.26 时，才由数据库管理员在 PM2 停止状态下核对备份 SHA-256 后恢复四表；恢复会覆盖现表，不在本文档自动执行。

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.27-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.27-local.sh
test -x releases/deploy-update-optimized-v0.1.27-local.sh
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.27-local.md
test -s docs/DEPLOY_v0.1.27-local.md
node --check scripts/migrate-v0.1.27.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.27-local.tar.gz 0.1.27 \
  migrate-v0.1.27-refund-review-workflow.sql \
  scripts/migrate-v0.1.27.mjs
bash -n releases/deploy-update-optimized-v0.1.27-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.27-local.sh
cmp -s migrate-v0.1.27-refund-review-workflow.sql \
  <(tar -xOf releases/ticket-platform-v0.1.27-local.tar.gz migrate-v0.1.27-refund-review-workflow.sql)
cmp -s scripts/migrate-v0.1.27.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.27-local.tar.gz scripts/migrate-v0.1.27.mjs)

scp \
  releases/ticket-platform-v0.1.27-local.tar.gz \
  releases/deploy-update-optimized-v0.1.27-local.sh \
  migrate-v0.1.27-refund-review-workflow.sql \
  docs/VERSION_SNAPSHOT_v0.1.27-local.md \
  docs/DEPLOY_v0.1.27-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
scp \
  scripts/migrate-v0.1.27.mjs \
  administrator@10.122.22.34:/home/administrator/ticket-platform/scripts/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.26"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.27-local.tar.gz
test -s deploy-update-optimized-v0.1.27-local.sh
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
test -s VERSION_SNAPSHOT_v0.1.27-local.md
test -s DEPLOY_v0.1.27-local.md
bash -n deploy-update-optimized-v0.1.27-local.sh
node --check scripts/migrate-v0.1.27.mjs
command -v node
command -v npm
command -v pm2
command -v mysqldump
command -v gzip
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。数据库迁移必须在旧应用停止后执行；部署脚本检测到应用在本轮部署前已停止时，失败回滚后也保持停止。

### 3. 数据库检查和迁移（仅针对上个版本）

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.27-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.27-local.sh --check-database
```

若显示待执行 v0.1.27 迁移，停止应用，先检查迁移门禁，然后使用 `.env` 生成临时密码配置并备份四表：

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
pm2 status
node scripts/migrate-v0.1.27.mjs --check

REFUND_BACKUP_DIR="/home/administrator/ticket-platform/backups/refund-v0.1.27"
REFUND_BACKUP_FILE="$REFUND_BACKUP_DIR/refund-tables-before-v0.1.27-$(date +%Y%m%d_%H%M%S).sql.gz"
REFUND_BACKUP_CNF="$(mktemp /tmp/ticket-refund-backup.XXXXXX.cnf)"
mkdir -p "$REFUND_BACKUP_DIR"
chmod 700 "$REFUND_BACKUP_DIR"
chmod 600 "$REFUND_BACKUP_CNF"
REFUND_BACKUP_CNF="$REFUND_BACKUP_CNF" node --input-type=module <<'NODE'
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "dotenv";
const url = new URL(parse(readFileSync(".env")).DATABASE_URL.replace(/^mysql2:/, "mysql:"));
const quote = value => JSON.stringify(decodeURIComponent(value || ""));
writeFileSync(process.env.REFUND_BACKUP_CNF, `[client]\nuser=${quote(url.username)}\npassword=${quote(url.password)}\nhost=${quote(url.hostname)}\nport=${url.port || "3306"}\n`, { mode: 0o600 });
NODE
mysqldump --defaults-extra-file="$REFUND_BACKUP_CNF" \
  --single-transaction --skip-lock-tables --no-tablespaces \
  finance_recon \
  invoice_refund_tasks invoice_refund_results invoice_refund_orders invoice_refund_task_operations \
  | gzip -c > "$REFUND_BACKUP_FILE"
rm -f -- "$REFUND_BACKUP_CNF"
test -s "$REFUND_BACKUP_FILE"
gzip -t "$REFUND_BACKUP_FILE"
sha256sum "$REFUND_BACKUP_FILE"
node scripts/migrate-v0.1.27.mjs --migrate
node scripts/migrate-v0.1.27.mjs --check
```

最后检查必须显示 `状态=current`、活动队列 `0`和待确认任务 `0`。若已明确显示 v0.1.27 迁移完成，不重复停服、备份或执行 SQL。如为 `partial` 或存在活动/待确认任务，保持 PM2 停止并排查，不要手工修改结构。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.27-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.27-local.tar.gz \
  2>&1 | tee deploy-v0.1.27-local.log
pm2 save
grep -q '"version": "0.1.27"' package.json
grep -q '票据管理系统 v0.1.27-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.27.mjs --check
test -s migrate-v0.1.27-refund-review-workflow.sql
test -s scripts/migrate-v0.1.27.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用普通账号验证提交弹窗、列表立即显示排队任务、订单号 3 条摘要与全量弹窗、“无需红冲 / 待审核 / 已完成”收敛；使用财务账号验证逐票驳回和审核通过。

如部署失败，保持 PM2 停止，检查 v0.1.27 结构后重试同一包：

```bash
cd /home/administrator/ticket-platform
node scripts/migrate-v0.1.27.mjs --check
pm2 stop ticket-platform || true
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.27-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.27-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

仅在迁移后无新写入时，才允许由数据库管理员在 PM2 停止状态下核对 SHA-256 并从备份恢复四表，然后回退 v0.1.26 代码；不在本文档自动覆盖现表。
