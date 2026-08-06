# v0.1.13-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.13-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.13-local.sh`
- 数据库迁移：`migrate-v0.1.13-generic-order-no-fields.sql`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.13-local.md`
- 部署文档：`docs/DEPLOY_v0.1.13-local.md`
- 升级范围：仅适用于已部署 `v0.1.12-local` 的测试服务器。更早版本必须先按对应历史部署文档升级到 v0.1.12，不得跨过历史数据库迁移。
- 数据库：应用切换前必须在窄表目标库执行本版本迁移。配置 `TICKET_DATABASE_URL` 时使用该库，否则使用 `DATABASE_URL`；迁移热窄表和所有现存月归档窄表，并永久删除旧 `merchant_order_no` 列。
- 依赖与配置：不新增 npm 依赖、环境变量、端口或 PM2 配置；生产依赖指纹不变时部署脚本复用现有 `node_modules`。
- 停机与回退：执行迁移前停止票据平台，并先备份全部受影响窄表。迁移后不能只回退应用包；必须先恢复迁移前窄表备份，再部署 v0.1.12。

## 测试服务器1部署

### 1. 上传

在本地项目目录确认发布文件完整，再把发布包、独立部署脚本、SQL 和文档上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.13-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.13-local.sh
test -x releases/deploy-update-optimized-v0.1.13-local.sh
test -s migrate-v0.1.13-generic-order-no-fields.sql
test -s docs/VERSION_SNAPSHOT_v0.1.13-local.md
test -s docs/DEPLOY_v0.1.13-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.13-local.tar.gz 0.1.13 \
  migrate-v0.1.13-generic-order-no-fields.sql
bash -n releases/deploy-update-optimized-v0.1.13-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.13-local.sh

scp \
  releases/ticket-platform-v0.1.13-local.tar.gz \
  releases/deploy-update-optimized-v0.1.13-local.sh \
  migrate-v0.1.13-generic-order-no-fields.sql \
  docs/VERSION_SNAPSHOT_v0.1.13-local.md \
  docs/DEPLOY_v0.1.13-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、文件和部署命令：

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

test -s package.json
grep -q '"version": "0.1.12"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.13-local.tar.gz
test -s deploy-update-optimized-v0.1.13-local.sh
test -s migrate-v0.1.13-generic-order-no-fields.sql
test -s VERSION_SNAPSHOT_v0.1.13-local.md
test -s DEPLOY_v0.1.13-local.md
bash -n deploy-update-optimized-v0.1.13-local.sh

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

以下步骤只适用于从 `v0.1.12-local` 升级。先运行数据库前置检查；连接失败、数据库环境错误、必需结构不完整、窄表新旧字段混合或存在 `running` 匹配任务时，脚本会明确禁止继续。`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.13-local.sh
./deploy-update-optimized-v0.1.13-local.sh --check-database
```

只有检查明确允许继续执行 v0.1.13 迁移或确认迁移已经完成时才继续。使用现有数据库备份机制备份窄表目标库中的 `recognized_invoice_orders` 和全部 `recognized_invoice_orders_archive_YYYYMM` 表，并记录可恢复的备份标识；未完成备份时禁止执行下面的 DDL。

停止票据平台，然后使用服务器现有 `.env` 和 `mysql2` 执行独立上传的 SQL。脚本自动优先选择 `TICKET_DATABASE_URL`，未配置时使用 `DATABASE_URL`，不会在命令或输出中显示密码；执行后逐表回读新旧字段状态：

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform

node --input-type=module <<'NODE'
import fs from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

const fileEnv = parseEnv(fs.readFileSync(".env"));
const databaseUrl = (fileEnv.TICKET_DATABASE_URL || fileEnv.DATABASE_URL || "").trim();
if (!databaseUrl) throw new Error("TICKET_DATABASE_URL 和 DATABASE_URL 均未配置");

function parseSqlStatements(source) {
  let delimiter = ";";
  let buffer = [];
  const statements = [];
  for (const line of source.split(/\r?\n/)) {
    const delimiterMatch = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (delimiterMatch) {
      if (buffer.join("\n").trim()) throw new Error("DELIMITER 前存在未结束 SQL");
      delimiter = delimiterMatch[1];
      continue;
    }
    buffer.push(line);
    const joined = buffer.join("\n").trimEnd();
    if (joined.endsWith(delimiter)) {
      const statement = joined.slice(0, -delimiter.length).trim();
      if (statement) statements.push(statement);
      buffer = [];
    }
  }
  if (buffer.join("\n").trim()) throw new Error("迁移文件末尾存在未结束 SQL");
  return statements;
}

const connection = await mysql.createConnection(databaseUrl);
try {
  const sql = fs.readFileSync("migrate-v0.1.13-generic-order-no-fields.sql", "utf8");
  for (const statement of parseSqlStatements(sql)) await connection.query(statement);
  const [tables] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND (table_name = 'recognized_invoice_orders'
         OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$')`,
  );
  const [columns] = await connection.query(
    `SELECT table_name AS tableName, column_name AS columnName
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND (table_name = 'recognized_invoice_orders'
         OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$')
       AND column_name IN (
         'primary_order_no', 'financial_flow_no', 'business_flow_no', 'merchant_order_no',
         'order_no', 'other_order_no_1', 'other_order_no_2'
       )`,
  );
  if (tables.length === 0) throw new Error("未找到已认账订单窄表");
  const byTable = new Map(tables.map((row) => [String(row.tableName), new Set()]));
  for (const row of columns) byTable.get(String(row.tableName))?.add(String(row.columnName));
  const oldNames = ["primary_order_no", "financial_flow_no", "business_flow_no", "merchant_order_no"];
  const newNames = ["order_no", "other_order_no_1", "other_order_no_2"];
  const invalid = [...byTable].filter(([, names]) => (
    !newNames.every((name) => names.has(name)) || oldNames.some((name) => names.has(name))
  ));
  if (invalid.length > 0) throw new Error(`迁移回读失败：${invalid.map(([name]) => name).join("、")}`);
  console.log(`✅ v0.1.13 窄表迁移完成并回读通过：${tables.length} 张表`);
} finally {
  await connection.end();
}
NODE

