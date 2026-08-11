# v0.1.19-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.19-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.19-local.sh`
- 数据库迁移：`migrate-v0.1.19-payment-voucher.sql`
- 迁移执行器：`scripts/migrate-v0.1.19.mjs`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.19-local.md`
- 部署文档：`docs/DEPLOY_v0.1.19-local.md`
- 升级范围：仅适用于已部署 `v0.1.18-local` 的测试服务器。更早版本必须先按历史部署文档逐版升级到 `v0.1.18-local`，不得跨过历史数据库迁移。
- 数据库：部署应用前必须执行本版本迁移。迁移只新建 `invoice_payment_vouchers` 元数据表、申请唯一索引和申请外键，不保存图片 BLOB，不修改流水、订单事实、认账结果、用户或会话数据。
- 依赖：新增生产依赖 `sharp@0.35.3`，服务器 Node.js 必须为 `>=20.9.0`。从 v0.1.18 升级时生产依赖指纹变化，部署脚本会执行受资源保护的 `npm ci --omit=dev`。
- 配置：新增 `INVOICE_PAYMENT_VOUCHER_DIR`。测试服务器1固定使用 `/home/ubuntu/ticket-platform-data/payment-vouchers`，测试服务器2固定使用 `/home/administrator/ticket-platform-data/payment-vouchers`。目录必须由应用运行用户读写、位于应用目录之外并独立备份。
- 不修改端口、PM2 应用名、Cookie、数据库连接方式或服务启动命令。
- 回退：可回退应用到 `v0.1.18-local`，但必须保留新表、凭证文件和环境变量，不执行反向 SQL。v0.1.18 不读取这些数据，重新升级后恢复可见。

## 测试服务器1

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.19-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.19-local.sh
test -x releases/deploy-update-optimized-v0.1.19-local.sh
test -s migrate-v0.1.19-payment-voucher.sql
test -s scripts/migrate-v0.1.19.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.19-local.md
test -s docs/DEPLOY_v0.1.19-local.md
node --check scripts/migrate-v0.1.19.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.19-local.tar.gz 0.1.19 \
  migrate-v0.1.19-payment-voucher.sql \
  scripts/migrate-v0.1.19.mjs
bash -n releases/deploy-update-optimized-v0.1.19-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.19-local.sh
cmp -s migrate-v0.1.19-payment-voucher.sql \
  <(tar -xOf releases/ticket-platform-v0.1.19-local.tar.gz migrate-v0.1.19-payment-voucher.sql)

scp \
  releases/ticket-platform-v0.1.19-local.tar.gz \
  releases/deploy-update-optimized-v0.1.19-local.sh \
  migrate-v0.1.19-payment-voucher.sql \
  scripts/migrate-v0.1.19.mjs \
  docs/VERSION_SNAPSHOT_v0.1.19-local.md \
  docs/DEPLOY_v0.1.19-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，检查环境、发布文件、回退包和资源，然后创建凭证持久化目录并更新环境文件：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.18"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.19-local.tar.gz
test -s deploy-update-optimized-v0.1.19-local.sh
test -s migrate-v0.1.19-payment-voucher.sql
test -s migrate-v0.1.19.mjs
test -s VERSION_SNAPSHOT_v0.1.19-local.md
test -s DEPLOY_v0.1.19-local.md
test -s ticket-platform-v0.1.18-local.tar.gz
bash -n deploy-update-optimized-v0.1.19-local.sh
node --check migrate-v0.1.19.mjs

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

install -d -m 700 /home/ubuntu/ticket-platform-data/payment-vouchers
ENV_FILE=/home/ubuntu/finance-platform/.env
if grep -q '^INVOICE_PAYMENT_VOUCHER_DIR=' "$ENV_FILE"; then
  sed -i 's#^INVOICE_PAYMENT_VOUCHER_DIR=.*#INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers#' "$ENV_FILE"
else
  printf '%s\n' 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' >> "$ENV_FILE"
fi
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' "$ENV_FILE"
test -d /home/ubuntu/ticket-platform-data/payment-vouchers
test -w /home/ubuntu/ticket-platform-data/payment-vouchers
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包、Node.js 版本、凭证持久化目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.18-local` 升级。迁移执行器从现有 `.env` 读取连接，只允许 `finance_user / finance_recon`，不显示密码。先检查 v0.1.18 基础表和运行中任务，再执行建表、回读并用当前版本部署脚本完成统一前置检查：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.19-local.sh

