# v0.1.22-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.22-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.22-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.22-local.md`
- 部署文档：`docs/DEPLOY_v0.1.22-local.md`
- 升级范围：仅适用于已部署 `v0.1.21-local` 的测试服务器。更早版本必须先按历史部署文档逐版升级到 `v0.1.21-local`，不得跨过历史数据库迁移。
- 数据库：本版本不新增表、字段、索引或数据迁移，不执行 SQL。部署前仍必须使用本版本独立脚本的 `--check-database` 模式，检查已有票据业务结构、运行中任务及认账平台 `bank_accounts.id/bank_name`、`bank_flows.bank_account_id` 共享结构。
- 依赖：不新增或升级 npm 依赖。生产依赖指纹不变且服务器已有完整 `node_modules` 时，部署脚本不会仅因版本号变化执行 `npm ci`。
- 配置：不新增环境变量，不修改现有 `INVOICE_PAYMENT_VOUCHER_DIR`、端口、PM2 应用名、Cookie、数据库连接方式或启动命令。
- 回退：可使用本版本独立部署脚本回退应用到 `v0.1.21-local`，无需数据库回退，不删除银行账号、银行流水、入账结果、开票分配或支付凭证数据。

## 测试服务器1

### 1. 上传

在本地项目目录确认发布文件和版本文档完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.22-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.22-local.sh
test -x releases/deploy-update-optimized-v0.1.22-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.22-local.md
test -s docs/DEPLOY_v0.1.22-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.22-local.tar.gz 0.1.22
bash -n releases/deploy-update-optimized-v0.1.22-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.22-local.sh
tar -tzf releases/ticket-platform-v0.1.22-local.tar.gz \
  | grep -Fx 'api/lib/dashboardBankDonations.ts'
tar -tzf releases/ticket-platform-v0.1.22-local.tar.gz \
  | grep -Fx 'migrate-v0.1.21-public-platform-summary.sql'

scp \
  releases/ticket-platform-v0.1.22-local.tar.gz \
  releases/deploy-update-optimized-v0.1.22-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.22-local.md \
  docs/DEPLOY_v0.1.22-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，并检查环境、发布文件、回退包、持久化目录和资源：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.21"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.22-local.tar.gz
test -s deploy-update-optimized-v0.1.22-local.sh
test -s VERSION_SNAPSHOT_v0.1.22-local.md
test -s DEPLOY_v0.1.22-local.md
test -s ticket-platform-v0.1.21-local.tar.gz
bash -n deploy-update-optimized-v0.1.22-local.sh

command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 20 || (major === 20 && minor < 9)) process.exit(1)'
free -m
df -h /home/ubuntu/ticket-platform
df -i /home/ubuntu/ticket-platform
pm2 status

grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' .env
test -d /home/ubuntu/ticket-platform-data/payment-vouchers
test -w /home/ubuntu/ticket-platform-data/payment-vouchers
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、发布文件、回退包、Node.js 版本、支付凭证目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.21-local` 升级。本版本没有 SQL 迁移，只使用部署脚本从现有 `.env` 完成统一只读检查：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.22-local.sh
./deploy-update-optimized-v0.1.22-local.sh --check-database
```

检查必须确认 `bank_accounts.id/bank_name`、`bank_flows.bank_account_id`、票据业务必需表、索引和外键完整，并明确输出“可以继续部署”。连接失败、必需结构不完整或开票查找任务处于 `running` 时停止部署；`queued`、`retry_wait` 和 `failed` 按脚本提示处理。本版本不执行 SQL，也不要重复运行任何历史迁移。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.22-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.22-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.22-local.tar.gz \
  2>&1 | tee deploy-v0.1.22-local.log
