# v0.1.8-local 部署说明

## 文件、适用范围与顺序

- `releases/ticket-platform-v0.1.8-local.tar.gz`：包含预构建产物的票据平台发布包。
- `releases/deploy-update-optimized-v0.1.8-local.sh`：独立版本化部署脚本。
- `migrate-v0.1.7-order-invoice.sql`：订单开票业务表和查找方式迁移。
- `migrate-v0.1.8-recognized-invoice-orders.sql`：一行一订单的已认账窄表迁移。
- `docs/VERSION_SNAPSHOT_v0.1.8-local.md`：版本快照。

本说明只适用于从 `v0.1.6-local` 升级到 `v0.1.8-local`。必须先按认账平台 `docs/DEPLOY_v10.67-local.md` 完成共享库任务迁移和认账应用部署，再依次执行票据 v0.1.7、v0.1.8 迁移。以下两台测试服务器命令按当前“窄表继续使用共享 `DATABASE_URL`”配置编写；若 `.env` 已设置 `TICKET_DATABASE_URL`，停止执行并把 v0.1.8 迁移改到该目标库。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.8-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.8-local.sh
test -x releases/deploy-update-optimized-v0.1.8-local.sh
test -s migrate-v0.1.7-order-invoice.sql
test -s migrate-v0.1.8-recognized-invoice-orders.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.8-local.tar.gz \
  0.1.8 \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql
bash -n releases/deploy-update-optimized-v0.1.8-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.8-local.sh
```

### 2. 准备目录并上传

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform
test -f /home/ubuntu/finance-platform/.env
node --version
npm --version
pm2 --version
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.8-local.tar.gz \
  releases/deploy-update-optimized-v0.1.8-local.sh \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 3. 登录并检查环境

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/ubuntu/finance-platform/.env .env
fi
test -f .env
readlink -f .env
if grep -qE '^TICKET_DATABASE_URL=.+' .env; then
  echo '检测到独立 TICKET_DATABASE_URL，请停止并把 v0.1.8 迁移改到目标库'
  exit 1
fi
test -s ticket-platform-v0.1.8-local.tar.gz
test -s deploy-update-optimized-v0.1.8-local.sh
bash -n deploy-update-optimized-v0.1.8-local.sh
```

确认 `.env` 指向 `/home/ubuntu/finance-platform/.env`，且当前没有独立窄表数据库配置。

### 4. 迁移前检查并停止应用

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_recognized_projection_jobs',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'recognized_invoice_orders'
  )
ORDER BY table_name;

SELECT column_type
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'invoice_requests'
  AND column_name = 'lookup_method';
SQL

pm2 stop ticket-platform
pm2 status
```

认账 v10.67 任务表必须存在；从 v0.1.6 升级时四张订单业务表和窄表应不存在，`lookup_method` 不包含 `order_numbers`。部分票据结构已经存在时先确认是否发生过中断迁移。

### 5. 执行迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.7-order-invoice.sql
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.8-recognized-invoice-orders.sql
```

### 6. 迁移后检查

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_recognized_projection_jobs',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'recognized_invoice_orders'
  )
ORDER BY table_name;

SELECT index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_in_index
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'recognized_invoice_orders'
GROUP BY index_name
ORDER BY index_name;

SELECT column_name, collation_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'recognized_invoice_orders'
  AND column_name IN ('primary_order_no','financial_flow_no','business_flow_no','merchant_order_no')
ORDER BY column_name;

SELECT status, COUNT(*) AS task_count, SUM(system_error_count) AS errors
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;
SQL
```

确认六张目标表存在；窄表只有 `PRIMARY` 和 `rio_order_file_idx`，四类单号排序规则均为 `utf8mb4_bin`。历史任务处于 `queued`、`running` 或 `succeeded` 均可，`errors` 不应持续增加。

### 7. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.8-local.sh
./deploy-update-optimized-v0.1.8-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.8-local.tar.gz
```