pm2 status
```

迁移成功后票据进程应保持停止，立即执行第 4 步。迁移失败时不要启动 v0.1.12，也不要继续部署；先完成可重复迁移或恢复迁移前窄表备份，直至所有窄表字段状态一致。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.13-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.13-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.13-local.tar.gz \
  2>&1 | tee deploy-v0.1.13-local.log
```

部署脚本会再次检查目标版本与窄表字段一致性；检查通过后完成版本、进程、页面和接口验证：

```bash
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.13"' package.json
grep -q '票据管理系统 v0.1.13-local' docs/ticket-platform-SKILL.md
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

使用申请人账号分别用订单号、其他单号1和其他单号2查询已认账订单，确认三类单号均能命中且页面显示新名称。构造一个输入命中多条可用明细的待确认申请，勾选两条以上候选，确认去重汇总金额正确并能进入待审核；同一明细被多个输入命中时不得重复计价。再由财务账号完成审核，确认唯一占用和两年开票边界保持不变。

#### 回退到 v0.1.12-local

不能直接把 v0.1.12 包部署到新字段数据库。先停止票据平台，使用第 3 步记录的备份仅恢复 `recognized_invoice_orders` 和全部月归档窄表到迁移前字段与数据；确认所有表都有四类旧字段且没有三类新字段后，再执行以下命令。当前独立部署脚本会再次校验旧包与旧字段一致性，不满足时拒绝回退：

```bash
cd /home/ubuntu/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.12-local.tar.gz
test -s deploy-update-optimized-v0.1.13-local.sh
chmod +x deploy-update-optimized-v0.1.13-local.sh
set -o pipefail
./deploy-update-optimized-v0.1.13-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.12-local.tar.gz \
  2>&1 | tee rollback-v0.1.12-local.log

grep -q '"version": "0.1.12"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

若无法恢复迁移前窄表备份，则禁止回退到 v0.1.12；应继续使用 v0.1.13 并修复应用问题，避免旧代码访问不存在的旧字段。

## 测试服务器2部署

### 1. 上传

