# v0.1.10-local 部署说明

## 文件、适用范围与迁移状态

- `releases/ticket-platform-v0.1.10-local.tar.gz`：包含预构建 `dist/` 和生产依赖指纹工具的票据平台发布包。
- `releases/deploy-update-optimized-v0.1.10-local.sh`：服务器直接执行的独立版本化部署脚本。
- `migrate-v0.1.10-order-description-field.sql`：应用切换前必须执行的订单认账字段名快照迁移。
- `migrate-v0.1.10-drop-legacy-order-index.sql`：认账 v10.68 与票据 v0.1.10 均部署后的条件式旧索引清理迁移。
- `docs/VERSION_SNAPSHOT_v0.1.10-local.md`：本版本实际发布内容、验证结果和回滚风险。
- `docs/DEPLOY_v0.1.10-local.md`：本部署说明。

本说明适用于已经部署票据 `v0.1.9-local`、认账 `v10.67-local`，且票据 v0.1.7、v0.1.8 既有迁移均已完成的环境。本版本不新增 npm 依赖和环境变量。

部署固定分为两个数据库阶段：

1. 切换票据应用前执行 `migrate-v0.1.10-order-description-field.sql`。v0.1.10 代码会直接读取新增列，不能跳过。
2. 票据 v0.1.10 部署并验证后，只有认账 v10.68 也已部署、两端代码均不再引用旧表、新投影任务没有活动或失败状态且旧表已备份时，才执行 `migrate-v0.1.10-drop-legacy-order-index.sql`。条件不满足时跳过清理，保留旧表不影响 v0.1.10 运行。

发布包保留全部历史迁移脚本用于新环境部署。从 v0.1.9 升级时不得重复执行 v0.1.2 至 v0.1.8 迁移。配置 `TICKET_DATABASE_URL` 不改变本版本两份迁移的目标：订单候选、分配和旧索引表都位于 `DATABASE_URL` 指向的共享库。

本次同版本重发使用优化后的部署脚本。脚本仅在生产依赖指纹变化、服务器缺少 `node_modules` 或显式设置 `FORCE_NPM_INSTALL=1` 时执行 `npm ci`；仅项目版本号或开发依赖变化不会触发重装，复用依赖后仍会导入全部外置服务端模块完成校验。

确需安装时，服务器必须提供 `npm`、`ionice`、`nice`、`timeout`，并默认至少有 512 MB 可用内存、1024 MB 应用盘空间和 10000 个可用 inode。安装采用 384 MB Node 堆上限、npm 单任务、低 CPU/磁盘 I/O 优先级、60000 毫秒下载超时、2 次下载重试和 900 秒总超时。只有确认同机 MySQL、认账平台和 PM2 进程安全时，才能临时覆盖保护阈值。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.10-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.10-local.sh
test -x releases/deploy-update-optimized-v0.1.10-local.sh
test -s migrate-v0.1.10-order-description-field.sql
test -s migrate-v0.1.10-drop-legacy-order-index.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.10-local.tar.gz \
  0.1.10 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql \
  migrate-v0.1.10-order-description-field.sql \
  migrate-v0.1.10-drop-legacy-order-index.sql
bash -n releases/deploy-update-optimized-v0.1.10-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.10-local.sh
```

### 2. 准备目录、检查安装保护命令并上传四个文件

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform/backups
test -f /home/ubuntu/finance-platform/.env
command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
mysql --version
mysqldump --version
free -m
df -Pm /home/ubuntu/ticket-platform
df -Pi /home/ubuntu/ticket-platform
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.10-local.tar.gz \
  releases/deploy-update-optimized-v0.1.10-local.sh \
  migrate-v0.1.10-order-description-field.sql \
  migrate-v0.1.10-drop-legacy-order-index.sql \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 3. 登录服务器并检查环境

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/ubuntu/finance-platform/.env .env
fi
test -f .env
readlink -f .env
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env | sed 's/=.*/=<已配置>/'
test -s ticket-platform-v0.1.10-local.tar.gz
test -s deploy-update-optimized-v0.1.10-local.sh
test -s migrate-v0.1.10-order-description-field.sql
test -s migrate-v0.1.10-drop-legacy-order-index.sql
bash -n deploy-update-optimized-v0.1.10-local.sh
command -v timeout
command -v nice
command -v ionice
pm2 status

if [ -d node_modules ]; then
  node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('superjson'), import('zod')])"
else
  echo 'node_modules 不存在，本次部署将执行资源预检和 npm ci'
fi
```