node migrate-v0.1.19.mjs --check
node migrate-v0.1.19.mjs --migrate
node migrate-v0.1.19.mjs --check
./deploy-update-optimized-v0.1.19-local.sh --check-database
```

迁移后必须确认 `invoice_payment_vouchers` 包含 11 个必需字段、`ipv_request_uq` 唯一索引和 `ipv_request_fk` 外键，且没有 BLOB 列。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。结构已完整时 `--migrate` 只回读并提示无需重复执行；不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.19-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.19-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.19-local.tar.gz \
  2>&1 | tee deploy-v0.1.19-local.log
```

部署脚本通过后立即检查版本、依赖、迁移、持久化目录、进程和构建资源：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.19"' package.json
grep -q '票据管理系统 v0.1.19-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.19.mjs
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.19-payment-voucher.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/ubuntu/ticket-platform-data/payment-vouchers' .env
test -w /home/ubuntu/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务/管理员测试账号完成以下业务验证：

1. 使用非支付宝、非旧财付通允许规则或打包明细的已认账正数订单号申请开票，确认可进入候选确认或待审核，未认账、退款、非正数和未完成归属日期的明细仍不可选。
2. 在人工开票备注下方选择 JPG、PNG 或 WebP 凭证，确认申请和图片均保存；输出最长边不超过 1200px、文件不超过 600 KB，持久化目录中不保存原图。
3. 在等待认账详情、待审核页和开票成功页确认申请人信息完整，支付凭证缩略图可点击打开；非申请人的运营账号不可读取，管理员和财务可读取。
4. 确认订单待审页列名为“平台项目名称”并与订单待确认页值一致；开票成功状态进入两区块成功页，“查看真票”胶囊不发起跳转。
5. 确认等待认账记录的独立文案只显示“查看详情”，详情页内申请人仍可二次确认取消。
6. 检查 PM2 日志，确认没有 `sharp` 平台依赖、凭证目录权限、元数据写入、图片解码/压缩或受保护读取异常。

回退到 `v0.1.18-local` 时保留新表、凭证文件和环境变量，不执行反向 SQL：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.18-local.tar.gz
test -s deploy-update-optimized-v0.1.19-local.sh
chmod +x deploy-update-optimized-v0.1.19-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.19-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.18-local.tar.gz \
  2>&1 | tee rollback-v0.1.18-local.log

grep -q '"version": "0.1.18"' package.json
test -d /home/ubuntu/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.18 不读取支付凭证表或文件，但不得删除这些数据；重新部署 v0.1.19 后已有凭证恢复可见。从 v0.1.19 回退时生产依赖指纹改变，脚本可能重新安装 v0.1.18 依赖，仍须保证资源和 npm 网络可用。

## 测试服务器2

### 1. 上传

在本地项目目录确认发布文件、迁移文件和执行器完整，再上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.19-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.19-local.sh
test -x releases/deploy-update-optimized-v0.1.19-local.sh
test -s migrate-v0.1.19-payment-voucher.sql
test -s scripts/migrate-v0.1.19.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.19-local.md
test -s docs/DEPLOY_v0.1.19-local.md
node --check scripts/migrate-v0.1.19.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.19-local.tar.gz 0.1.19 \
  migrate-v0.1.19-payment-voucher.sql \
  scripts/migrate-v0.1.19.mjs
bash -n releases/deploy-update-optimized-v0.1.19-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.19-local.sh
cmp -s migrate-v0.1.19-payment-voucher.sql \
  <(tar -xOf releases/ticket-platform-v0.1.19-local.tar.gz migrate-v0.1.19-payment-voucher.sql)

scp \
  releases/ticket-platform-v0.1.19-local.tar.gz \
  releases/deploy-update-optimized-v0.1.19-local.sh \
  migrate-v0.1.19-payment-voucher.sql \
  scripts/migrate-v0.1.19.mjs \
  docs/VERSION_SNAPSHOT_v0.1.19-local.md \
  docs/DEPLOY_v0.1.19-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用为紧邻上一版，检查环境、发布文件、回退包和资源，然后创建凭证持久化目录并更新环境文件：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.18"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|APP_SECRET|PORT|INVOICE_PAYMENT_VOUCHER_DIR)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.19-local.tar.gz
test -s deploy-update-optimized-v0.1.19-local.sh
test -s migrate-v0.1.19-payment-voucher.sql
test -s migrate-v0.1.19.mjs
test -s VERSION_SNAPSHOT_v0.1.19-local.md
test -s DEPLOY_v0.1.19-local.md
test -s ticket-platform-v0.1.18-local.tar.gz
bash -n deploy-update-optimized-v0.1.19-local.sh
node --check migrate-v0.1.19.mjs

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

