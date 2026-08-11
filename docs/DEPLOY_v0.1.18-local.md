# v0.1.18-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.18-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.18-local.sh`
- 数据库迁移：`migrate-v0.1.18-refund-red-flush.sql`
- 迁移执行器：`scripts/migrate-v0.1.18.mjs`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.18-local.md`
- 部署文档：`docs/DEPLOY_v0.1.18-local.md`
- 升级范围：仅适用于已部署 `v0.1.17-local` 的测试服务器。更早版本必须先按对应历史部署文档升级到 `v0.1.17-local`，不得跨过历史数据库迁移。
- 数据库：部署应用前必须执行本版本迁移。迁移给 `invoice_requests` 增加无索引的可空 `invoice_no`，并创建退款请求、持久化查找任务和状态事件三张表；不回填历史票据号码，不修改流水、订单事实、认账、用户或会话数据。
- 依赖与配置：不新增 npm 依赖、环境变量、端口或 PM2 配置；生产依赖指纹不变时部署脚本复用现有 `node_modules`。
- 升级效果：确认开票生成 14 位模拟票据号码；新增淡红色退款列表、票据号码或订单号申请、持久化查找队列、整票审核红冲及开票记录“已红冲”联动。
- 回退：可回退应用到 `v0.1.17-local`，但保留新增字段和三张退款表，不执行反向 SQL。旧应用忽略新增结构；退款记录在重新部署 v0.1.18 后继续可见。

## 测试服务器1

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.18-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.18-local.sh
test -x releases/deploy-update-optimized-v0.1.18-local.sh
test -s migrate-v0.1.18-refund-red-flush.sql
test -s scripts/migrate-v0.1.18.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.18-local.md
test -s docs/DEPLOY_v0.1.18-local.md
node --check scripts/migrate-v0.1.18.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.18-local.tar.gz 0.1.18 \
  migrate-v0.1.18-refund-red-flush.sql \
  scripts/migrate-v0.1.18.mjs
bash -n releases/deploy-update-optimized-v0.1.18-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.18-local.sh
cmp -s migrate-v0.1.18-refund-red-flush.sql \
  <(tar -xOf releases/ticket-platform-v0.1.18-local.tar.gz migrate-v0.1.18-refund-red-flush.sql)

scp \
  releases/ticket-platform-v0.1.18-local.tar.gz \
  releases/deploy-update-optimized-v0.1.18-local.sh \
  migrate-v0.1.18-refund-red-flush.sql \
  scripts/migrate-v0.1.18.mjs \
  docs/VERSION_SNAPSHOT_v0.1.18-local.md \
  docs/DEPLOY_v0.1.18-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、发布文件、迁移文件、回退包和资源：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.17"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.18-local.tar.gz
test -s deploy-update-optimized-v0.1.18-local.sh
test -s migrate-v0.1.18-refund-red-flush.sql
test -s migrate-v0.1.18.mjs
test -s VERSION_SNAPSHOT_v0.1.18-local.md
test -s DEPLOY_v0.1.18-local.md
test -s ticket-platform-v0.1.17-local.tar.gz
bash -n deploy-update-optimized-v0.1.18-local.sh
node --check migrate-v0.1.18.mjs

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.17-local` 升级。迁移执行器通过 Node.js 读取现有 `.env`，只允许连接 `finance_user / finance_recon`，不会要求输入或显示数据库密码。先检查上一版基础表、部分迁移状态和运行中任务，再执行迁移并回读，最后使用当前版本独立部署脚本完成全部数据库前置检查：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.18-local.sh

node migrate-v0.1.18.mjs --check
node migrate-v0.1.18.mjs --migrate
node migrate-v0.1.18.mjs --check
./deploy-update-optimized-v0.1.18-local.sh --check-database
```

迁移前检查只允许 v0.1.17 基础结构完整且流水、订单查找任务均无 `running`。迁移后必须确认 `invoice_requests.invoice_no` 为可空 `varchar(20)` 且没有索引，三张退款表、八个业务索引和三个外键完整；独立部署脚本还会统一验证原有订单事实字段、退款查找队列和所有队列状态。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。迁移已完成时 `--migrate` 只回读并提示无需重复执行；不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.18-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.18-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.18-local.tar.gz \
  2>&1 | tee deploy-v0.1.18-local.log
```

部署脚本通过后立即完成版本、进程、页面、接口、迁移执行器和构建资源检查：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.18"' package.json
grep -q '票据管理系统 v0.1.18-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.18.mjs
test -s migrate-v0.1.18-refund-red-flush.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/refunds > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/refunds/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务测试账号完成以下业务验证：

1. 完成一笔流水或订单确认开票，确认开票请求主表生成 14 位数字票据号码，格式为上海日期和时间；开票记录仍显示“已开票”。
2. 在淡红色退款红冲列表点击“退款”，选择“票据号码”并填写刚生成的号码。确认提交后弹窗提示已排队，点击确认返回列表；列表操作账号和时间各占一行，后台匹配后状态变为“待审核”。
3. 使用财务或管理员账号进入审核页，确认原票据、流水或全部订单分配和未遮罩票据号码完整展示。点击审核通过后退款请求及开票记录均显示“已红冲”，并可再次进入只读详情。
4. 使用另一张包含多条订单的已开票票据，按其中任一订单号提交退款。确认只匹配 `invoice_order_claims` 已开票占用，审核页展示整张票据的全部订单，审核通过后整票红冲。
5. 使用不存在或尚未开票的订单号提交，确认请求进入“匹配失败”，不会查询或占用未开票的 `bill_details` 订单事实。
6. 使用运营账号确认可提交和查看退款申请，但“审核通过”按钮不可用；财务和管理员可审核。
7. 检查 PM2 日志，确认没有退款队列租约、唯一票据约束、订单占用归档扫描、票据号码写入或原开票详情聚合异常。

