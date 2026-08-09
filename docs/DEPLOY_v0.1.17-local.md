# v0.1.17-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.17-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.17-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.17-local.md`
- 部署文档：`docs/DEPLOY_v0.1.17-local.md`
- 升级范围：仅适用于已部署 `v0.1.16-local` 的测试服务器。更早版本必须先按对应历史部署文档升级到 `v0.1.16-local`，不得跨过历史数据库迁移。
- 数据库：本版本无数据库结构变更，不新增 SQL。第 3 步只检查 `v0.1.16-local` 已有业务表、三单号窄表字段和队列状态，不执行任何 SQL。
- 依赖与配置：不新增 npm 依赖、环境变量、端口或 PM2 配置；生产依赖指纹不变时部署脚本复用现有 `node_modules`。
- 升级效果：订单候选的三类流水号按实际名称去重展示，订单确认页直接展示认账结果的平台项目名称；开票记录精简为新的流水号和订单号列，匹配失败胶囊使用失败图标和统一重试提示。
- 回退：可直接回退应用到 `v0.1.16-local`，不回退数据库、依赖或配置。本版本写入的规范化候选与分配快照与旧代码兼容；回退只恢复旧页面展示和文案。

## 测试服务器1

### 1. 上传

在本地项目目录确认发布文件完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.17-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.17-local.sh
test -x releases/deploy-update-optimized-v0.1.17-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.17-local.md
test -s docs/DEPLOY_v0.1.17-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.17-local.tar.gz 0.1.17
bash -n releases/deploy-update-optimized-v0.1.17-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.17-local.sh

scp \
  releases/ticket-platform-v0.1.17-local.tar.gz \
  releases/deploy-update-optimized-v0.1.17-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.17-local.md \
  docs/DEPLOY_v0.1.17-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、发布文件和资源：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.16"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.17-local.tar.gz
test -s deploy-update-optimized-v0.1.17-local.sh
test -s VERSION_SNAPSHOT_v0.1.17-local.md
test -s DEPLOY_v0.1.17-local.md
bash -n deploy-update-optimized-v0.1.17-local.sh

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、文件完整性或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下检查仅适用于从 `v0.1.16-local` 升级。本版本不执行 SQL 迁移，也不得重复执行历史迁移脚本。独立部署脚本通过 Node.js 读取现有 `.env`，不会要求输入或显示数据库密码：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.17-local.sh
./deploy-update-optimized-v0.1.17-local.sh --check-database
```

检查会验证 `DATABASE_URL` 指向 `finance_user / finance_recon`，验证必需业务表、`description_field_name` 字段、订单事实直查的 `order_no / other_order_no_1 / other_order_no_2` 字段、订单专用队列和当前查找任务状态。连接失败、环境错误、必需结构不完整、新旧字段混合或存在 `running` 任务时禁止继续；`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。结果必须明确显示“可以继续部署”；否则停止。检查通过后直接执行第 4 步，不执行 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.17-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.17-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.17-local.tar.gz \
  2>&1 | tee deploy-v0.1.17-local.log