### 8. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon \
  -e "SELECT status, COUNT(*) AS task_count, SUM(projected_detail_count) AS projected, SUM(system_error_count) AS errors FROM invoice_recognized_projection_jobs GROUP BY status;"
```

确认服务在线、订单开票入口可访问、日志无缺表或持续重试错误。历史投影期间 queued/running 属正常状态；启动认账后，票据投影必须在当前 1000 条批次结束后让行。

### 9. 回退到 v0.1.6-local

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.6-local.tar.gz
test -s deploy-update-optimized-v0.1.6-local.sh
chmod +x deploy-update-optimized-v0.1.6-local.sh
./deploy-update-optimized-v0.1.6-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.6-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
```

保留 v0.1.7 业务表、v0.1.8 窄表和订单占用记录，不执行破坏性 SQL；同时把认账平台回退到 v10.66。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.8-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.8-local.sh
test -x releases/deploy-update-optimized-v0.1.8-local.sh
test -s migrate-v0.1.7-order-invoice.sql
test -s migrate-v0.1.8-recognized-invoice-orders.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.8-local.tar.gz \
  0.1.8 \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql
bash -n releases/deploy-update-optimized-v0.1.8-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.8-local.sh
```

### 2. 准备目录并上传

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform
test -f /home/administrator/finance-platform/.env
node --version
npm --version
pm2 --version
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.8-local.tar.gz \
  releases/deploy-update-optimized-v0.1.8-local.sh \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 3. 登录并检查环境

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/administrator/finance-platform/.env .env
fi
test -f .env
readlink -f .env
if grep -qE '^TICKET_DATABASE_URL=.+' .env; then
  echo '检测到独立 TICKET_DATABASE_URL，请停止并把 v0.1.8 迁移改到目标库'
  exit 1
fi
test -s ticket-platform-v0.1.8-local.tar.gz
test -s deploy-update-optimized-v0.1.8-local.sh
bash -n deploy-update-optimized-v0.1.8-local.sh
```

确认 `.env` 指向 `/home/administrator/finance-platform/.env`，且当前使用共享数据库保存窄表。

### 4. 迁移前检查并停止应用

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_recognized_projection_jobs',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'recognized_invoice_orders'
  )
ORDER BY table_name;

SELECT column_type
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'invoice_requests'
  AND column_name = 'lookup_method';
SQL

pm2 stop ticket-platform
pm2 status
```

认账 v10.67 任务表必须存在；从 v0.1.6 升级时票据 v0.1.7、v0.1.8 新表应不存在。

### 5. 执行迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.7-order-invoice.sql
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.8-recognized-invoice-orders.sql
```

### 6. 迁移后检查

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_recognized_projection_jobs',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'recognized_invoice_orders'
  )
ORDER BY table_name;

SELECT index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_in_index
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'recognized_invoice_orders'
GROUP BY index_name
ORDER BY index_name;

SELECT column_name, collation_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'recognized_invoice_orders'
  AND column_name IN ('primary_order_no','financial_flow_no','business_flow_no','merchant_order_no')
ORDER BY column_name;

SELECT status, COUNT(*) AS task_count, SUM(system_error_count) AS errors
FROM invoice_recognized_projection_jobs
GROUP BY status
ORDER BY status;
SQL
```

确认目标表、窄表两个索引、四类单号二进制排序规则和投影任务状态均正确。

### 7. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.8-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.8-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.8-local.tar.gz
```

### 8. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon \
  -e "SELECT status, COUNT(*) AS task_count, SUM(projected_detail_count) AS projected, SUM(system_error_count) AS errors FROM invoice_recognized_projection_jobs GROUP BY status;"
```

确认服务在线、订单开票页可访问，日志无缺表或持续重试错误；票据重任务必须在认账任务排队时主动让行。

### 9. 回退到 v0.1.6-local

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.6-local.tar.gz
test -s deploy-update-optimized-v0.1.6-local.sh
chmod +x deploy-update-optimized-v0.1.6-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.6-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.6-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
```

保留新增业务表、窄表、投影任务和占用记录；同时把认账平台回退到 v10.66。