```

部署脚本通过后立即检查版本、依赖、共享结构、持久化目录、进程和构建资源：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.22"' package.json
grep -q '票据管理系统 v0.1.22-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.21-public-platform-summary.sql
test -s api/lib/dashboardBankDonations.ts
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' .env
test -w /home/ubuntu/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/dashboard > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/refunds > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务或管理员测试账号完成以下业务验证：

1. 打开数据面板，确认“银行直捐开票数据”第一列与认账平台“财务凭证信息 / 银行/到账账号”的银行一致；同一银行多个账号只显示一行，无年度数据时显示 0。
2. 分别选择当前年度和上一年度，确认收入金额等于对应年度“捐赠收入 + 银行直捐”入账结果 `split_amount` 之和，不计入其他收入类型或捐赠来源。
3. 确认开票金额等于对应年度成功流水开票分配金额，数量为去重申请数；同一银行流水有多条入账分账结果时，开票金额不得重复。
4. 确认历史空 `bank_account_id` 流水只在银行名称命中当前配置时回退归属；存在无法归属数据时，表格说明显示未归属直捐入账结果或流水开票数量。
5. 确认第一列标题为“银行”，末列标题为“年度未开票差额”，合计行与各银行行的收入、开票、数量和差额一致。
6. 同时检查公益平台开票数据仍可正常加载；两张表为不同统计维度，不直接相加。
7. 检查 PM2 日志，确认没有银行账号结构、直捐汇总查询、流水开票汇总或数据库连接异常。

回退到 `v0.1.21-local` 时不执行 SQL：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.21-local.tar.gz
test -s deploy-update-optimized-v0.1.22-local.sh
chmod +x deploy-update-optimized-v0.1.22-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.22-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.21-local.tar.gz \
  2>&1 | tee rollback-v0.1.21-local.log

grep -q '"version": "0.1.21"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后银行直捐表恢复 v0.1.21 演示数据，但数据库结构、银行账号、入账结果、开票分配和支付凭证均保留；重新部署 v0.1.22 后恢复真实汇总。

## 测试服务器2

### 1. 上传

在本地项目目录确认发布文件和版本文档完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.22-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.22-local.sh
test -x releases/deploy-update-optimized-v0.1.22-local.sh
test -s docs/VERSION_SNAPSHOT_v0.1.22-local.md
test -s docs/DEPLOY_v0.1.22-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.22-local.tar.gz 0.1.22
bash -n releases/deploy-update-optimized-v0.1.22-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.22-local.sh
tar -tzf releases/ticket-platform-v0.1.22-local.tar.gz \
  | grep -Fx 'api/lib/dashboardBankDonations.ts'
tar -tzf releases/ticket-platform-v0.1.22-local.tar.gz \
  | grep -Fx 'migrate-v0.1.21-public-platform-summary.sql'

scp \
  releases/ticket-platform-v0.1.22-local.tar.gz \
  releases/deploy-update-optimized-v0.1.22-local.sh \
  docs/VERSION_SNAPSHOT_v0.1.22-local.md \
  docs/DEPLOY_v0.1.22-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，并检查环境、发布文件、回退包、持久化目录和资源：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.21"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.22-local.tar.gz
test -s deploy-update-optimized-v0.1.22-local.sh
test -s VERSION_SNAPSHOT_v0.1.22-local.md
test -s DEPLOY_v0.1.22-local.md
test -s ticket-platform-v0.1.21-local.tar.gz
bash -n deploy-update-optimized-v0.1.22-local.sh

command -v node
command -v npm
command -v pm2
command -v timeout
command -v nice
command -v ionice
node --version
npm --version
pm2 --version
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 20 || (major === 20 && minor < 9)) process.exit(1)'
free -m
df -h /home/administrator/ticket-platform
df -i /home/administrator/ticket-platform
pm2 status

grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' .env
test -d /home/administrator/ticket-platform-data/payment-vouchers
test -w /home/administrator/ticket-platform-data/payment-vouchers
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、发布文件、回退包、Node.js 版本、支付凭证目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.21-local` 升级。本版本没有 SQL 迁移，只使用部署脚本从现有 `.env` 完成统一只读检查：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.22-local.sh
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.22-local.sh --check-database
```

检查必须确认 `bank_accounts.id/bank_name`、`bank_flows.bank_account_id`、票据业务必需表、索引和外键完整，并明确输出“可以继续部署”。连接失败、必需结构不完整或开票查找任务处于 `running` 时停止部署；`queued`、`retry_wait` 和 `failed` 按脚本提示处理。本版本不执行 SQL，也不要重复运行任何历史迁移。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径、测试服务器2应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.22-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.22-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.22-local.tar.gz \
  2>&1 | tee deploy-v0.1.22-local.log
```

部署脚本通过后立即检查版本、依赖、共享结构、持久化目录、进程和构建资源：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.22"' package.json
grep -q '票据管理系统 v0.1.22-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.21-public-platform-summary.sql
test -s api/lib/dashboardBankDonations.ts
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' .env
test -w /home/administrator/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/dashboard > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/refunds > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务或管理员测试账号完成以下业务验证：

1. 打开数据面板，确认“银行直捐开票数据”第一列与认账平台“财务凭证信息 / 银行/到账账号”的银行一致；同一银行多个账号只显示一行，无年度数据时显示 0。
2. 分别选择当前年度和上一年度，确认收入金额等于对应年度“捐赠收入 + 银行直捐”入账结果 `split_amount` 之和，不计入其他收入类型或捐赠来源。
3. 确认开票金额等于对应年度成功流水开票分配金额，数量为去重申请数；同一银行流水有多条入账分账结果时，开票金额不得重复。
4. 确认历史空 `bank_account_id` 流水只在银行名称命中当前配置时回退归属；存在无法归属数据时，表格说明显示未归属直捐入账结果或流水开票数量。
5. 确认第一列标题为“银行”，末列标题为“年度未开票差额”，合计行与各银行行的收入、开票、数量和差额一致。
6. 同时检查公益平台开票数据仍可正常加载；两张表为不同统计维度，不直接相加。
7. 检查 PM2 日志，确认没有银行账号结构、直捐汇总查询、流水开票汇总或数据库连接异常。

回退到 `v0.1.21-local` 时不执行 SQL：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.21-local.tar.gz
test -s deploy-update-optimized-v0.1.22-local.sh
chmod +x deploy-update-optimized-v0.1.22-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.22-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.21-local.tar.gz \
  2>&1 | tee rollback-v0.1.21-local.log

grep -q '"version": "0.1.21"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后银行直捐表恢复 v0.1.21 演示数据，但数据库结构、银行账号、入账结果、开票分配和支付凭证均保留；重新部署 v0.1.22 后恢复真实汇总。