确认 `.env` 指向 `/home/ubuntu/finance-platform/.env`，`DATABASE_URL`、`APP_SECRET` 已配置；`TICKET_DATABASE_URL` 有无配置均不需要为本版本调整。

### 4. 检查数据库并执行必需字段迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_identifiers',
    'invoice_order_index_jobs',
    'invoice_recognized_projection_jobs'
  )
ORDER BY table_name;

SELECT table_name, column_name, column_type, is_nullable
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name'
ORDER BY table_name;

SELECT status, COUNT(*) AS job_count
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE imt.status IN ('queued','running','retry_wait')
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon \
  < /home/ubuntu/ticket-platform/migrate-v0.1.10-order-description-field.sql

DESCRIPTION_COLUMN_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name';
")"
test "$DESCRIPTION_COLUMN_COUNT" = "2"

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name, column_name, column_type, is_nullable
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name'
ORDER BY table_name;

SELECT COUNT(*) AS candidates_with_field_name
FROM invoice_order_candidates
WHERE description_field_name IS NOT NULL
  AND TRIM(description_field_name) <> '';
SQL
```

确认两张业务表都出现可空 `varchar(100)` 列后才能切换应用。迁移可重复执行；历史规则条件已重建的候选允许保持 NULL，由 v0.1.10 详情接口按原始字段唯一值只读还原。

### 5. 部署票据 v0.1.10 应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.10-local.sh
DEPLOY_LOG=/home/ubuntu/ticket-platform/backups/deploy-v0.1.10-local.log
set -o pipefail
./deploy-update-optimized-v0.1.10-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.10-local.tar.gz \
  2>&1 | tee "$DEPLOY_LOG"
grep -Eq '生产依赖未变化，复用现有 node_modules|需要安装生产依赖' "$DEPLOY_LOG"
```

同版本优化重发且服务器依赖完整时应命中“生产依赖未变化”分支。若日志显示需要安装，必须同时确认触发原因、资源预检数值和 `npm ci` 成功结果；不要通过降低阈值绕过资源不足。

### 6. 验证应用与业务页面

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
grep -q '"version": "0.1.10"' package.json
grep -q 'v0.1.10-local' /home/ubuntu/ticket-platform/docs/ticket-platform-SKILL.md
test -s scripts/runtime-lock-fingerprint.mjs
node scripts/runtime-lock-fingerprint.mjs package-lock.json
node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('superjson'), import('zod')])"
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT status, COUNT(*) AS job_count, SUM(system_error_count) AS system_errors
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count,
       SUM(imt.system_error_count) AS system_errors
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

登录后打开一条订单“待确认”记录，确认标题为“订单明细确认”，候选来源显示实际规则名称，原“摘要”位置按真实来源显示“备注”“商品名称”或安全回退“认账关键字”。确认并进入审核页，检查订单明细按“字段名：值”展示。再提交一条订单申请，确认候选与分配记录会写入 `description_field_name`，日志没有缺列、缺表、投影协调或连续系统重试错误。

### 7. 条件满足时清理旧订单索引

如果认账 v10.68 尚未部署，或新投影存在活动/失败任务，跳过本节并保留两张旧表。票据 v0.1.10 已经可以在旧表保留时正常运行。

```bash
cd /home/ubuntu/ticket-platform
grep -q 'v10.68-local' /home/ubuntu/finance-platform/README.md
grep -q 'v0.1.10-local' /home/ubuntu/ticket-platform/README.md

if grep -R -n -E 'invoice_order_index_jobs|invoice_order_identifiers' \
  /home/ubuntu/finance-platform/api \
  /home/ubuntu/finance-platform/db \
  /home/ubuntu/ticket-platform/api \
  /home/ubuntu/ticket-platform/db; then
  echo '仍有应用代码引用旧订单索引表，禁止清理' >&2
  exit 1
fi

PROJECTION_BLOCKER_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM invoice_recognized_projection_jobs
WHERE status IN ('queued','running','retry_wait','failed');
")"
test "$PROJECTION_BLOCKER_COUNT" = "0"

LEGACY_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
test "$LEGACY_TABLE_COUNT" = "2"

set -o pipefail
mysqldump --protocol=TCP -h localhost -u finance_user -p \
  --single-transaction --skip-lock-tables --no-tablespaces \
  finance_recon invoice_order_index_jobs invoice_order_identifiers \
  | gzip > /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
test -s /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
gzip -t /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon \
  < /home/ubuntu/ticket-platform/migrate-v0.1.10-drop-legacy-order-index.sql

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers')
ORDER BY table_name;

SELECT status, COUNT(*) AS job_count
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;
SQL
```

