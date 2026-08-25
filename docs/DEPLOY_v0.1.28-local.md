# v0.1.28-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.28-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.28-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.28-local.md`
- 部署说明：`docs/DEPLOY_v0.1.28-local.md`
- 升级范围：适用于已部署 `v0.1.27-local` 且 v0.1.27 退款审核迁移完整的服务器；跨版本升级必须先按对应历史部署文档逐版处理。
- 迁移状态：本版本没有数据库迁移；测试服务器1按本文档部署，测试服务器2尚未部署本版本。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退：应用可回退到 v0.1.27，无数据库降级步骤；优先使用本版本独立部署脚本显式传入旧发布包。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.28-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.28-local.sh
test -x releases/deploy-update-optimized-v0.1.28-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.28-local.md
test -s docs/DEPLOY_v0.1.28-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.28-local.tar.gz 0.1.28
bash -n releases/deploy-update-optimized-v0.1.28-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.28-local.sh

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.28-local.tar.gz \
  releases/deploy-update-optimized-v0.1.28-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.28-local.md \
  docs/DEPLOY_v0.1.28-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.27"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.28-local.tar.gz
test -s deploy-update-optimized-v0.1.28-local.sh
test -s VERSION_SNAPSHOT_v0.1.28-local.md
test -s DEPLOY_v0.1.28-local.md
test -s ticket-platform-v0.1.27-local.tar.gz
bash -n deploy-update-optimized-v0.1.28-local.sh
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

任何检查失败都停止部署。部署前确认服务器保留 v0.1.27 发布包和部署脚本生成的最近一份可回滚构建；本版本没有 SQL，但仍必须读取数据库结构并检查运行中任务。

### 3. 数据库检查和迁移（仅针对上个版本）

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.28-local.sh
./deploy-update-optimized-v0.1.28-local.sh --check-database
```

检查必须明确显示 v0.1.27 退款审核迁移已完成、退款结构和退款审核结构均为 `current`、运行中任务为 `0`，并允许继续部署。本版本不执行 SQL；如显示 `❌`、结构缺失或混合、数据库连接异常、沙盒库或存在运行中的任务，不要部署新代码、手工补字段、执行历史迁移或运行 `drizzle schema push`，保留 v0.1.27 应用并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.28-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.28-local.tar.gz \
  2>&1 | tee deploy-v0.1.28-local.log
pm2 save
grep -q '"version": "0.1.28"' package.json
grep -q '票据管理系统 v0.1.28-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://82.156.247.16:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用财务或管理员账号进入一张退款待审票据，确认页头不再显示审核说明和结果 ID，订单区不再显示重复说明，最后一列表头为“处理结果”。实际退款订单显示“退款”且悬停提示“无法再开票”，其余订单显示“正常”且悬停提示“可重新开票”；全部退款时底部说明所有订单不可再开票，部分退款时显示正确的正常订单数量。驳回页仍须说明未执行红冲和占用不变。

如需回退代码：

```bash
cd /home/ubuntu/ticket-platform
./deploy-update-optimized-v0.1.28-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.27-local.tar.gz
pm2 save
grep -q '"version": "0.1.27"' package.json
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.28-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.28-local.sh
test -x releases/deploy-update-optimized-v0.1.28-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.28-local.md
test -s docs/DEPLOY_v0.1.28-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.28-local.tar.gz 0.1.28
bash -n releases/deploy-update-optimized-v0.1.28-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.28-local.sh

scp \
  releases/ticket-platform-v0.1.28-local.tar.gz \
  releases/deploy-update-optimized-v0.1.28-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.28-local.md \
  docs/DEPLOY_v0.1.28-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.27"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.28-local.tar.gz
test -s deploy-update-optimized-v0.1.28-local.sh
test -s VERSION_SNAPSHOT_v0.1.28-local.md
test -s DEPLOY_v0.1.28-local.md
test -s ticket-platform-v0.1.27-local.tar.gz
bash -n deploy-update-optimized-v0.1.28-local.sh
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

任何检查失败都停止部署。部署前确认服务器保留 v0.1.27 发布包和最近一份可回滚构建；本版本无数据库变化，但仍通过同一门禁检查共享库和任务状态。

### 3. 数据库检查和迁移（仅针对上个版本）

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.28-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.28-local.sh --check-database
```

检查必须明确显示 v0.1.27 退款审核迁移已完成、退款结构和退款审核结构均为 `current`、运行中任务为 `0`。本版本不执行 SQL；若检查失败、结构不完整或存在运行中的任务，保留 v0.1.27 应用，不要手工修改数据库。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.28-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.28-local.tar.gz \
  2>&1 | tee deploy-v0.1.28-local.log
pm2 save
grep -q '"version": "0.1.28"' package.json
grep -q '票据管理系统 v0.1.28-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用财务或管理员账号按测试服务器1相同口径验证退款审核页精简内容、“退款 / 正常”处理结果、悬停提示、全部退款与部分退款动态说明，以及驳回状态说明。

如需回退代码：

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.28-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.27-local.tar.gz
pm2 save
grep -q '"version": "0.1.27"' package.json
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```
