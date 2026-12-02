# v0.1.29-local 部署说明

从 v0.1.28 升级，端口及环境变量沿用原配置。使用同版本发布包和独立脚本。财务美团收入汇总和收入变动共享表须先就绪。新增每日开票请求序号表，沿用现有应用依赖和配置。

## 测试服务器1

### 1. 上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16 'mkdir -p /home/ubuntu/ticket-platform'
scp -i "$TEST_SERVER1_KEY" releases/ticket-platform-v0.1.29-local.tar.gz releases/deploy-update-optimized-v0.1.29-local.sh docs/VERSION_SNAPSHOT_v0.1.29-local.md docs/DEPLOY_v0.1.29-local.md ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.28
test -s ticket-platform-v0.1.28-local.tar.gz
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.29-local.sh
bash -n deploy-update-optimized-v0.1.29-local.sh
./deploy-update-optimized-v0.1.29-local.sh --check-database
```

### 3. 备份与迁移

仅在共享库已有财务平台美团收入迁移、旧版任务已停止写入且当前处于完整 v0.1.28 结构时执行。使用有备份和迁移权限的 MySQL 账号配置本机 login-path ticket-release，确认它与应用 DATABASE_URL 指向同一共享库。遇到部分迁移立即停止并核对字段，DDL 不能事务回滚。

```bash
cd /home/ubuntu/ticket-platform
DB=$(node --env-file=.env -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
mysql --login-path=ticket-release "$DB" -e 'SELECT recognition_year,merchant_id,income,invoiced_amount FROM meituan_invoice_summaries LIMIT 0; SELECT bill_detail_id,change_type,income_delta FROM meituan_invoice_income_changes LIMIT 0; SHOW CREATE TABLE invoice_requests'
test "$(mysql --login-path=ticket-release -N "$DB" -e "SHOW TABLES LIKE 'meituan_invoice_uploads'")" = ""
umask 077
mkdir -p backups
backup="backups/pre-v029-$(date +%Y%m%d%H%M%S).sql"
mysqldump --login-path=ticket-release --single-transaction --no-tablespaces "$DB" invoice_requests > "$backup"
test -s "$backup"
for f in migrate-v0.1.29-invoice-platform-source.sql migrate-v0.1.29-meituan-invoice-uploads.sql migrate-v0.1.29-meituan-uploads-issue.sql migrate-v0.1.29-meituan-review.sql migrate-invoice-request-daily-sequences.sql; do tar -xOf ticket-platform-v0.1.29-local.tar.gz "db/migrations/$f" | mysql --login-path=ticket-release "$DB"; done
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE invoice_requests; SHOW CREATE TABLE meituan_invoice_uploads; SHOW CREATE TABLE invoice_request_daily_sequences'
```

核对 source 包含 platform、两项方式枚举包含美团值、上传表有 invoice_year、details 及 invoice_request_id 唯一索引和外键。

### 4. 部署与验证

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.29-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.29-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.29
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://82.156.247.16:3002/ >/dev/null
```

管理员打开系统设置核对 v0.1.29，再检查美团年度明细、可开和余额不足两种上传结果以及审核权限。

### 5. 回退

暂停新增美团申请并记录在途任务；保留新增字段和业务记录，共享库禁止直接覆盖恢复。

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.29-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.28-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.28
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```

## 测试服务器2

### 1. 上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
ssh administrator@10.122.22.34 'mkdir -p /home/administrator/ticket-platform'
scp releases/ticket-platform-v0.1.29-local.tar.gz releases/deploy-update-optimized-v0.1.29-local.sh docs/VERSION_SNAPSHOT_v0.1.29-local.md docs/DEPLOY_v0.1.29-local.md administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.28
test -s ticket-platform-v0.1.28-local.tar.gz
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.29-local.sh
bash -n deploy-update-optimized-v0.1.29-local.sh
./deploy-update-optimized-v0.1.29-local.sh --check-database
```

### 3. 备份与迁移

仅在共享库已有财务平台美团收入迁移、旧版任务已停止写入且当前处于完整 v0.1.28 结构时执行。使用有备份和迁移权限的 MySQL 账号配置本机 login-path ticket-release，确认它与应用 DATABASE_URL 指向同一共享库。遇到部分迁移立即停止并核对字段，DDL 不能事务回滚。

```bash
cd /home/administrator/ticket-platform
DB=$(node --env-file=.env -p 'new URL(process.env.DATABASE_URL).pathname.slice(1)')
mysql --login-path=ticket-release "$DB" -e 'SELECT recognition_year,merchant_id,income,invoiced_amount FROM meituan_invoice_summaries LIMIT 0; SELECT bill_detail_id,change_type,income_delta FROM meituan_invoice_income_changes LIMIT 0; SHOW CREATE TABLE invoice_requests'
test "$(mysql --login-path=ticket-release -N "$DB" -e "SHOW TABLES LIKE 'meituan_invoice_uploads'")" = ""
umask 077
mkdir -p backups
backup="backups/pre-v029-$(date +%Y%m%d%H%M%S).sql"
mysqldump --login-path=ticket-release --single-transaction --no-tablespaces "$DB" invoice_requests > "$backup"
test -s "$backup"
for f in migrate-v0.1.29-invoice-platform-source.sql migrate-v0.1.29-meituan-invoice-uploads.sql migrate-v0.1.29-meituan-uploads-issue.sql migrate-v0.1.29-meituan-review.sql migrate-invoice-request-daily-sequences.sql; do tar -xOf ticket-platform-v0.1.29-local.tar.gz "db/migrations/$f" | mysql --login-path=ticket-release "$DB"; done
mysql --login-path=ticket-release "$DB" -e 'SHOW CREATE TABLE invoice_requests; SHOW CREATE TABLE meituan_invoice_uploads; SHOW CREATE TABLE invoice_request_daily_sequences'
```

核对 source 包含 platform、两项方式枚举包含美团值、上传表有 invoice_year、details 及 invoice_request_id 唯一索引和外键。

### 4. 部署与验证

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.29-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.29-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.29
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://10.122.22.34:3002/ >/dev/null
```

管理员打开系统设置核对 v0.1.29，再检查美团年度明细、可开和余额不足两种上传结果以及审核权限。

### 5. 回退

暂停新增美团申请并记录在途任务；保留新增字段和业务记录，共享库禁止直接覆盖恢复。

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.29-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.28-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.28
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```