回退到 `v0.1.17-local` 时保留新增列、退款表和所有已写入审计记录，不执行反向 SQL：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.17-local.tar.gz
test -s deploy-update-optimized-v0.1.18-local.sh
chmod +x deploy-update-optimized-v0.1.18-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.18-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.17-local.tar.gz \
  2>&1 | tee rollback-v0.1.17-local.log

grep -q '"version": "0.1.17"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.17 不读取模拟票据号码和退款表，页面不展示退款红冲功能；数据库记录不得删除，重新部署 v0.1.18 后恢复可见。已经确认开票或红冲的业务记录不会因应用回退而反向变化。

## 测试服务器2

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.18-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.18-local.sh
test -x releases/deploy-update-optimized-v0.1.18-local.sh
test -s migrate-v0.1.18-refund-red-flush.sql
test -s scripts/migrate-v0.1.18.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.18-local.md
test -s docs/DEPLOY_v0.1.18-local.md
node --check scripts/migrate-v0.1.18.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.18-local.tar.gz 0.1.18 \
  migrate-v0.1.18-refund-red-flush.sql \
  scripts/migrate-v0.1.18.mjs
bash -n releases/deploy-update-optimized-v0.1.18-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.18-local.sh
cmp -s migrate-v0.1.18-refund-red-flush.sql \
  <(tar -xOf releases/ticket-platform-v0.1.18-local.tar.gz migrate-v0.1.18-refund-red-flush.sql)

scp \
  releases/ticket-platform-v0.1.18-local.tar.gz \
  releases/deploy-update-optimized-v0.1.18-local.sh \
  migrate-v0.1.18-refund-red-flush.sql \
  scripts/migrate-v0.1.18.mjs \
  docs/VERSION_SNAPSHOT_v0.1.18-local.md \
  docs/DEPLOY_v0.1.18-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、发布文件、迁移文件、回退包和资源：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.17"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.18-local.tar.gz
test -s deploy-update-optimized-v0.1.18-local.sh
test -s migrate-v0.1.18-refund-red-flush.sql
test -s migrate-v0.1.18.mjs
test -s VERSION_SNAPSHOT_v0.1.18-local.md
test -s DEPLOY_v0.1.18-local.md
test -s ticket-platform-v0.1.17-local.tar.gz
bash -n deploy-update-optimized-v0.1.18-local.sh
node --check migrate-v0.1.18.mjs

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.17-local` 升级。迁移执行器通过 Node.js 读取现有 `.env`，只允许连接 `finance_user / finance_recon`，不会要求输入或显示数据库密码。先检查上一版基础表、部分迁移状态和运行中任务，再执行迁移并回读，最后使用当前版本独立部署脚本完成全部数据库前置检查：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.18-local.sh

node migrate-v0.1.18.mjs --check
node migrate-v0.1.18.mjs --migrate
node migrate-v0.1.18.mjs --check
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.18-local.sh --check-database
```

迁移前检查只允许 v0.1.17 基础结构完整且流水、订单查找任务均无 `running`。迁移后必须确认 `invoice_requests.invoice_no` 为可空 `varchar(20)` 且没有索引，三张退款表、八个业务索引和三个外键完整；独立部署脚本还会统一验证原有订单事实字段、退款查找队列和所有队列状态。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。迁移已完成时 `--migrate` 只回读并提示无需重复执行；不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径、测试服务器2应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.18-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.18-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.18-local.tar.gz \
  2>&1 | tee deploy-v0.1.18-local.log
```

部署脚本通过后立即完成版本、进程、页面、接口、迁移执行器和构建资源检查：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.18"' package.json
grep -q '票据管理系统 v0.1.18-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.18.mjs
test -s migrate-v0.1.18-refund-red-flush.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/refunds > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/refunds/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务测试账号完成以下业务验证：

1. 完成一笔流水或订单确认开票，确认开票请求主表生成 14 位数字票据号码，格式为上海日期和时间；开票记录仍显示“已开票”。
2. 在淡红色退款红冲列表点击“退款”，选择“票据号码”并填写刚生成的号码。确认提交后弹窗提示已排队，点击确认返回列表；列表操作账号和时间各占一行，后台匹配后状态变为“待审核”。
3. 使用财务或管理员账号进入审核页，确认原票据、流水或全部订单分配和未遮罩票据号码完整展示。点击审核通过后退款请求及开票记录均显示“已红冲”，并可再次进入只读详情。
4. 使用另一张包含多条订单的已开票票据，按其中任一订单号提交退款。确认只匹配 `invoice_order_claims` 已开票占用，审核页展示整张票据的全部订单，审核通过后整票红冲。
5. 使用不存在或尚未开票的订单号提交，确认请求进入“匹配失败”，不会查询或占用未开票的 `bill_details` 订单事实。
6. 使用运营账号确认可提交和查看退款申请，但“审核通过”按钮不可用；财务和管理员可审核。
7. 检查 PM2 日志，确认没有退款队列租约、唯一票据约束、订单占用归档扫描、票据号码写入或原开票详情聚合异常。

回退到 `v0.1.17-local` 时保留新增列、退款表和所有已写入审计记录，不执行反向 SQL：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.17-local.tar.gz
test -s deploy-update-optimized-v0.1.18-local.sh
chmod +x deploy-update-optimized-v0.1.18-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.18-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.17-local.tar.gz \
  2>&1 | tee rollback-v0.1.17-local.log

grep -q '"version": "0.1.17"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.17 不读取模拟票据号码和退款表，页面不展示退款红冲功能；数据库记录不得删除，重新部署 v0.1.18 后恢复可见。已经确认开票或红冲的业务记录不会因应用回退而反向变化。