```

部署脚本通过后立即完成版本、进程、页面、接口和构建资源检查：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.17"' package.json
grep -q '票据管理系统 v0.1.17-local' docs/ticket-platform-SKILL.md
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

使用申请人和财务测试账号完成以下业务验证：

1. 选取一个能命中已认账订单明细的开票单号提交订单开票，打开订单明细确认页。确认同值单号只展示一次，名称与实际订单号、其他单号1、其他单号2字段一致，且最多展示三条。
2. 对照该明细的认账结果，确认页面展示“平台项目名称”而非“商品名称”，内容来自 `match_results.platform_project_name`；拆分认账名称不重复，缺失时显示“-”。
3. 打开开票记录，确认没有独立“银行”列；流水开票的“流水号”列按银行名称、流水号、到账户名三行显示，订单开票该列显示“-”。
4. 确认列表标题为“订单号”：订单开票只显示申请输入的订单号，流水开票显示“-”。
5. 对本人的“匹配失败”申请确认胶囊使用失败提示图标，悬浮文案为“点击进行重试”；点击后申请重新进入查找队列。使用其他账号时该状态只读。
6. 检查 PM2 日志，确认没有订单事实回读、三类流水号快照、重任务锁、队列租约或金额预占异常。

回退到 `v0.1.16-local` 不需要修改业务数据。已开票记录、候选、分配和防重占用必须保留，不执行 SQL：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.16-local.tar.gz
test -s deploy-update-optimized-v0.1.17-local.sh
chmod +x deploy-update-optimized-v0.1.17-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.17-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.16-local.tar.gz \
  2>&1 | tee rollback-v0.1.16-local.log

grep -q '"version": "0.1.16"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

本版本没有数据库迁移，回退时不执行 SQL。回退后会恢复旧版列展示、“商品名称”文案和匹配失败图标；已完成开票的业务数据不受应用回退影响。

## 测试服务器2

### 1. 上传

在本地项目目录确认发布文件完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.17-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.17-local.sh
test -x releases/deploy-update-optimized-v0.1.17-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.17-local.md
test -s docs/DEPLOY_v0.1.17-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.17-local.tar.gz 0.1.17
bash -n releases/deploy-update-optimized-v0.1.17-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.17-local.sh

scp \
  releases/ticket-platform-v0.1.17-local.tar.gz \
  releases/deploy-update-optimized-v0.1.17-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.17-local.md \
  docs/DEPLOY_v0.1.17-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、发布文件和资源：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.16"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.17-local.tar.gz
test -s deploy-update-optimized-v0.1.17-local.sh
test -s VERSION_SNAPSHOT_v0.1.17-local.md
test -s DEPLOY_v0.1.17-local.md
bash -n deploy-update-optimized-v0.1.17-local.sh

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、文件完整性或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下检查仅适用于从 `v0.1.16-local` 升级。本版本不执行 SQL 迁移，也不得重复执行历史迁移脚本。独立部署脚本通过 Node.js 读取现有 `.env`，不会要求输入或显示数据库密码：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.17-local.sh
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.17-local.sh --check-database
```

检查会验证 `DATABASE_URL` 指向 `finance_user / finance_recon`，验证必需业务表、`description_field_name` 字段、订单事实直查的 `order_no / other_order_no_1 / other_order_no_2` 字段、订单专用队列和当前查找任务状态。连接失败、环境错误、必需结构不完整、新旧字段混合或存在 `running` 任务时禁止继续；`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。结果必须明确显示“可以继续部署”；否则停止。检查通过后直接执行第 4 步，不执行 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径、测试服务器2应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.17-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.17-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.17-local.tar.gz \
  2>&1 | tee deploy-v0.1.17-local.log
```

部署脚本通过后立即完成版本、进程、页面、接口和构建资源检查：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.17"' package.json
grep -q '票据管理系统 v0.1.17-local' docs/ticket-platform-SKILL.md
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

使用申请人和财务测试账号完成以下业务验证：

1. 选取一个能命中已认账订单明细的开票单号提交订单开票，打开订单明细确认页。确认同值单号只展示一次，名称与实际订单号、其他单号1、其他单号2字段一致，且最多展示三条。
2. 对照该明细的认账结果，确认页面展示“平台项目名称”而非“商品名称”，内容来自 `match_results.platform_project_name`；拆分认账名称不重复，缺失时显示“-”。
3. 打开开票记录，确认没有独立“银行”列；流水开票的“流水号”列按银行名称、流水号、到账户名三行显示，订单开票该列显示“-”。
4. 确认列表标题为“订单号”：订单开票只显示申请输入的订单号，流水开票显示“-”。
5. 对本人的“匹配失败”申请确认胶囊使用失败提示图标，悬浮文案为“点击进行重试”；点击后申请重新进入查找队列。使用其他账号时该状态只读。
6. 检查 PM2 日志，确认没有订单事实回读、三类流水号快照、重任务锁、队列租约或金额预占异常。

回退到 `v0.1.16-local` 不需要修改业务数据。已开票记录、候选、分配和防重占用必须保留，不执行 SQL：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.16-local.tar.gz
test -s deploy-update-optimized-v0.1.17-local.sh
chmod +x deploy-update-optimized-v0.1.17-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.17-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.16-local.tar.gz \
  2>&1 | tee rollback-v0.1.16-local.log

grep -q '"version": "0.1.16"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

本版本没有数据库迁移，回退时不执行 SQL。回退后会恢复旧版列展示、“商品名称”文案和匹配失败图标；已完成开票的业务数据不受应用回退影响。
