# v0.1.23-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.23-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.23-local.sh`
- 迁移脚本：`migrate-v0.1.23-invoice-only-order-source.sql`
- 迁移执行器：`scripts/migrate-v0.1.23.mjs`
- 升级范围：仅适用于已部署 `v0.1.22-local`，且认账平台已按 v10.72 部署说明完成三张不认账表迁移的服务器。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退：应用可回退到 v0.1.22，新增来源字段和联合索引保留；不得删除已有不认账订单及其开票占用数据。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.23-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.23-local.sh
test -x releases/deploy-update-optimized-v0.1.23-local.sh
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.23-local.tar.gz 0.1.23 \
  migrate-v0.1.23-invoice-only-order-source.sql \
  scripts/migrate-v0.1.23.mjs
bash -n releases/deploy-update-optimized-v0.1.23-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.23-local.sh

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.23-local.tar.gz \
  releases/deploy-update-optimized-v0.1.23-local.sh \
  migrate-v0.1.23-invoice-only-order-source.sql \
  scripts/migrate-v0.1.23.mjs \
  docs/VERSION_SNAPSHOT_v0.1.23-local.md \
  docs/DEPLOY_v0.1.23-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.22"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.23-local.tar.gz
test -s deploy-update-optimized-v0.1.23-local.sh
test -s migrate-v0.1.23-invoice-only-order-source.sql
test -s migrate-v0.1.23.mjs
test -s ticket-platform-v0.1.22-local.tar.gz
bash -n deploy-update-optimized-v0.1.23-local.sh
command -v node
command -v npm
command -v pm2
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。认账平台 v10.72 三表迁移必须先完成，不能用票据迁移脚本代替。

### 3. 数据库检查和迁移（仅针对上个版本）

先运行当前版本独立部署脚本的只读检查：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.23-local.sh
./deploy-update-optimized-v0.1.23-local.sh --check-database
```

- 如果明确显示“v0.1.23 来源迁移已完成，数据库检查通过，可以继续部署”，不要再次迁移。
- 如果明确显示“需要执行 scripts/migrate-v0.1.23.mjs --migrate”或“可以执行 --migrate 继续修复”，先停止两个应用并执行显式迁移：

```bash
pm2 stop finance-platform
pm2 stop ticket-platform
pm2 status
node migrate-v0.1.23.mjs --check
node migrate-v0.1.23.mjs --migrate
node migrate-v0.1.23.mjs --check
```

最后一次检查必须显示“迁移已完成，无需再次迁移，可以部署”。执行器只会自动修复其明确识别的 v0.1.23 外键索引中断状态；如显示 `❌`、前置表缺失、任务运行中或其他新旧混合状态，不要手工补字段、重跑 SQL 或部署；按输出核对认账 v10.72 迁移和票据各占用表结构。不要执行历史迁移或 `drizzle schema push`。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.23-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.23-local.tar.gz \
  2>&1 | tee deploy-v0.1.23-local.log
pm2 restart finance-platform --update-env
pm2 save
grep -q '"version": "0.1.23"' package.json
grep -q '票据管理系统 v0.1.23-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
test -s migrate-v0.1.23-invoice-only-order-source.sql
test -s scripts/migrate-v0.1.23.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用一条 v10.72 上传的不认账订单验证：三类任一订单号可查到候选，候选显示“不认账明细”，正金额且在最近 24 个月内时可选择；确认开票后再次以同一来源和明细 ID 提交应被全局占用拦截。另选一条普通认账订单，确认原认账资格校验不变。

如需回退代码，保留数据库来源字段和认账平台三张表：

```bash
cd /home/ubuntu/ticket-platform
./deploy-update-optimized-v0.1.23-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.22-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.23-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.23-local.sh
test -x releases/deploy-update-optimized-v0.1.23-local.sh
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.23-local.tar.gz 0.1.23 \
  migrate-v0.1.23-invoice-only-order-source.sql \
  scripts/migrate-v0.1.23.mjs
bash -n releases/deploy-update-optimized-v0.1.23-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.23-local.sh

scp \
  releases/ticket-platform-v0.1.23-local.tar.gz \
  releases/deploy-update-optimized-v0.1.23-local.sh \
  migrate-v0.1.23-invoice-only-order-source.sql \
  scripts/migrate-v0.1.23.mjs \
  docs/VERSION_SNAPSHOT_v0.1.23-local.md \
  docs/DEPLOY_v0.1.23-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.22"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.23-local.tar.gz
test -s deploy-update-optimized-v0.1.23-local.sh
test -s migrate-v0.1.23-invoice-only-order-source.sql
test -s migrate-v0.1.23.mjs
test -s ticket-platform-v0.1.22-local.tar.gz
bash -n deploy-update-optimized-v0.1.23-local.sh
command -v node
command -v npm
command -v pm2
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。认账平台 v10.72 三表迁移必须先完成，不能用票据迁移脚本代替。

### 3. 数据库检查和迁移（仅针对上个版本）

先运行当前版本独立部署脚本的只读检查：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.23-local.sh
./deploy-update-optimized-v0.1.23-local.sh --check-database
```

- 如果明确显示“v0.1.23 来源迁移已完成，数据库检查通过，可以继续部署”，不要再次迁移。
- 如果明确显示“需要执行 scripts/migrate-v0.1.23.mjs --migrate”或“可以执行 --migrate 继续修复”，先停止两个应用并执行显式迁移：

```bash
pm2 stop finance-platform
pm2 stop ticket-platform
pm2 status
node migrate-v0.1.23.mjs --check
node migrate-v0.1.23.mjs --migrate
node migrate-v0.1.23.mjs --check
```

最后一次检查必须显示“迁移已完成，无需再次迁移，可以部署”。执行器只会自动修复其明确识别的 v0.1.23 外键索引中断状态；如显示 `❌`、前置表缺失、任务运行中或其他新旧混合状态，不要手工补字段、重跑 SQL 或部署；按输出核对认账 v10.72 迁移和票据各占用表结构。不要执行历史迁移或 `drizzle schema push`。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.23-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.23-local.tar.gz \
  2>&1 | tee deploy-v0.1.23-local.log
pm2 restart finance-platform --update-env
pm2 save
grep -q '"version": "0.1.23"' package.json
grep -q '票据管理系统 v0.1.23-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
test -s migrate-v0.1.23-invoice-only-order-source.sql
test -s scripts/migrate-v0.1.23.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用一条 v10.72 上传的不认账订单验证：三类任一订单号可查到候选，候选显示“不认账明细”，正金额且在最近 24 个月内时可选择；确认开票后再次以同一来源和明细 ID 提交应被全局占用拦截。另选一条普通认账订单，确认原认账资格校验不变。

如需回退代码，保留数据库来源字段和认账平台三张表：

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.23-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.22-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```
