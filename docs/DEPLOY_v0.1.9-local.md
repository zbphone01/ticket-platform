# v0.1.9-local 部署说明

## 文件、适用范围与迁移状态

- `releases/ticket-platform-v0.1.9-local.tar.gz`：包含预构建 `dist/` 的票据平台发布包。
- `releases/deploy-update-optimized-v0.1.9-local.sh`：服务器直接执行的独立版本化部署脚本。
- `docs/VERSION_SNAPSHOT_v0.1.9-local.md`：本版本实际发布内容、验证结果和回滚风险。
- `docs/DEPLOY_v0.1.9-local.md`：本部署说明。

本说明适用于已经部署 `v0.1.8-local` 且订单开票既有迁移全部完成的环境。`v0.1.9-local` 不新增数据库迁移、不新增依赖和环境变量，升级过程中不执行任何 SQL 写入。仍在 `v0.1.6-local` 的环境必须先完整执行 `docs/DEPLOY_v0.1.8-local.md`，完成认账 v10.67、票据 v0.1.7 和 v0.1.8 迁移并验证，再继续本说明。

发布包会保留全部历史迁移脚本用于新环境部署，但从 v0.1.8 升级时不得重复执行这些脚本。回退到 v0.1.8 前必须确认没有订单查找活动任务。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.9-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.9-local.sh
test -x releases/deploy-update-optimized-v0.1.9-local.sh
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.9-local.tar.gz \
  0.1.9 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql
bash -n releases/deploy-update-optimized-v0.1.9-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.9-local.sh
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
scp releases/ticket-platform-v0.1.9-local.tar.gz \
  releases/deploy-update-optimized-v0.1.9-local.sh \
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
test -s ticket-platform-v0.1.9-local.tar.gz
test -s deploy-update-optimized-v0.1.9-local.sh
bash -n deploy-update-optimized-v0.1.9-local.sh
pm2 status
```

确认 `.env` 仍指向 `/home/ubuntu/finance-platform/.env`，`DATABASE_URL` 和 `APP_SECRET` 已配置；`TICKET_DATABASE_URL` 有无配置均不需要为本版本调整。

### 4. 部署前数据库与活动任务检查

```bash
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_requests',
    'invoice_match_tasks',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'invoice_recognized_projection_jobs'
  )
ORDER BY table_name;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE imt.status IN ('queued','running','retry_wait')
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

确认七张既有表全部存在。活动任务可以继续保留，部署脚本重启后会按租约恢复；记录部署前数量用于部署后对比。本版本没有数据库迁移，不执行 SQL 文件。

### 5. 部署应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.9-local.sh
./deploy-update-optimized-v0.1.9-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.9-local.tar.gz
```

### 6. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count,
       SUM(imt.system_error_count) AS system_errors
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

登录页面后分别提交一条流水查找和一条订单查找，确认两者都先提示进入查找队列、关闭后返回开票记录、查找期间显示“排队中”，完成后进入待确认、待审核、等待认账或匹配失败。检查日志没有消费者锁、命名锁、订单表缺失或连续系统重试错误。

### 7. 回退到 v0.1.8-local

```bash
cd /home/ubuntu/ticket-platform
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT imt.id, imt.request_id, imt.status, imt.available_at
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE ir.invoice_method = 'order'
  AND imt.status IN ('queued','running','retry_wait')
ORDER BY imt.available_at, imt.id;
SQL
```

只有查询返回 0 行时才能继续回退。存在订单活动任务时保持 v0.1.9 运行，等待任务进入 `succeeded` 或 `failed` 后重新检查；不要直接回退。

```bash
pm2 stop ticket-platform
test -s ticket-platform-v0.1.8-local.tar.gz
test -s deploy-update-optimized-v0.1.8-local.sh
chmod +x deploy-update-optimized-v0.1.8-local.sh
./deploy-update-optimized-v0.1.8-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.8-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退不执行 SQL，不删除 `invoice_match_tasks`、订单候选、分配、占用、投影任务或窄表数据。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.9-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.9-local.sh
test -x releases/deploy-update-optimized-v0.1.9-local.sh
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.9-local.tar.gz \
  0.1.9 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  migrate-v0.1.6-order-identifier-index.sql \
  migrate-v0.1.7-order-invoice.sql \
  migrate-v0.1.8-recognized-invoice-orders.sql
bash -n releases/deploy-update-optimized-v0.1.9-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.9-local.sh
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
scp releases/ticket-platform-v0.1.9-local.tar.gz \
  releases/deploy-update-optimized-v0.1.9-local.sh \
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
test -s ticket-platform-v0.1.9-local.tar.gz
test -s deploy-update-optimized-v0.1.9-local.sh
bash -n deploy-update-optimized-v0.1.9-local.sh
pm2 status
```

确认 `.env` 指向 `/home/administrator/finance-platform/.env`，共享认证和数据库配置保持不变。

### 4. 部署前数据库与活动任务检查

```bash
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT table_name
FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND table_name IN (
    'invoice_requests',
    'invoice_match_tasks',
    'invoice_order_request_inputs',
    'invoice_order_candidates',
    'invoice_order_allocations',
    'invoice_order_claims',
    'invoice_recognized_projection_jobs'
  )
ORDER BY table_name;

SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE imt.status IN ('queued','running','retry_wait')
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

确认既有结构完整并记录活动任务数量。本版本没有数据库迁移，不执行任何 SQL 文件。

### 5. 部署应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.9-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.9-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.9-local.tar.gz
```

### 6. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT ir.invoice_method, imt.status, COUNT(*) AS task_count,
       SUM(imt.system_error_count) AS system_errors
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
GROUP BY ir.invoice_method, imt.status
ORDER BY ir.invoice_method, imt.status;
SQL
```

登录后分别提交流水和订单开票申请，确认提交后均返回开票记录列表、查找期间保持“排队中”，认账任务排队时票据重任务会主动让行。日志中不应出现查找消费者锁失败、订单查找连续失败或缺表错误。

### 7. 回退到 v0.1.8-local

```bash
cd /home/administrator/ticket-platform
mysql --protocol=TCP -h localhost -u finance_user -p finance_recon <<'SQL'
SELECT imt.id, imt.request_id, imt.status, imt.available_at
FROM invoice_match_tasks imt
INNER JOIN invoice_requests ir ON ir.id = imt.request_id
WHERE ir.invoice_method = 'order'
  AND imt.status IN ('queued','running','retry_wait')
ORDER BY imt.available_at, imt.id;
SQL
```

只有查询返回 0 行时才能继续回退。存在订单活动任务时不得停止 v0.1.9 Worker，也不得直接部署旧版本。

```bash
pm2 stop ticket-platform
test -s ticket-platform-v0.1.8-local.tar.gz
test -s deploy-update-optimized-v0.1.8-local.sh
chmod +x deploy-update-optimized-v0.1.8-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.8-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.8-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退不执行 SQL，不删除或改写任何票据业务表、任务表、订单占用或窄表数据。
