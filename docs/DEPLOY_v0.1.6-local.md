# v0.1.6-local 部署说明

## 文件与适用范围

- `releases/ticket-platform-v0.1.6-local.tar.gz`：包含预构建产物、版本文档和全部历史迁移脚本。
- `releases/deploy-update-optimized-v0.1.6-local.sh`：版本化独立部署脚本。
- `migrate-v0.1.6-order-identifier-index.sql`：订单文件任务和稀疏单号索引迁移。
- `docs/VERSION_SNAPSHOT_v0.1.6-local.md`：版本快照。

本说明适用于从 `v0.1.5-local` 升级到 `v0.1.6-local`。共享数据库必须先完成认账平台 `migrate-v10.65-invoice-order-no-fields.sql` 和 `migrate-v10.66-invoice-order-index-jobs.sql`。票据迁移和应用部署期间不修改认账订单事实表，不执行 `drizzle schema push`。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.6-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.6-local.sh
test -x releases/deploy-update-optimized-v0.1.6-local.sh
test -s migrate-v0.1.6-order-identifier-index.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.6-local.tar.gz \
  0.1.6 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql
bash -n releases/deploy-update-optimized-v0.1.6-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.6-local.sh
```

### 2. 准备服务器目录并上传

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform
test -f /home/ubuntu/finance-platform/.env
node --version
npm --version
pm2 --version
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.6-local.tar.gz \
  releases/deploy-update-optimized-v0.1.6-local.sh \
  migrate-v0.1.6-order-identifier-index.sql \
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
test -s ticket-platform-v0.1.6-local.tar.gz
test -s deploy-update-optimized-v0.1.6-local.sh
test -s migrate-v0.1.6-order-identifier-index.sql
bash -n deploy-update-optimized-v0.1.6-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。

### 4. 迁移前检查并停止应用

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT column_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'recognition_rules'
  AND column_name IN (
    'invoice_financial_flow_no_field',
    'invoice_business_flow_no_field',
    'invoice_merchant_order_no_field'
  )
ORDER BY column_name;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;
SQL

pm2 stop ticket-platform
pm2 status
```

三个规则字段必须返回 3 行；认账 v10.66 已部署时任务表返回 1 行，索引表应尚不存在。部分索引结构存在时先按迁移后检查确认完整性。

### 5. 执行并验证迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.6-order-identifier-index.sql

mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;

SELECT table_name, index_name,
       GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_in_index
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
GROUP BY table_name, index_name
ORDER BY table_name, index_name;

SELECT collation_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'invoice_order_identifiers'
  AND column_name = 'identifier_value';

SELECT table_name, constraint_name, delete_rule
FROM information_schema.referential_constraints
WHERE constraint_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;
SQL
```

确认两张表存在；任务表 4 个索引，索引表包含 `PRIMARY`、`ioi_detail_type_uq`、`ioi_value_idx`、`ioi_order_file_idx`；单号排序规则为 `utf8mb4_bin`；两个外键删除规则均为 `CASCADE`。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.6-local.sh
./deploy-update-optimized-v0.1.6-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.6-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon \
  -e "SELECT status, COUNT(*) AS task_count, SUM(system_error_count) AS errors FROM invoice_order_index_jobs GROUP BY status;"
```

确认 `ticket-platform` 在线、日志无缺表或持续重试错误、任务连续错误数为 0。历史文件较大时 queued/running 属正常现象；认账任务启动时观察票据索引批次能在当前小批次结束后让行。

### 8. 回退到 v0.1.5-local

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.5-local.tar.gz
test -s deploy-update-optimized-v0.1.5-local.sh
chmod +x deploy-update-optimized-v0.1.5-local.sh
./deploy-update-optimized-v0.1.5-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.5-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
```

保留两张新增表和已建立索引，不执行破坏性 SQL 回退。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.6-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.6-local.sh
test -x releases/deploy-update-optimized-v0.1.6-local.sh
test -s migrate-v0.1.6-order-identifier-index.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.6-local.tar.gz \
  0.1.6 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql
bash -n releases/deploy-update-optimized-v0.1.6-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.6-local.sh
```

### 2. 准备服务器目录并上传

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform
test -f /home/administrator/finance-platform/.env
node --version
npm --version
pm2 --version
exit

cd /Users/zhangbin/Documents/票据系统
scp releases/ticket-platform-v0.1.6-local.tar.gz \
  releases/deploy-update-optimized-v0.1.6-local.sh \
  migrate-v0.1.6-order-identifier-index.sql \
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
test -s ticket-platform-v0.1.6-local.tar.gz
test -s deploy-update-optimized-v0.1.6-local.sh
test -s migrate-v0.1.6-order-identifier-index.sql
bash -n deploy-update-optimized-v0.1.6-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。

### 4. 迁移前检查并停止应用

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT column_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'recognition_rules'
  AND column_name IN (
    'invoice_financial_flow_no_field',
    'invoice_business_flow_no_field',
    'invoice_merchant_order_no_field'
  )
ORDER BY column_name;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;
SQL

pm2 stop ticket-platform
pm2 status
```

三个规则字段必须返回 3 行；任务表应存在，索引表未完整存在时继续执行迁移。

### 5. 执行并验证迁移

```bash
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon < migrate-v0.1.6-order-identifier-index.sql

mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;

SELECT table_name, index_name,
       GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_in_index
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
GROUP BY table_name, index_name
ORDER BY table_name, index_name;

SELECT collation_name
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'invoice_order_identifiers'
  AND column_name = 'identifier_value';

SELECT table_name, constraint_name, delete_rule
FROM information_schema.referential_constraints
WHERE constraint_schema = DATABASE()
  AND table_name IN ('invoice_order_index_jobs', 'invoice_order_identifiers')
ORDER BY table_name;
SQL
```

确认两张表、各自索引、`utf8mb4_bin` 排序规则和两个 `CASCADE` 外键均符合版本快照。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.6-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.6-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.6-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -pZhangBin2203 finance_recon \
  -e "SELECT status, COUNT(*) AS task_count, SUM(system_error_count) AS errors FROM invoice_order_index_jobs GROUP BY status;"
```

确认服务在线、任务错误数为 0；历史大文件后台处理中属于正常状态，索引工作器不能长期占用认账优先锁。

### 8. 回退到 v0.1.5-local

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.5-local.tar.gz
test -s deploy-update-optimized-v0.1.5-local.sh
chmod +x deploy-update-optimized-v0.1.5-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.5-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.5-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
```

保留两张新增表和已建立索引，不执行破坏性 SQL 回退。
