# v0.1.26-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.26-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.26-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.26-local.md`
- 部署说明：`docs/DEPLOY_v0.1.26-local.md`
- 迁移脚本：`migrate-v0.1.26-refund-batch-red-flush.sql`
- 迁移执行器：`scripts/migrate-v0.1.26.mjs`
- 升级范围：仅适用于已部署 `v0.1.25-local` 且 v0.1.24 及更早数据库迁移完整的服务器；跨版本升级必须先按对应历史部署文档逐版处理。
- 迁移状态：本地 `finance_recon_sandbox` 已迁移并回读通过；测试服务器1和测试服务器2均未迁移、未部署。
- 数据处理决策：迁移会删除三张旧退款表及其全部数据。按本版本明确授权，两台服务器均不创建、不检查数据库备份，不迁移旧退款数据；即使旧表非空也通过 `--discard-legacy-data` 显式删除。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退边界：不提供数据库降级 SQL。v0.1.25 依赖已删除的旧退款表，迁移后不得回退运行 v0.1.25 代码；部署失败只能保留 v0.1.26 数据库结构并重新部署本版本包。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.26-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.26-local.sh
test -x releases/deploy-update-optimized-v0.1.26-local.sh
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.26-local.md
test -s docs/DEPLOY_v0.1.26-local.md
node --check scripts/migrate-v0.1.26.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.26-local.tar.gz 0.1.26 \
  migrate-v0.1.26-refund-batch-red-flush.sql \
  scripts/migrate-v0.1.26.mjs
bash -n releases/deploy-update-optimized-v0.1.26-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.26-local.sh
cmp -s migrate-v0.1.26-refund-batch-red-flush.sql \
  <(tar -xOf releases/ticket-platform-v0.1.26-local.tar.gz migrate-v0.1.26-refund-batch-red-flush.sql)
cmp -s scripts/migrate-v0.1.26.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.26-local.tar.gz scripts/migrate-v0.1.26.mjs)

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.26-local.tar.gz \
  releases/deploy-update-optimized-v0.1.26-local.sh \
  migrate-v0.1.26-refund-batch-red-flush.sql \
  docs/VERSION_SNAPSHOT_v0.1.26-local.md \
  docs/DEPLOY_v0.1.26-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
scp -i "$TEST_SERVER1_KEY" \
  scripts/migrate-v0.1.26.mjs \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/scripts/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.25"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.26-local.tar.gz
test -s deploy-update-optimized-v0.1.26-local.sh
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
test -s VERSION_SNAPSHOT_v0.1.26-local.md
test -s DEPLOY_v0.1.26-local.md
bash -n deploy-update-optimized-v0.1.26-local.sh
node --check scripts/migrate-v0.1.26.mjs
command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。本版本明确不做数据库备份；迁移会执行自动提交的 MySQL DDL 并删除旧退款表，不能依靠发布包撤销。

### 3. 数据库检查和迁移（仅针对上个版本）

先使用当前版本独立部署脚本识别旧结构、新结构或混合结构：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.26-local.sh
./deploy-update-optimized-v0.1.26-local.sh --check-database
```

- 若明确显示“v0.1.26 批量退款红冲迁移已完成”，可跳过下面的停服和迁移命令。
- 若显示 `退款结构=legacy` 或提示执行 v0.1.26 迁移，按以下命令停止旧应用，显式接受删除旧退款数据并执行迁移：

```bash
pm2 stop ticket-platform
pm2 status
node scripts/migrate-v0.1.26.mjs --check --discard-legacy-data
node scripts/migrate-v0.1.26.mjs --migrate --discard-legacy-data
node scripts/migrate-v0.1.26.mjs --check
```

最后一次迁移检查必须显示 `状态=current`、旧表 `0/3`、新表 `4/4` 且占用表已支持 `refunded`。如显示 `❌`、存在运行中任务、基础表缺失或结构为 `partial`，不要手工补字段、重跑 SQL、启动 v0.1.25 代码或执行 `drizzle schema push`；保留当前状态并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.26-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.26-local.tar.gz \
  2>&1 | tee deploy-v0.1.26-local.log
pm2 save
grep -q '"version": "0.1.26"' package.json
grep -q '票据管理系统 v0.1.26-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.26.mjs --check
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用普通登录账号输入多个已开票订单号，确认列表显示批量任务和查找状态；查找完成后由原申请人勾选实际退款订单并确认。使用管理员或财务账号逐票审核，确认实际退款订单保留 `refunded` 占用，同票据未退款订单释放占用；在 24 个月内的已释放订单可重新进入普通开票流程。

本版本迁移后不支持回退到 v0.1.25。如部署失败，不得启动 v0.1.25 产物；确认数据库仍为 v0.1.26 完整结构后，使用同一发布包重新部署：

```bash
cd /home/ubuntu/ticket-platform
node scripts/migrate-v0.1.26.mjs --check
pm2 stop ticket-platform || true
./deploy-update-optimized-v0.1.26-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.26-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.26-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.26-local.sh
test -x releases/deploy-update-optimized-v0.1.26-local.sh
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.26-local.md
test -s docs/DEPLOY_v0.1.26-local.md
node --check scripts/migrate-v0.1.26.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.26-local.tar.gz 0.1.26 \
  migrate-v0.1.26-refund-batch-red-flush.sql \
  scripts/migrate-v0.1.26.mjs
