# v0.1.11-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.11-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.11-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.11-local.md`
- 部署文档：`docs/DEPLOY_v0.1.11-local.md`
- 升级范围：仅适用于已部署 `v0.1.10-local` 的测试服务器。更早版本必须先按对应历史部署文档升级到 v0.1.10，不得跨过历史数据库迁移。
- 数据库：本版本无数据库结构变更，不新增 SQL。第 3 步只检查 v0.1.10 已有表、字段和队列状态，不执行任何迁移脚本。
- 依赖与配置：不新增 npm 依赖、环境变量、端口或 PM2 配置；生产依赖指纹不变时部署脚本复用现有 `node_modules`。
- 回退：可直接回退应用到 `v0.1.10-local`，不回退数据库。回退后会恢复旧文案、提交后列表延迟刷新和 Worker 固定约 1 秒轮询行为。

## 测试服务器1部署

### 1. 上传

在本地项目目录确认发布文件完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.11-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.11-local.sh
test -x releases/deploy-update-optimized-v0.1.11-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.11-local.md
test -s docs/DEPLOY_v0.1.11-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.11-local.tar.gz 0.1.11
bash -n releases/deploy-update-optimized-v0.1.11-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.11-local.sh

scp \
  releases/ticket-platform-v0.1.11-local.tar.gz \
  releases/deploy-update-optimized-v0.1.11-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.11-local.md \
  docs/DEPLOY_v0.1.11-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境和部署命令：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.10"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.11-local.tar.gz
test -s deploy-update-optimized-v0.1.11-local.sh
test -s VERSION_SNAPSHOT_v0.1.11-local.md
test -s DEPLOY_v0.1.11-local.md
bash -n deploy-update-optimized-v0.1.11-local.sh

command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
free -m
df -h /home/ubuntu/ticket-platform
df -i /home/ubuntu/ticket-platform
pm2 status
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本和 `.env` 校验。

### 3. 数据库检查和迁移（仅针对上个版本）

以下检查只适用于从 `v0.1.10-local` 升级。本版本不执行 SQL 迁移，也不得重复执行历史迁移脚本。独立部署脚本通过 Node.js 读取现有 `.env`，不会要求输入或显示数据库密码；检查失败只返回非零状态，不会退出当前 SSH 会话。

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.11-local.sh
./deploy-update-optimized-v0.1.11-local.sh --check-database
```

检查会验证 `DATABASE_URL` 指向 `finance_user / finance_recon` 且不是沙盒库，验证必需表、v0.1.10 字段、可选票据窄表数据库连接和当前匹配任务状态。连接失败、环境错误、必需结构不完整或存在 `running` 任务时会明确提示禁止继续；`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。只有最后显示“✅ 数据库检查通过，本版本无需迁移，可以继续部署”时才执行第 4 步。

### 4. 部署代码

执行独立版本化脚本并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.11-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.11-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.11-local.tar.gz \
  2>&1 | tee deploy-v0.1.11-local.log
```

部署脚本通过后立即完成版本、进程、页面和接口检查：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.11"' package.json
grep -q '票据管理系统 v0.1.11-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'

```

使用申请人账号完成一次人工流水或订单开票验证：税号字段应显示“统一社会信用代码（个人请填写身份证号）”；提交成功并关闭弹窗后，新申请应立即出现在开票记录首行；任务随后应从“排队中”收敛到对应业务状态。检查 PM2 日志中没有连续匹配重试、命名锁或调度器错误。队列空闲时不要求每秒出现数据库查询日志。

#### 回退到 v0.1.10-local

确认旧发布包仍在应用目录，继续使用当前已验证的 v0.1.11 独立部署脚本执行回退：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.10-local.tar.gz
test -s deploy-update-optimized-v0.1.11-local.sh
chmod +x deploy-update-optimized-v0.1.11-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.11-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.10-local.tar.gz \
  2>&1 | tee rollback-v0.1.10-local.log

grep -q '"version": "0.1.10"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

本版本没有数据库迁移，回退时不执行 SQL，也不删除任何队列表记录。

## 测试服务器2部署

### 1. 上传

在本地项目目录确认发布文件完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.11-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.11-local.sh
test -x releases/deploy-update-optimized-v0.1.11-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.11-local.md
test -s docs/DEPLOY_v0.1.11-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.11-local.tar.gz 0.1.11
bash -n releases/deploy-update-optimized-v0.1.11-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.11-local.sh

scp \
  releases/ticket-platform-v0.1.11-local.tar.gz \
  releases/deploy-update-optimized-v0.1.11-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.11-local.md \
  docs/DEPLOY_v0.1.11-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境和部署命令：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.10"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.11-local.tar.gz
test -s deploy-update-optimized-v0.1.11-local.sh
test -s VERSION_SNAPSHOT_v0.1.11-local.md
test -s DEPLOY_v0.1.11-local.md
bash -n deploy-update-optimized-v0.1.11-local.sh

command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
free -m
df -h /home/administrator/ticket-platform
df -i /home/administrator/ticket-platform
pm2 status
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本和 `.env` 校验。

### 3. 数据库检查和迁移（仅针对上个版本）

以下检查只适用于从 `v0.1.10-local` 升级。本版本不执行 SQL 迁移，也不得重复执行历史迁移脚本。独立部署脚本通过 Node.js 读取现有 `.env`，不会要求输入或显示数据库密码；检查失败只返回非零状态，不会退出当前 SSH 会话。

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.11-local.sh
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.11-local.sh --check-database
```

检查会验证 `DATABASE_URL` 指向 `finance_user / finance_recon` 且不是沙盒库，验证必需表、v0.1.10 字段、可选票据窄表数据库连接和当前匹配任务状态。连接失败、环境错误、必需结构不完整或存在 `running` 任务时会明确提示禁止继续；`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。只有最后显示“✅ 数据库检查通过，本版本无需迁移，可以继续部署”时才执行第 4 步。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径及测试服务器2的应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.11-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.11-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.11-local.tar.gz \
  2>&1 | tee deploy-v0.1.11-local.log
```

部署脚本通过后立即完成版本、进程、页面和接口检查：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.11"' package.json
grep -q '票据管理系统 v0.1.11-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'

```

使用申请人账号完成一次人工流水或订单开票验证：税号字段应显示“统一社会信用代码（个人请填写身份证号）”；提交成功并关闭弹窗后，新申请应立即出现在开票记录首行；任务随后应从“排队中”收敛到对应业务状态。检查 PM2 日志中没有连续匹配重试、命名锁或调度器错误。队列空闲时不要求每秒出现数据库查询日志。

#### 回退到 v0.1.10-local

确认旧发布包仍在应用目录，继续使用当前已验证的 v0.1.11 独立部署脚本执行回退：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.10-local.tar.gz
test -s deploy-update-optimized-v0.1.11-local.sh
chmod +x deploy-update-optimized-v0.1.11-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.11-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.10-local.tar.gz \
  2>&1 | tee rollback-v0.1.10-local.log

grep -q '"version": "0.1.10"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

本版本没有数据库迁移，回退时不执行 SQL，也不删除任何队列表记录。


