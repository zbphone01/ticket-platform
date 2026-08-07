# v0.1.16-local 部署说明

## 文件、适用范围与前置条件

- 发布包：`releases/ticket-platform-v0.1.16-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.16-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.16-local.md`
- 部署文档：`docs/DEPLOY_v0.1.16-local.md`
- 共享库主迁移：`migrate-v0.1.16-order-fact-lookup.sql`
- 独立旧票据库可选清理：`migrate-v0.1.16-drop-recognized-invoice-projection.sql`
- 迁移执行器：`scripts/migrate-v0.1.16.mjs`
- 升级范围：仅适用于票据系统 `v0.1.15-local` 和认账平台 `v10.70-local`。更早版本必须先按历史部署文档逐版升级。
- 认账平台前置：必须先发布 `v10.71-local` 并执行 `migrate-v10.71-order-invoice-fields.sql`。认账平台的发布包、脚本和操作步骤不在本票据发布包中，必须使用认账项目同版本的 `docs/DEPLOY_v10.71-local.md`。
- npm 依赖、端口、Cookie、PM2 名称和必需环境变量不变。新代码不再读取 `TICKET_DATABASE_URL`；如它指向独立旧票据库，迁移结束前先保留该配置，以便清理旧投影表。

## 必须遵守的发布顺序

1. 停止票据 `v0.1.15-local`，并保持关闭。
2. 对共享 `finance_recon` 数据库做可恢复的完整备份；如旧 `TICKET_DATABASE_URL` 指向其他库，同时备份该库。备份至少必须覆盖认账 v10.71 受影响表、`invoice_recognized_projection_jobs`、`invoice_order_claims`、`invoice_match_tasks`、`recognized_invoice_orders` 及其月归档表。必须记录已验证可恢复的备份 ID；没有完整备份不得继续。
3. 按认账项目 `docs/DEPLOY_v10.71-local.md` 完成认账数据库迁移和应用发布。完成后可启动 `finance-platform`，但不得重新启动票据 `v0.1.15-local`。
4. 在票据目录执行 `node scripts/migrate-v0.1.16.mjs --migrate`。执行器会先验证认账 v10.71 字段，再一次性执行共享库主迁移；只有旧 `TICKET_DATABASE_URL` 指向不同数据库时，才执行额外清理。
5. 执行票据部署脚本的 `--check-database`，通过后才部署票据 `v0.1.16-local`。

`migrate-v0.1.16-order-fact-lookup.sql` 含有非幂等 `ALTER TABLE ... ADD COLUMN`，不得手工重复执行。版本化执行器若报告“部分迁移状态”，必须保持票据应用停止，用迁移前备份恢复后再重试；不得绕过检查或手工补执行剩余 SQL。

## 测试服务器1

### 1. 本地校验与上传

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.16-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.16-local.sh
test -x releases/deploy-update-optimized-v0.1.16-local.sh
test -s migrate-v0.1.16-order-fact-lookup.sql
test -s migrate-v0.1.16-drop-recognized-invoice-projection.sql
test -s scripts/migrate-v0.1.16.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.16-local.md
test -s docs/DEPLOY_v0.1.16-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.16-local.tar.gz 0.1.16 \
  migrate-v0.1.16-order-fact-lookup.sql \
  migrate-v0.1.16-drop-recognized-invoice-projection.sql \
  scripts/migrate-v0.1.16.mjs
bash -n releases/deploy-update-optimized-v0.1.16-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.16-local.sh