在本地项目目录确认发布文件完整，再把发布包、独立部署脚本、SQL 和文档上传到服务器现有应用目录：

```bash
cd /Users/zhangbin/Documents/票据系统

test -s releases/ticket-platform-v0.1.13-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.13-local.sh
test -x releases/deploy-update-optimized-v0.1.13-local.sh
test -s migrate-v0.1.13-generic-order-no-fields.sql
test -s docs/VERSION_SNAPSHOT_v0.1.13-local.md
test -s docs/DEPLOY_v0.1.13-local.md
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.13-local.tar.gz 0.1.13 \
  migrate-v0.1.13-generic-order-no-fields.sql
bash -n releases/deploy-update-optimized-v0.1.13-local.sh
cmp -s deploy-update-optimized.sh \
  releases/deploy-update-optimized-v0.1.13-local.sh

scp \
  releases/ticket-platform-v0.1.13-local.tar.gz \
  releases/deploy-update-optimized-v0.1.13-local.sh \
  migrate-v0.1.13-generic-order-no-fields.sql \
  docs/VERSION_SNAPSHOT_v0.1.13-local.md \
  docs/DEPLOY_v0.1.13-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

登录服务器，确认当前应用确为上一版本，并检查环境、文件和部署命令：

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

test -s package.json
grep -q '"version": "0.1.12"' package.json
test -e .env
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
grep -E '^(DATABASE_URL|TICKET_DATABASE_URL|APP_SECRET|PORT)=' .env \
  | sed 's/=.*/=<已配置>/'

test -s ticket-platform-v0.1.13-local.tar.gz
test -s deploy-update-optimized-v0.1.13-local.sh
test -s migrate-v0.1.13-generic-order-no-fields.sql
test -s VERSION_SNAPSHOT_v0.1.13-local.md
test -s DEPLOY_v0.1.13-local.md
bash -n deploy-update-optimized-v0.1.13-local.sh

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

以下步骤只适用于从 `v0.1.12-local` 升级。先运行数据库前置检查；连接失败、数据库环境错误、必需结构不完整、窄表新旧字段混合或存在 `running` 匹配任务时，脚本会明确禁止继续。`queued`、`retry_wait` 只作信息提示，`failed` 只作警告。

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.13-local.sh
APP_DIR=/home/administrator/ticket-platform \
./deploy-update-optimized-v0.1.13-local.sh --check-database
```

只有检查明确允许继续执行 v0.1.13 迁移或确认迁移已经完成时才继续。使用现有数据库备份机制备份窄表目标库中的 `recognized_invoice_orders` 和全部 `recognized_invoice_orders_archive_YYYYMM` 表，并记录可恢复的备份标识；未完成备份时禁止执行下面的 DDL。

停止票据平台，然后使用服务器现有 `.env` 和 `mysql2` 执行独立上传的 SQL。脚本自动优先选择 `TICKET_DATABASE_URL`，未配置时使用 `DATABASE_URL`，不会在命令或输出中显示密码；执行后逐表回读新旧字段状态：

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform

node --input-type=module <<'NODE'
import fs from "node:fs";
import { parse as parseEnv } from "dotenv";
import mysql from "mysql2/promise";

const fileEnv = parseEnv(fs.readFileSync(".env"));
const databaseUrl = (fileEnv.TICKET_DATABASE_URL || fileEnv.DATABASE_URL || "").trim();
if (!databaseUrl) throw new Error("TICKET_DATABASE_URL 和 DATABASE_URL 均未配置");

function parseSqlStatements(source) {
  let delimiter = ";";
  let buffer = [];
  const statements = [];
  for (const line of source.split(/\r?\n/)) {
    const delimiterMatch = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (delimiterMatch) {
      if (buffer.join("\n").trim()) throw new Error("DELIMITER 前存在未结束 SQL");
      delimiter = delimiterMatch[1];
      continue;
    }
    buffer.push(line);
    const joined = buffer.join("\n").trimEnd();
    if (joined.endsWith(delimiter)) {
      const statement = joined.slice(0, -delimiter.length).trim();
      if (statement) statements.push(statement);
      buffer = [];
    }
  }
  if (buffer.join("\n").trim()) throw new Error("迁移文件末尾存在未结束 SQL");
  return statements;
}

