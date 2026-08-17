# v0.1.25-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.25-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.25-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.25-local.md`
- 部署说明：`docs/DEPLOY_v0.1.25-local.md`
- 升级范围：仅适用于已部署 `v0.1.24-local` 且 v0.1.24 票据信息设置迁移完整的服务器；跨版本升级必须先按对应历史部署文档逐版处理。
- 迁移状态：本版本没有数据库迁移，不执行 SQL；测试服务器1和测试服务器2均未部署本版本。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退：应用可回退到 v0.1.24，无数据库降级步骤。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.25-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.25-local.sh
test -x releases/deploy-update-optimized-v0.1.25-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.25-local.md
test -s docs/DEPLOY_v0.1.25-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.25-local.tar.gz 0.1.25
bash -n releases/deploy-update-optimized-v0.1.25-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.25-local.sh

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.25-local.tar.gz \
  releases/deploy-update-optimized-v0.1.25-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.25-local.md \
  docs/DEPLOY_v0.1.25-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.24"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.25-local.tar.gz
test -s deploy-update-optimized-v0.1.25-local.sh
test -s VERSION_SNAPSHOT_v0.1.25-local.md
test -s DEPLOY_v0.1.25-local.md
test -s ticket-platform-v0.1.24-local.tar.gz
bash -n deploy-update-optimized-v0.1.25-local.sh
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

任何检查失败都停止部署。部署前应确认服务器已有可恢复的数据库备份和 v0.1.24 应用发布包；本版本虽无 SQL，但仍会读取并复核数据库结构和运行中任务。

### 3. 数据库检查和迁移（仅针对上个版本）

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.25-local.sh
./deploy-update-optimized-v0.1.25-local.sh --check-database
```

检查必须明确显示 v0.1.24 票据信息设置迁移已完成、数据库检查通过并允许继续部署。本版本不执行 SQL，无需运行新的迁移脚本；如显示 `❌`、v0.1.24 结构缺失、存在 `running` 匹配任务或数据库连接异常，不要启动新代码、手工补字段、执行旧迁移或运行 `drizzle schema push`，保留 v0.1.24 应用并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.25-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.25-local.tar.gz \
  2>&1 | tee deploy-v0.1.25-local.log
pm2 save
grep -q '"version": "0.1.25"' package.json
grep -q '票据管理系统 v0.1.25-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用登录账号检查数据面板不再显示“业务概览”、提示文案和“票据数量”，三项统计卡片和年度选择仍正常；开票记录状态列居中，胶囊文字不换行。再用申请人账号提交包含至少一个可匹配订单和一个无匹配订单的订单开票请求，确认整条记录显示“匹配失败”、胶囊下出现“查看详情”，详情逐项显示匹配结果；勾选成功订单提交后应直接进入“待审核”，且未匹配订单不建立占用。

如需回退代码：

```bash
cd /home/ubuntu/ticket-platform
./deploy-update-optimized-v0.1.25-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.24-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.25-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.25-local.sh
test -x releases/deploy-update-optimized-v0.1.25-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.25-local.md
test -s docs/DEPLOY_v0.1.25-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.25-local.tar.gz 0.1.25
bash -n releases/deploy-update-optimized-v0.1.25-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.25-local.sh

scp \
  releases/ticket-platform-v0.1.25-local.tar.gz \
  releases/deploy-update-optimized-v0.1.25-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.25-local.md \
  docs/DEPLOY_v0.1.25-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.24"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.25-local.tar.gz
test -s deploy-update-optimized-v0.1.25-local.sh
test -s VERSION_SNAPSHOT_v0.1.25-local.md
test -s DEPLOY_v0.1.25-local.md
test -s ticket-platform-v0.1.24-local.tar.gz
bash -n deploy-update-optimized-v0.1.25-local.sh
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

任何检查失败都停止部署。部署前应确认服务器已有可恢复的数据库备份和 v0.1.24 应用发布包；本版本虽无 SQL，但仍会读取并复核数据库结构和运行中任务。

### 3. 数据库检查和迁移（仅针对上个版本）

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.25-local.sh
./deploy-update-optimized-v0.1.25-local.sh --check-database
```

检查必须明确显示 v0.1.24 票据信息设置迁移已完成、数据库检查通过并允许继续部署。本版本不执行 SQL，无需运行新的迁移脚本；如显示 `❌`、v0.1.24 结构缺失、存在 `running` 匹配任务或数据库连接异常，不要启动新代码、手工补字段、执行旧迁移或运行 `drizzle schema push`，保留 v0.1.24 应用并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.25-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.25-local.tar.gz \
  2>&1 | tee deploy-v0.1.25-local.log
pm2 save
grep -q '"version": "0.1.25"' package.json
grep -q '票据管理系统 v0.1.25-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用登录账号检查数据面板不再显示“业务概览”、提示文案和“票据数量”，三项统计卡片和年度选择仍正常；开票记录状态列居中，胶囊文字不换行。再用申请人账号提交包含至少一个可匹配订单和一个无匹配订单的订单开票请求，确认整条记录显示“匹配失败”、胶囊下出现“查看详情”，详情逐项显示匹配结果；勾选成功订单提交后应直接进入“待审核”，且未匹配订单不建立占用。

如需回退代码：

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.25-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.24-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```