scp \
  releases/ticket-platform-v0.1.16-local.tar.gz \
  releases/deploy-update-optimized-v0.1.16-local.sh \
  migrate-v0.1.16-order-fact-lookup.sql \
  migrate-v0.1.16-drop-recognized-invoice-projection.sql \
  scripts/migrate-v0.1.16.mjs \
  docs/VERSION_SNAPSHOT_v0.1.16-local.md \
  docs/DEPLOY_v0.1.16-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 环境和上一版本检查

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.15"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.16-local.tar.gz
test -s deploy-update-optimized-v0.1.16-local.sh
test -s migrate-v0.1.16-order-fact-lookup.sql
test -s migrate-v0.1.16-drop-recognized-invoice-projection.sql
test -s migrate-v0.1.16.mjs
test -s VERSION_SNAPSHOT_v0.1.16-local.md
test -s DEPLOY_v0.1.16-local.md
bash -n deploy-update-optimized-v0.1.16-local.sh
node --check migrate-v0.1.16.mjs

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

任何检查失败都先停止，不得跨版本、替换数据库地址或跳过文件和资源检查。

### 3. 停止票据、备份并完成认账 v10.71

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
pm2 jlist | node -e '
let value="";process.stdin.on("data",c=>value+=c).on("end",()=>{
  const app=JSON.parse(value).find(item=>item.name==="ticket-platform");
  if (app?.pm2_env?.status==="online") process.exit(1);
});'
pm2 status
```

票据停止后，使用现有数据库备份机制完成本文档要求的共享库和可选独立旧票据库备份，校验备份可恢复并记录备份 ID。然后在 `/home/ubuntu/finance-platform` 严格按认账项目 `docs/DEPLOY_v10.71-local.md` 执行 `migrate-v10.71-order-invoice-fields.sql` 并部署认账 `v10.71-local`。认账完成后执行：

```bash
cd /home/ubuntu/finance-platform
test -s migrate-v10.71-order-invoice-fields.sql
test -s docs/DEPLOY_v10.71-local.md
grep -q 'v10.71-local' docs/finance-recon-SKILL.md
pm2 describe finance-platform > /dev/null
pm2 logs finance-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3001/ > /dev/null

cd /home/ubuntu/ticket-platform
pm2 jlist | node -e '
let value="";process.stdin.on("data",c=>value+=c).on("end",()=>{
  const app=JSON.parse(value).find(item=>item.name==="ticket-platform");
  if (app?.pm2_env?.status==="online") process.exit(1);
});'
```

认账迁移完成后，不得启动票据 `v0.1.15-local`。

### 4. 执行票据数据库迁移

```bash
cd /home/ubuntu/ticket-platform
mkdir -p scripts
cp migrate-v0.1.16.mjs scripts/migrate-v0.1.16.mjs
node scripts/migrate-v0.1.16.mjs --check
node scripts/migrate-v0.1.16.mjs --migrate
node scripts/migrate-v0.1.16.mjs --check