const connection = await mysql.createConnection(databaseUrl);
try {
  const sql = fs.readFileSync("migrate-v0.1.13-generic-order-no-fields.sql", "utf8");
  for (const statement of parseSqlStatements(sql)) await connection.query(statement);
  const [tables] = await connection.query(
    `SELECT table_name AS tableName
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND (table_name = 'recognized_invoice_orders'
         OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$')`,
  );
  const [columns] = await connection.query(
    `SELECT table_name AS tableName, column_name AS columnName
     FROM information_schema.columns
     WHERE table_schema = DATABASE()
       AND (table_name = 'recognized_invoice_orders'
         OR table_name REGEXP '^recognized_invoice_orders_archive_[0-9]{6}$')
       AND column_name IN (
         'primary_order_no', 'financial_flow_no', 'business_flow_no', 'merchant_order_no',
         'order_no', 'other_order_no_1', 'other_order_no_2'
       )`,
  );
  if (tables.length === 0) throw new Error("未找到已认账订单窄表");
  const byTable = new Map(tables.map((row) => [String(row.tableName), new Set()]));
  for (const row of columns) byTable.get(String(row.tableName))?.add(String(row.columnName));
  const oldNames = ["primary_order_no", "financial_flow_no", "business_flow_no", "merchant_order_no"];
  const newNames = ["order_no", "other_order_no_1", "other_order_no_2"];
  const invalid = [...byTable].filter(([, names]) => (
    !newNames.every((name) => names.has(name)) || oldNames.some((name) => names.has(name))
  ));
  if (invalid.length > 0) throw new Error(`迁移回读失败：${invalid.map(([name]) => name).join("、")}`);
  console.log(`✅ v0.1.13 窄表迁移完成并回读通过：${tables.length} 张表`);
} finally {
  await connection.end();
}
NODE

pm2 status
```

迁移成功后票据进程应保持停止，立即执行第 4 步。迁移失败时不要启动 v0.1.12，也不要继续部署；先完成可重复迁移或恢复迁移前窄表备份，直至所有窄表字段状态一致。

### 4. 部署代码

执行独立版本化脚本，并显式传入同版本发布包的绝对路径及测试服务器2的应用目录和访问地址：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.13-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.13-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.13-local.tar.gz \
  2>&1 | tee deploy-v0.1.13-local.log
```

部署脚本会再次检查目标版本与窄表字段一致性；检查通过后完成版本、进程、页面和接口验证：

```bash
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.13"' package.json
grep -q '票据管理系统 v0.1.13-local' docs/ticket-platform-SKILL.md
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

使用申请人账号分别用订单号、其他单号1和其他单号2查询已认账订单，确认三类单号均能命中且页面显示新名称。构造一个输入命中多条可用明细的待确认申请，勾选两条以上候选，确认去重汇总金额正确并能进入待审核；同一明细被多个输入命中时不得重复计价。再由财务账号完成审核，确认唯一占用和两年开票边界保持不变。

#### 回退到 v0.1.12-local

不能直接把 v0.1.12 包部署到新字段数据库。先停止票据平台，使用第 3 步记录的备份仅恢复 `recognized_invoice_orders` 和全部月归档窄表到迁移前字段与数据；确认所有表都有四类旧字段且没有三类新字段后，再执行以下命令。当前独立部署脚本会再次校验旧包与旧字段一致性，不满足时拒绝回退：

```bash
cd /home/administrator/ticket-platform
pm2 stop ticket-platform
test -s ticket-platform-v0.1.12-local.tar.gz
test -s deploy-update-optimized-v0.1.13-local.sh
chmod +x deploy-update-optimized-v0.1.13-local.sh
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.13-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.12-local.tar.gz \
  2>&1 | tee rollback-v0.1.12-local.log

grep -q '"version": "0.1.12"' package.json
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

若无法恢复迁移前窄表备份，则禁止回退到 v0.1.12；应继续使用 v0.1.13 并修复应用问题，避免旧代码访问不存在的旧字段。
