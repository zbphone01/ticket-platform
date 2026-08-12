# v0.1.21-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.21-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.21-local.sh`
- 数据库迁移：`migrate-v0.1.21-public-platform-summary.sql`
- 迁移执行器：`scripts/migrate-v0.1.21.mjs`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.21-local.md`
- 部署文档：`docs/DEPLOY_v0.1.21-local.md`
- 升级范围：仅适用于已部署 `v0.1.20-local` 的测试服务器。更早版本必须先按历史部署文档逐版升级到 `v0.1.20-local`，不得跨过历史数据库迁移。
- 数据库：部署应用前必须执行本版本迁移。迁移只新增票据侧 `invoice_platform_allocations` 并回填唯一可归属的历史成功开票，不修改认账平台的公益平台、平台项目、入账结果、流水、订单事实、用户或会话数据。
- 依赖：不新增或升级 npm 依赖。生产依赖指纹不变且服务器已有完整 `node_modules` 时，部署脚本不会仅因版本号变化执行 `npm ci`。
- 配置：不新增环境变量，不修改现有 `INVOICE_PAYMENT_VOUCHER_DIR`、端口、PM2 应用名、Cookie、数据库连接方式或启动命令。
- 回退：可回退应用到 `v0.1.20-local`，但保留新表且不执行反向 SQL。v0.1.20 不写平台归属，回退期间应暂停确认开票或接受新票据暂时缺少公益平台归属。

## 测试服务器1

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.21-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.21-local.sh
test -x releases/deploy-update-optimized-v0.1.21-local.sh
test -s migrate-v0.1.21-public-platform-summary.sql
test -s scripts/migrate-v0.1.21.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.21-local.md
test -s docs/DEPLOY_v0.1.21-local.md
node --check scripts/migrate-v0.1.21.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.21-local.tar.gz 0.1.21 \
  migrate-v0.1.21-public-platform-summary.sql \
  scripts/migrate-v0.1.21.mjs
bash -n releases/deploy-update-optimized-v0.1.21-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.21-local.sh
cmp -s migrate-v0.1.21-public-platform-summary.sql \
  <(tar -xOf releases/ticket-platform-v0.1.21-local.tar.gz migrate-v0.1.21-public-platform-summary.sql)
cmp -s scripts/migrate-v0.1.21.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.21-local.tar.gz scripts/migrate-v0.1.21.mjs)

scp \
  releases/ticket-platform-v0.1.21-local.tar.gz \
  releases/deploy-update-optimized-v0.1.21-local.sh \
  migrate-v0.1.21-public-platform-summary.sql \
  scripts/migrate-v0.1.21.mjs \
  docs/VERSION_SNAPSHOT_v0.1.21-local.md \
  docs/DEPLOY_v0.1.21-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，并检查环境、发布文件、回退包、持久化目录和资源：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.20"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.21-local.tar.gz
test -s deploy-update-optimized-v0.1.21-local.sh
test -s migrate-v0.1.21-public-platform-summary.sql
test -s migrate-v0.1.21.mjs
test -s VERSION_SNAPSHOT_v0.1.21-local.md
test -s DEPLOY_v0.1.21-local.md
test -s ticket-platform-v0.1.20-local.tar.gz
bash -n deploy-update-optimized-v0.1.21-local.sh
node --check migrate-v0.1.21.mjs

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包、Node.js 版本、支付凭证目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.20-local` 升级。迁移执行器从现有 `.env` 读取连接，只允许 `finance_user / finance_recon`，不显示密码；先检查基础表和运行中任务，再执行幂等建表、历史唯一回填和结构回读：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.21-local.sh

node migrate-v0.1.21.mjs --check
node migrate-v0.1.21.mjs --migrate
node migrate-v0.1.21.mjs --check
./deploy-update-optimized-v0.1.21-local.sh --check-database
```

迁移前 `--check` 应明确显示可以执行 v0.1.21 迁移；若意外发现表已存在，先停止并核对来源，不删除或覆盖已有归属。迁移后必须确认7个必需字段、`ipa_request_platform_uq`、`ipa_platform_request_idx`、`ipa_request_fk` 和无效分配数均通过检查。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。迁移可重复执行但不要手工修改回填结果，也不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.21-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.21-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.21-local.tar.gz \
  2>&1 | tee deploy-v0.1.21-local.log
```

部署脚本通过后立即检查版本、依赖、迁移、进程和构建资源：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.21"' package.json
grep -q '票据管理系统 v0.1.21-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.21.mjs
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.21-public-platform-summary.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' .env
test -w /home/ubuntu/ticket-platform-data/payment-vouchers
node scripts/migrate-v0.1.21.mjs --check
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/dashboard > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务或管理员测试账号完成以下业务验证：

1. 打开数据面板，分别选择当前年度和上一年度，确认公益平台第一列与认账平台当前公益平台设置一致，无数据平台显示 0，年度收入与对应入账结果 `split_amount` 汇总一致。
2. 核对订单退款按负数冲减、无法唯一关联的平台入账显示未归属提示，末列名称为“年度未开票差额”。
3. 对只涉及一个公益平台的流水或订单确认开票，确认整票金额自动归属；对涉及多个公益平台的票据，确认金额未分完时不能开票，按分合计等于票面金额后可以开票。
4. 对没有公益平台的银行直捐确认开票，确认不进入公益平台开票金额；切换年度后开票金额和数量按 `invoiced_at` 年度变化。
5. 检查 PM2 日志，确认没有公益平台汇总查询、平台项目解析、分配金额校验或数据库结构异常。