chmod +x deploy-update-optimized-v0.1.16-local.sh
./deploy-update-optimized-v0.1.16-local.sh --check-database
```

`--migrate` 必须最终显示共享库主迁移完成，并明确说明独立旧票据库是已清理、同库无需清理或未配置。如旧独立票据库连接已从 `.env` 删除，必须先用 `LEGACY_TICKET_DATABASE_URL` 临时传入该连接后再执行；不得跳过已知独立库的清理。任一步报错时保持票据应用停止。

### 5. 部署票据代码并验证

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.16-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.16-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.16-local.tar.gz \
  2>&1 | tee deploy-v0.1.16-local.log

grep -q '"version": "0.1.16"' package.json
grep -q '票据管理系统 v0.1.16-local' docs/ticket-platform-SKILL.md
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

使用申请人和财务测试账号完成：

1. 分别用订单号、其他订单号1、其他订单号2查询可开票样本，确认匹配到正确明细。
2. 用一个对应多条明细的输入号提交，确认所有候选进入待确认，由用户选择。
3. 混合提交已开票和可开票订单，确认已开票项置灰、不可选并显示“已开票”胶囊，可开票项可继续提交。
4. 确认唯一可开票候选可自动进入待审核；每条订单只能按全额开票，重复开票被阻止。
5. 以 2026 年 8 月为例，验证 `2024-08-01` 及之后的订单可查，更早的订单不查询且不遍历更早归档表。
6. 检查 `invoice_order_lookup_tasks` 状态收敛、`invoice_match_tasks` 不再承载订单任务，PM2 日志无重任务锁、队列租约、归档或事实回读异常。

### 6. 回退

本版本不能只回退票据应用包。回退前必须确认保留了 `ticket-platform-v0.1.15-local.tar.gz`、`deploy-update-optimized-v0.1.15-local.sh`、认账 v10.70 的发布产物，以及认账 v10.71 迁移前的完整数据库备份。停止两套应用，恢复数据库备份，然后先按认账 v10.71 部署文档回退认账 v10.70，再执行：

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
pm2 stop finance-platform

# 在此处通过已验证的备份 ID 恢复共享库和独立旧票据库，
# 并完成认账 v10.70 应用回退后，才继续下列命令。

test -s ticket-platform-v0.1.15-local.tar.gz
test -s deploy-update-optimized-v0.1.15-local.sh
chmod +x deploy-update-optimized-v0.1.15-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.15-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.15-local.tar.gz \
  2>&1 | tee rollback-v0.1.15-local.log

grep -q '"version": "0.1.15"' package.json
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退必须使用 `v0.1.15` 的独立部署脚本；`v0.1.16` 脚本会按新表结构检查，不能用于恢复后的旧数据库。没有完整备份时禁止回退数据库或旧应用，应保持 v10.71/v0.1.16 结构并向前修复。

## 测试服务器2

### 1. 本地校验与上传

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.16-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.16-local.sh
test -x releases/deploy-update-optimized-v0.1.16-local.sh
test -s migrate-v0.1.16-order-fact-lookup.sql
test -s migrate-v0.1.16-drop-recognized-invoice-projection.sql
test -s scripts/migrate-v0.1.16.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.16-local.md
test -s docs/DEPLOY_v0.1.16-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.16-local.tar.gz 0.1.16 \
  migrate-v0.1.16-order-fact-lookup.sql \
  migrate-v0.1.16-drop-recognized-invoice-projection.sql \
  scripts/migrate-v0.1.16.mjs
bash -n releases/deploy-update-optimized-v0.1.16-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.16-local.sh

scp \
  releases/ticket-platform-v0.1.16-local.tar.gz \
  releases/deploy-update-optimized-v0.1.16-local.sh \
  migrate-v0.1.16-order-fact-lookup.sql \
  migrate-v0.1.16-drop-recognized-invoice-projection.sql \
  scripts/migrate-v0.1.16.mjs \
  docs/VERSION_SNAPSHOT_v0.1.16-local.md \
  docs/DEPLOY_v0.1.16-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 环境和上一版本检查

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.15"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.16-local.tar.gz
test -s deploy-update-optimized-v0.1.16-local.sh
test -s migrate-v0.1.16-order-fact-lookup.sql
test -s migrate-v0.1.16-drop-recognized-invoice-projection.sql
test -s migrate-v0.1.16.mjs
test -s VERSION_SNAPSHOT_v0.1.16-local.md
test -s DEPLOY_v0.1.16-local.md
bash -n deploy-update-optimized-v0.1.16-local.sh
node --check migrate-v0.1.16.mjs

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

任何检查失败都先停止，不得跨版本、替换数据库地址或跳过文件和资源检查。

### 3. 停止票据、备份并完成认账 v10.71

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
pm2 jlist | node -e '
let value="";process.stdin.on("data",c=>value+=c).on("end",()=>{
  const app=JSON.parse(value).find(item=>item.name==="ticket-platform");
  if (app?.pm2_env?.status==="online") process.exit(1);
});'
pm2 status
```

票据停止后，使用现有数据库备份机制完成本文档要求的共享库和可选独立旧票据库备份，校验备份可恢复并记录备份 ID。然后在 `/home/administrator/finance-platform` 严格按认账项目 `docs/DEPLOY_v10.71-local.md` 执行 `migrate-v10.71-order-invoice-fields.sql` 并部署认账 `v10.71-local`。认账完成后执行：