bash -n releases/deploy-update-optimized-v0.1.26-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.26-local.sh
cmp -s migrate-v0.1.26-refund-batch-red-flush.sql \
  <(tar -xOf releases/ticket-platform-v0.1.26-local.tar.gz migrate-v0.1.26-refund-batch-red-flush.sql)
cmp -s scripts/migrate-v0.1.26.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.26-local.tar.gz scripts/migrate-v0.1.26.mjs)

scp \
  releases/ticket-platform-v0.1.26-local.tar.gz \
  releases/deploy-update-optimized-v0.1.26-local.sh \
  migrate-v0.1.26-refund-batch-red-flush.sql \
  docs/VERSION_SNAPSHOT_v0.1.26-local.md \
  docs/DEPLOY_v0.1.26-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
scp \
  scripts/migrate-v0.1.26.mjs \
  administrator@10.122.22.34:/home/administrator/ticket-platform/scripts/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.25"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.26-local.tar.gz
test -s deploy-update-optimized-v0.1.26-local.sh
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
test -s VERSION_SNAPSHOT_v0.1.26-local.md
test -s DEPLOY_v0.1.26-local.md
bash -n deploy-update-optimized-v0.1.26-local.sh
node --check scripts/migrate-v0.1.26.mjs
command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。本版本明确不做数据库备份；迁移会执行自动提交的 MySQL DDL 并删除旧退款表，不能依靠发布包撤销。

### 3. 数据库检查和迁移（仅针对上个版本）

先使用当前版本独立部署脚本识别旧结构、新结构或混合结构：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.26-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.26-local.sh --check-database
```

- 若明确显示“v0.1.26 批量退款红冲迁移已完成”，可跳过下面的停服和迁移命令。
- 若显示 `退款结构=legacy` 或提示执行 v0.1.26 迁移，按以下命令停止旧应用，显式接受删除旧退款数据并执行迁移：

```bash
pm2 stop ticket-platform
pm2 status
node scripts/migrate-v0.1.26.mjs --check --discard-legacy-data
node scripts/migrate-v0.1.26.mjs --migrate --discard-legacy-data
node scripts/migrate-v0.1.26.mjs --check
```

最后一次迁移检查必须显示 `状态=current`、旧表 `0/3`、新表 `4/4` 且占用表已支持 `refunded`。如显示 `❌`、存在运行中任务、基础表缺失或结构为 `partial`，不要手工补字段、重跑 SQL、启动 v0.1.25 代码或执行 `drizzle schema push`；保留当前状态并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.26-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.26-local.tar.gz \
  2>&1 | tee deploy-v0.1.26-local.log
pm2 save
grep -q '"version": "0.1.26"' package.json
grep -q '票据管理系统 v0.1.26-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.26.mjs --check
test -s migrate-v0.1.26-refund-batch-red-flush.sql
test -s scripts/migrate-v0.1.26.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用普通登录账号输入多个已开票订单号，确认列表显示批量任务和查找状态；查找完成后由原申请人勾选实际退款订单并确认。使用管理员或财务账号逐票审核，确认实际退款订单保留 `refunded` 占用，同票据未退款订单释放占用；在 24 个月内的已释放订单可重新进入普通开票流程。

本版本迁移后不支持回退到 v0.1.25。如部署失败，不得启动 v0.1.25 产物；确认数据库仍为 v0.1.26 完整结构后，使用同一发布包重新部署：

```bash
cd /home/administrator/ticket-platform
node scripts/migrate-v0.1.26.mjs --check
pm2 stop ticket-platform || true
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.26-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.26-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```