回退到 `v0.1.20-local` 时保留新表，不执行反向 SQL：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.20-local.tar.gz
test -s deploy-update-optimized-v0.1.21-local.sh
chmod +x deploy-update-optimized-v0.1.21-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.21-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.20-local.tar.gz \
  2>&1 | tee rollback-v0.1.20-local.log

grep -q '"version": "0.1.20"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.20 不读取或写入 `invoice_platform_allocations`，但不得删除该表。回退期间应暂停确认开票；如继续开票，新票据可能缺少无法自动恢复的多平台归属，重新部署 v0.1.21 前需要财务核对。

## 测试服务器2

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.21-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.21-local.sh
test -x releases/deploy-update-optimized-v0.1.21-local.sh
test -s migrate-v0.1.21-public-platform-summary.sql
test -s scripts/migrate-v0.1.21.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.21-local.md
test -s docs/DEPLOY_v0.1.21-local.md
node --check scripts/migrate-v0.1.21.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.21-local.tar.gz 0.1.21 \
  migrate-v0.1.21-public-platform-summary.sql \
  scripts/migrate-v0.1.21.mjs
bash -n releases/deploy-update-optimized-v0.1.21-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.21-local.sh
cmp -s migrate-v0.1.21-public-platform-summary.sql \
  <(tar -xOf releases/ticket-platform-v0.1.21-local.tar.gz migrate-v0.1.21-public-platform-summary.sql)
cmp -s scripts/migrate-v0.1.21.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.21-local.tar.gz scripts/migrate-v0.1.21.mjs)

scp \
  releases/ticket-platform-v0.1.21-local.tar.gz \
  releases/deploy-update-optimized-v0.1.21-local.sh \
  migrate-v0.1.21-public-platform-summary.sql \
  scripts/migrate-v0.1.21.mjs \
  docs/VERSION_SNAPSHOT_v0.1.21-local.md \
  docs/DEPLOY_v0.1.21-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，并检查环境、发布文件、回退包、持久化目录和资源：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.20"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.21-local.tar.gz
test -s deploy-update-optimized-v0.1.21-local.sh
test -s migrate-v0.1.21-public-platform-summary.sql
test -s migrate-v0.1.21.mjs
test -s VERSION_SNAPSHOT_v0.1.21-local.md
test -s DEPLOY_v0.1.21-local.md
test -s ticket-platform-v0.1.20-local.tar.gz
bash -n deploy-update-optimized-v0.1.21-local.sh
node --check migrate-v0.1.21.mjs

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

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包、Node.js 版本、支付凭证目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.20-local` 升级。迁移执行器从现有 `.env` 读取连接，只允许 `finance_user / finance_recon`，不显示密码；先检查基础表和运行中任务，再执行幂等建表、历史唯一回填和结构回读：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.21-local.sh

node migrate-v0.1.21.mjs --check
node migrate-v0.1.21.mjs --migrate
node migrate-v0.1.21.mjs --check
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.21-local.sh --check-database
```

迁移前 `--check` 应明确显示可以执行 v0.1.21 迁移；若意外发现表已存在，先停止并核对来源，不删除或覆盖已有归属。迁移后必须确认7个必需字段、`ipa_request_platform_uq`、`ipa_platform_request_idx`、`ipa_request_fk` 和无效分配数均通过检查。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。迁移可重复执行但不要手工修改回填结果，也不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径、测试服务器2应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.21-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.21-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.21-local.tar.gz \
  2>&1 | tee deploy-v0.1.21-local.log
```

部署脚本通过后立即检查版本、依赖、迁移、进程和构建资源：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.21"' package.json
grep -q '票据管理系统 v0.1.21-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.21.mjs
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.21-public-platform-summary.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' .env
test -w /home/administrator/ticket-platform-data/payment-vouchers
node scripts/migrate-v0.1.21.mjs --check
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/dashboard > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务或管理员测试账号完成以下业务验证：

1. 打开数据面板，分别选择当前年度和上一年度，确认公益平台第一列与认账平台当前公益平台设置一致，无数据平台显示 0，年度收入与对应入账结果 `split_amount` 汇总一致。
2. 核对订单退款按负数冲减、无法唯一关联的平台入账显示未归属提示，末列名称为“年度未开票差额”。
3. 对只涉及一个公益平台的流水或订单确认开票，确认整票金额自动归属；对涉及多个公益平台的票据，确认金额未分完时不能开票，按分合计等于票面金额后可以开票。
4. 对没有公益平台的银行直捐确认开票，确认不进入公益平台开票金额；切换年度后开票金额和数量按 `invoiced_at` 年度变化。
5. 检查 PM2 日志，确认没有公益平台汇总查询、平台项目解析、分配金额校验或数据库结构异常。

回退到 `v0.1.20-local` 时保留新表，不执行反向 SQL：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.20-local.tar.gz
test -s deploy-update-optimized-v0.1.21-local.sh
chmod +x deploy-update-optimized-v0.1.21-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.21-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.20-local.tar.gz \
  2>&1 | tee rollback-v0.1.20-local.log

grep -q '"version": "0.1.20"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.20 不读取或写入 `invoice_platform_allocations`，但不得删除该表。回退期间应暂停确认开票；如继续开票，新票据可能缺少无法自动恢复的多平台归属，重新部署 v0.1.21 前需要财务核对。