第一个查询必须返回 0 行。保留备份文件，不能在确认回退窗口结束前删除。

### 8. 回退到 v0.1.9-local

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform

LEGACY_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
if [ "$LEGACY_TABLE_COUNT" != "2" ]; then
  test -s /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
  gzip -t /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
  gzip -dc /home/ubuntu/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz \
    | mysql --protocol=TCP -h localhost -u finance_user -p finance_recon
fi

RESTORED_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
test "$RESTORED_TABLE_COUNT" = "2"

test -s ticket-platform-v0.1.9-local.tar.gz
test -s deploy-update-optimized-v0.1.10-local.sh
test -s scripts/runtime-lock-fingerprint.mjs
chmod +x deploy-update-optimized-v0.1.10-local.sh
ROLLBACK_LOG=/home/ubuntu/ticket-platform/backups/rollback-v0.1.10-to-v0.1.9.log
set -o pipefail
./deploy-update-optimized-v0.1.10-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.9-local.tar.gz \
  2>&1 | tee "$ROLLBACK_LOG"
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

`description_field_name` 两列可以保留，v0.1.9 不读取它们。若从未执行旧索引清理，回退前不需要恢复备份；如果已经清理，缺少可用备份时禁止回退 v0.1.9。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.10-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.10-local.sh
test -x releases/deploy-update-optimized-v0.1.10-local.sh
test -s migrate-v0.1.10-order-description-field.sql
test -s migrate-v0.1.10-drop-legacy-order-index.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.10-local.tar.gz \
  0.1.10 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql \
  migrate-v0.1.10-order-description-field.sql \
  migrate-v0.1.10-drop-legacy-order-index.sql
bash -n releases/deploy-update-optimized-v0.1.10-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.10-local.sh
```

### 2. 准备目录、检查安装保护命令并上传四个文件

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform/backups
test -f /home/administrator/finance-platform/.env
command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
mysql --version
mysqldump --version
free -m
df -Pm /home/administrator/ticket-platform
df -Pi /home/administrator/ticket-platform
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.10-local.tar.gz \
  releases/deploy-update-optimized-v0.1.10-local.sh \
  migrate-v0.1.10-order-description-field.sql \
  migrate-v0.1.10-drop-legacy-order-index.sql \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 3. 登录服务器并检查环境

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/administrator/finance-platform/.env .env
fi
test -f .env
readlink -f .env
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env | sed 's/=.*/=<已配置>/'
test -s ticket-platform-v0.1.10-local.tar.gz
test -s deploy-update-optimized-v0.1.10-local.sh
test -s migrate-v0.1.10-order-description-field.sql
test -s migrate-v0.1.10-drop-legacy-order-index.sql
bash -n deploy-update-optimized-v0.1.10-local.sh
command -v timeout
command -v nice
command -v ionice
pm2 status

if [ -d node_modules ]; then
  node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('superjson'), import('zod')])"
else
  echo 'node_modules 不存在，本次部署将执行资源预检和 npm ci'
fi
```

确认 `.env` 指向 `/home/administrator/finance-platform/.env`，共享认证和数据库配置保持不变。

### 4. 检查数据库并执行必需字段迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_identifiers',
    'invoice_order_index_jobs',
    'invoice_recognized_projection_jobs'
  )
ORDER BY table_name;

SELECT table_name, column_name, column_type, is_nullable
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name'
ORDER BY table_name;

SELECT status, COUNT(*) AS job_count
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE imt.status IN ('queued','running','retry_wait')
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon \
  < /home/administrator/ticket-platform/migrate-v0.1.10-order-description-field.sql

DESCRIPTION_COLUMN_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name';
")"
test "$DESCRIPTION_COLUMN_COUNT" = "2"

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name, column_name, column_type, is_nullable
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_candidates', 'invoice_order_allocations')
  AND column_name = 'description_field_name'
ORDER BY table_name;

SELECT COUNT(*) AS candidates_with_field_name
FROM invoice_order_candidates
WHERE description_field_name IS NOT NULL
  AND TRIM(description_field_name) <> '';