```bash
cd /home/administrator/finance-platform
test -s migrate-v10.71-order-invoice-fields.sql
test -s docs/DEPLOY_v10.71-local.md
grep -q 'v10.71-local' docs/finance-recon-SKILL.md
pm2 describe finance-platform > /dev/null
pm2 logs finance-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3001/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3001/ > /dev/null

cd /home/administrator/ticket-platform
pm2 jlist | node -e '
let value="";process.stdin.on("data",c=>value+=c).on("end",()=>{
  const app=JSON.parse(value).find(item=>item.name==="ticket-platform");
  if (app?.pm2_env?.status==="online") process.exit(1);
});'
```

认账迁移完成后，不得启动票据 `v0.1.15-local`。

### 4. 执行票据数据库迁移

```bash
cd /home/administrator/ticket-platform
mkdir -p scripts
cp migrate-v0.1.16.mjs scripts/migrate-v0.1.16.mjs
node scripts/migrate-v0.1.16.mjs --check
node scripts/migrate-v0.1.16.mjs --migrate
node scripts/migrate-v0.1.16.mjs --check

chmod +x deploy-update-optimized-v0.1.16-local.sh
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.16-local.sh --check-database
```

`--migrate` 必须最终显示共享库主迁移完成，并明确说明独立旧票据库是已清理、同库无需清理或未配置。如旧独立票据库连接已从 `.env` 删除，必须先用 `LEGACY_TICKET_DATABASE_URL` 临时传入该连接后再执行；不得跳过已知独立库的清理。任一步报错时保持票据应用停止。

### 5. 部署票据代码并验证

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.16-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.16-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.16-local.tar.gz \
  2>&1 | tee deploy-v0.1.16-local.log

grep -q '"version": "0.1.16"' package.json
grep -q '票据管理系统 v0.1.16-local' docs/ticket-platform-SKILL.md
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

使用申请人和财务测试账号完成：

1. 分别用订单号、其他订单号1、其他订单号2查询可开票样本，确认匹配到正确明细。
2. 用一个对应多条明细的输入号提交，确认所有候选进入待确认，由用户选择。
3. 混合提交已开票和可开票订单，确认已开票项置灰、不可选并显示“已开票”胶囊，可开票项可继续提交。
4. 确认唯一可开票候选可自动进入待审核；每条订单只能按全额开票，重复开票被阻止。
5. 以 2026 年 8 月为例，验证 `2024-08-01` 及之后的订单可查，更早的订单不查询且不遍历更早归档表。
6. 检查 `invoice_order_lookup_tasks` 状态收敛、`invoice_match_tasks` 不再承载订单任务，PM2 日志无重任务锁、队列租约、归档或事实回读异常。

### 6. 回退

本版本不能只回退票据应用包。回退前必须确认保留了 `ticket-platform-v0.1.15-local.tar.gz`、`deploy-update-optimized-v0.1.15-local.sh`、认账 v10.70 的发布产物，以及认账 v10.71 迁移前的完整数据库备份。停止两套应用，恢复数据库备份，然后先按认账 v10.71 部署文档回退认账 v10.70，再执行：

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
pm2 stop finance-platform

# 在此处通过已验证的备份 ID 恢复共享库和独立旧票据库，
# 并完成认账 v10.70 应用回退后，才继续下列命令。

test -s ticket-platform-v0.1.15-local.tar.gz
test -s deploy-update-optimized-v0.1.15-local.sh
chmod +x deploy-update-optimized-v0.1.15-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.15-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.15-local.tar.gz \
  2>&1 | tee rollback-v0.1.15-local.log

grep -q '"version": "0.1.15"' package.json
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

回退必须使用 `v0.1.15` 的独立部署脚本；`v0.1.16` 脚本会按新表结构检查，不能用于恢复后的旧数据库。没有完整备份时禁止回退数据库或旧应用，应保持 v10.71/v0.1.16 结构并向前修复。
