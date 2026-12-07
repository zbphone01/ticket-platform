# v0.1.30-local 部署说明

从 v0.1.29 升级。沿用现有端口、依赖和环境变量。按下列顺序在共享业务库备份、迁移和验证。

## 测试服务器1

### 1. 上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16 'mkdir -p /home/ubuntu/ticket-platform'
scp -i "$TEST_SERVER1_KEY" releases/ticket-platform-v0.1.30-local.tar.gz releases/deploy-update-optimized-v0.1.30-local.sh docs/VERSION_SNAPSHOT_v0.1.30-local.md docs/DEPLOY_v0.1.30-local.md ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.29
test -s ticket-platform-v0.1.29-local.tar.gz
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.30-local.sh
bash -n deploy-update-optimized-v0.1.30-local.sh
./deploy-update-optimized-v0.1.30-local.sh --check-database
```

### 3. 备份与迁移

确认 ticket-release 登录配置指向应用共享库，停止票据服务，并在维护窗口暂停财务认账写入。以下步骤用于尚未执行本版迁移的 v0.1.29。若已部分执行，根据 SHOW CREATE TABLE 及备份核对已完成步骤；预占字段和历史金额需同时核验，勿重复执行 ALTER 或覆盖已登记数据。

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
DB=$(node --env-file=.env -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
test "$DB" = finance_recon
umask 077
mkdir -p backups
backup="backups/pre-v030-$(date +%Y%m%d%H%M%S).sql"
mysqldump --login-path=ticket-release --single-transaction --no-tablespaces "$DB" invoice_requests invoice_status_events meituan_invoice_uploads meituan_invoice_summaries > "$backup"
test -s "$backup"
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE invoice_requests; SHOW CREATE TABLE meituan_invoice_summaries'
for f in migrate-invoice-request-daily-sequences.sql migrate-invoice-cannot-invoice.sql migrate-meituan-issued-invoices.sql migrate-meituan-review-reservations.sql migrate-meituan-lookup-queue.sql; do
  tar -xOf ticket-platform-v0.1.30-local.tar.gz "db/migrations/$f" | mysql --login-path=ticket-release "$DB"
done
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE meituan_issued_invoices; SELECT COUNT(*) FROM meituan_lookup_tasks; SELECT COUNT(*) AS negative_reservations FROM meituan_invoice_summaries WHERE pending_review_amount < 0'
```

发现预占冲突或部分迁移时保持写入暂停，核对备份与冲突清单后再继续。

### 4. 部署与验证

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.30-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.30-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.30
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://82.156.247.16:3002/ >/dev/null
```

管理员打开系统设置核对 v0.1.30，再检查美团年度明细、可开和余额不足两种上传结果以及审核权限。

### 5. 回退

回退前暂停两平台相关写入，清点排队、待审核和已开票数据。旧版不识别预占及队列，回退后保持美团入口停用，直到核对并处理在途任务。保留新增表和金额，禁止整库覆盖恢复。

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.30-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.29-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.29
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```

## 测试服务器2

### 1. 上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
ssh administrator@10.122.22.34 'mkdir -p /home/administrator/ticket-platform'
scp releases/ticket-platform-v0.1.30-local.tar.gz releases/deploy-update-optimized-v0.1.30-local.sh docs/VERSION_SNAPSHOT_v0.1.30-local.md docs/DEPLOY_v0.1.30-local.md administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.29
test -s ticket-platform-v0.1.29-local.tar.gz
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.30-local.sh
bash -n deploy-update-optimized-v0.1.30-local.sh
./deploy-update-optimized-v0.1.30-local.sh --check-database
```

### 3. 备份与迁移

确认 ticket-release 登录配置指向应用共享库，停止票据服务，并在维护窗口暂停财务认账写入。以下步骤用于尚未执行本版迁移的 v0.1.29。若已部分执行，根据 SHOW CREATE TABLE 及备份核对已完成步骤；预占字段和历史金额需同时核验，勿重复执行 ALTER 或覆盖已登记数据。

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
DB=$(node --env-file=.env -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
test "$DB" = finance_recon
umask 077
mkdir -p backups
backup="backups/pre-v030-$(date +%Y%m%d%H%M%S).sql"
mysqldump --login-path=ticket-release --single-transaction --no-tablespaces "$DB" invoice_requests invoice_status_events meituan_invoice_uploads meituan_invoice_summaries > "$backup"
test -s "$backup"
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE invoice_requests; SHOW CREATE TABLE meituan_invoice_summaries'
for f in migrate-invoice-request-daily-sequences.sql migrate-invoice-cannot-invoice.sql migrate-meituan-issued-invoices.sql migrate-meituan-review-reservations.sql migrate-meituan-lookup-queue.sql; do
  tar -xOf ticket-platform-v0.1.30-local.tar.gz "db/migrations/$f" | mysql --login-path=ticket-release "$DB"
done
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE meituan_issued_invoices; SELECT COUNT(*) FROM meituan_lookup_tasks; SELECT COUNT(*) AS negative_reservations FROM meituan_invoice_summaries WHERE pending_review_amount < 0'
```

发现预占冲突或部分迁移时保持写入暂停，核对备份与冲突清单后再继续。

### 4. 部署与验证

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.30-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.30-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.30
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://10.122.22.34:3002/ >/dev/null
```

管理员打开系统设置核对 v0.1.30，再检查美团年度明细、可开和余额不足两种上传结果以及审核权限。

### 5. 回退

回退前暂停两平台相关写入，清点排队、待审核和已开票数据。旧版不识别预占及队列，回退后保持美团入口停用，直到核对并处理在途任务。保留新增表和金额，禁止整库覆盖恢复。

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.30-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.29-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.29
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```