SQL
```

确认两张业务表都出现可空 `varchar(100)` 列后才能部署应用；未能关联现行规则条件的历史记录保持 NULL 是允许状态。

### 5. 部署票据 v0.1.10 应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.10-local.sh
DEPLOY_LOG=/home/administrator/ticket-platform/backups/deploy-v0.1.10-local.log
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.10-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.10-local.tar.gz \
  2>&1 | tee "$DEPLOY_LOG"
grep -Eq '生产依赖未变化，复用现有 node_modules|需要安装生产依赖' "$DEPLOY_LOG"
```

同版本优化重发且服务器依赖完整时应复用现有 `node_modules`。如果进入安装分支，必须确认日志记录的触发原因、可用内存、磁盘、inode 和最终安装结果。

### 6. 验证应用与业务页面

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
grep -q '"version": "0.1.10"' package.json
grep -q 'v0.1.10-local' /home/administrator/ticket-platform/docs/ticket-platform-SKILL.md
test -s scripts/runtime-lock-fingerprint.mjs
node scripts/runtime-lock-fingerprint.mjs package-lock.json
node --input-type=module -e "await Promise.all([import('@hono/node-server'), import('@trpc/server'), import('hono'), import('mysql2'), import('drizzle-orm'), import('bcryptjs'), import('dotenv'), import('superjson'), import('zod')])"
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT status, COUNT(*) AS job_count, SUM(system_error_count) AS system_errors
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count,
       SUM(imt.system_error_count) AS system_errors
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

登录后打开订单待确认记录，确认标题为“订单明细确认”，候选卡片显示实际规则名称和真实认账字段名；确认后审核页显示“字段名：值”。提交一笔新订单申请并检查候选、分配字段名快照及日志，不能出现缺列、缺表或投影连续失败。

### 7. 条件满足时清理旧订单索引

认账 v10.68 未部署或新投影任务存在阻塞时必须跳过本节。

```bash
cd /home/administrator/ticket-platform
grep -q 'v10.68-local' /home/administrator/finance-platform/README.md
grep -q 'v0.1.10-local' /home/administrator/ticket-platform/README.md

if grep -R -n -E 'invoice_order_index_jobs|invoice_order_identifiers' \
  /home/administrator/finance-platform/api \
  /home/administrator/finance-platform/db \
  /home/administrator/ticket-platform/api \
  /home/administrator/ticket-platform/db; then
  echo '仍有应用代码引用旧订单索引表，禁止清理' >&2
  exit 1
fi

PROJECTION_BLOCKER_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM invoice_recognized_projection_jobs
WHERE status IN ('queued','running','retry_wait','failed');
")"
test "$PROJECTION_BLOCKER_COUNT" = "0"

LEGACY_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
test "$LEGACY_TABLE_COUNT" = "2"

set -o pipefail
mysqldump --protocol=TCP -h localhost -u finance_user -p \
  --single-transaction --skip-lock-tables --no-tablespaces \
  finance_recon invoice_order_index_jobs invoice_order_identifiers \
  | gzip > /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
test -s /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
gzip -t /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon \
  < /home/administrator/ticket-platform/migrate-v0.1.10-drop-legacy-order-index.sql

mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers')
ORDER BY table_name;

SELECT status, COUNT(*) AS job_count
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;
SQL
```

确认旧表查询返回 0 行，并保留 `/home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz`。

### 8. 回退到 v0.1.9-local

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform

LEGACY_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
if [ "$LEGACY_TABLE_COUNT" != "2" ]; then
  test -s /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
  gzip -t /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz
  gzip -dc /home/administrator/ticket-platform/backups/v0.1.10-legacy-order-index-before-drop.sql.gz \
    | mysql --protocol=TCP -h localhost -u finance_user -p finance_recon
fi

RESTORED_TABLE_COUNT="$(mysql --protocol=TCP -h localhost -u finance_user -p finance_recon -Nse "
SELECT COUNT(*)
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs','invoice_order_identifiers');
")"
test "$RESTORED_TABLE_COUNT" = "2"

test -s ticket-platform-v0.1.9-local.tar.gz
test -s deploy-update-optimized-v0.1.10-local.sh
test -s scripts/runtime-lock-fingerprint.mjs
chmod +x deploy-update-optimized-v0.1.10-local.sh
ROLLBACK_LOG=/home/administrator/ticket-platform/backups/rollback-v0.1.10-to-v0.1.9.log
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.10-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.9-local.tar.gz \
  2>&1 | tee "$ROLLBACK_LOG"
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

字段名快照列保留不影响 v0.1.9。已经删除旧索引表但没有可读备份时禁止回退。