install -d -m 700 /home/administrator/ticket-platform-data/payment-vouchers
ENV_FILE=/home/administrator/finance-platform/.env
if grep -q '^INVOICE_PAYMENT_VOUCHER_DIR=' "$ENV_FILE"; then
  sed -i 's#^INVOICE_PAYMENT_VOUCHER_DIR=.*#INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers#' "$ENV_FILE"
else
  printf '%s\n' 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' >> "$ENV_FILE"
fi
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' "$ENV_FILE"
test -d /home/administrator/ticket-platform-data/payment-vouchers
test -w /home/administrator/ticket-platform-data/payment-vouchers
```

任何检查失败都先停止部署并修复环境，不要跳过上一版本、`.env`、迁移文件、回退包、Node.js 版本、凭证持久化目录或资源检查。

### 3. 数据库检查和迁移（仅针对上个版本）

以下步骤仅适用于从 `v0.1.18-local` 升级。迁移执行器从现有 `.env` 读取连接，只允许 `finance_user / finance_recon`，不显示密码。先检查 v0.1.18 基础表和运行中任务，再执行建表、回读并用当前版本部署脚本完成统一前置检查：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.19-local.sh

node migrate-v0.1.19.mjs --check
node migrate-v0.1.19.mjs --migrate
node migrate-v0.1.19.mjs --check
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.19-local.sh --check-database
```

迁移后必须确认 `invoice_payment_vouchers` 包含 11 个必需字段、`ipv_request_uq` 唯一索引和 `ipv_request_fk` 外键，且没有 BLOB 列。任一命令失败或最终未明确显示“可以继续部署”时停止，不得跳过检查或直接切换代码。结构已完整时 `--migrate` 只回读并提示无需重复执行；不要重跑其他历史 SQL。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径、测试服务器2应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.19-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.19-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.19-local.tar.gz \
  2>&1 | tee deploy-v0.1.19-local.log
```

部署脚本通过后立即检查版本、依赖、迁移、持久化目录、进程和构建资源：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.19"' package.json
grep -q '票据管理系统 v0.1.19-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node --check scripts/migrate-v0.1.19.mjs
node --input-type=module -e "await import('sharp')"
test -s migrate-v0.1.19-payment-voucher.sql
test -s dist/public/index.html
find dist/public/assets -maxdepth 1 -type f -size +0c -print -quit | grep -q .
grep -Fx 'INVOICE_PAYMENT_VOUCHER_DIR=/home/administrator/ticket-platform-data/payment-vouchers' .env
test -w /home/administrator/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用申请人和财务/管理员测试账号完成以下业务验证：

1. 使用非支付宝、非旧财付通允许规则或打包明细的已认账正数订单号申请开票，确认可进入候选确认或待审核，未认账、退款、非正数和未完成归属日期的明细仍不可选。
2. 在人工开票备注下方选择 JPG、PNG 或 WebP 凭证，确认申请和图片均保存；输出最长边不超过 1200px、文件不超过 600 KB，持久化目录中不保存原图。
3. 在等待认账详情、待审核页和开票成功页确认申请人信息完整，支付凭证缩略图可点击打开；非申请人的运营账号不可读取，管理员和财务可读取。
4. 确认订单待审页列名为“平台项目名称”并与订单待确认页值一致；开票成功状态进入两区块成功页，“查看真票”胶囊不发起跳转。
5. 确认等待认账记录的独立文案只显示“查看详情”，详情页内申请人仍可二次确认取消。
6. 检查 PM2 日志，确认没有 `sharp` 平台依赖、凭证目录权限、元数据写入、图片解码/压缩或受保护读取异常。

回退到 `v0.1.18-local` 时保留新表、凭证文件和环境变量，不执行反向 SQL：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.18-local.tar.gz
test -s deploy-update-optimized-v0.1.19-local.sh
chmod +x deploy-update-optimized-v0.1.19-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.19-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.18-local.tar.gz \
  2>&1 | tee rollback-v0.1.18-local.log

grep -q '"version": "0.1.18"' package.json
test -d /home/administrator/ticket-platform-data/payment-vouchers
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退后 v0.1.18 不读取支付凭证表或文件，但不得删除这些数据；重新部署 v0.1.19 后已有凭证恢复可见。从 v0.1.19 回退时生产依赖指纹改变，脚本可能重新安装 v0.1.18 依赖，仍须保证资源和 npm 网络可用。
