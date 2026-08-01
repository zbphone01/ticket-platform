# v0.1.5-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.5-local.tar.gz`：包含预构建 `dist/`、版本文档和全部增量迁移脚本的升级发布包。
- `releases/deploy-update-optimized-v0.1.5-local.sh`：与发布包同时上传并直接执行的版本化部署脚本。
- `migrate-v0.1.5-invoice-fuzzy-lookup.sql`：部署应用前单独执行的幂等数据库增量迁移，发布包内也保留同一文件。
- `docs/VERSION_SNAPSHOT_v0.1.5-local.md`：本版本发布范围、验证结果和风险说明。

## 适用范围与重要说明

- 本说明适用于票据系统从 `v0.1.4-local` 升级到 `v0.1.5-local`。
- 本版本新增流水模糊查找、多原始候选强制确认、确认页票据信息补录、明细认账流水禁止开票及审核页票据预览改进。
- 必须先确认 `v0.1.2` 五张基础业务表和 `v0.1.4` 的 `amount_mode` 已存在，再执行 `migrate-v0.1.5-invoice-fuzzy-lookup.sql`，验证通过后才部署新代码。
- 增量迁移新增 `lookup_mode`、`arrival_month`，扩展 `lookup_method`、`amount_mode` 枚举，并将 `title`、`tax_no`、`applicant_phone` 改为可空。脚本不修改共享的 `bank_flows`、`users` 或 `sessions`。
- 迁移可重复执行。新建字段会先检查是否存在，同时每次都会校正枚举、默认值和可空性。
- 本版本没有新增、删除或升级 npm 依赖；锁文件版本号变化会使部署脚本重新执行 `npm ci --omit=dev`。
- 本版本不新增环境变量，继续复用认账平台的 `DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 部署脚本负责应用文件、依赖、PM2 启停、健康检查和失败自动回退；数据库迁移不在部署脚本中自动执行。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.5-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.5-local.sh
test -x releases/deploy-update-optimized-v0.1.5-local.sh
test -s migrate-v0.1.5-invoice-fuzzy-lookup.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.5-local.tar.gz \
  0.1.5 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql
bash -n releases/deploy-update-optimized-v0.1.5-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.5-local.sh
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx dist/public/index.html
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx migrate-v0.1.5-invoice-fuzzy-lookup.sql
```

### 2. 准备服务器目录

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform
test -f /home/ubuntu/finance-platform/.env
node --version
npm --version
pm2 --version
exit
```

确认认账平台 `.env`、Node.js、npm 和 PM2 均可用；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.5-local.tar.gz \
  releases/deploy-update-optimized-v0.1.5-local.sh \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 4. 登录服务器并检查环境

```bash
ssh ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform

if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/ubuntu/finance-platform/.env .env
fi

test -f .env
readlink -f .env
node --version
npm --version
pm2 --version
test -s ticket-platform-v0.1.5-local.tar.gz
test -s deploy-update-optimized-v0.1.5-local.sh
test -s migrate-v0.1.5-invoice-fuzzy-lookup.sql
bash -n deploy-update-optimized-v0.1.5-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不覆盖已有环境文件。

### 5. 执行并验证数据库迁移

以下命令检查五张基础业务表和 `v0.1.4` 前置字段，执行幂等迁移，再回读本版本全部字段。命令退出码为 0 后才能部署应用。

```bash
cd /home/ubuntu/ticket-platform
node --input-type=module <<'NODE'
import "dotenv/config";
import fs from "node:fs";
import mysql from "mysql2/promise";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
  multipleStatements: true,
});

try {
  const [tables] = await connection.query(`
    SELECT table_name AS tableName
    FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND table_name IN (
        'invoice_requests',
        'invoice_match_tasks',
        'invoice_flow_candidates',
        'invoice_flow_allocations',
        'invoice_status_events'
      )
    ORDER BY table_name
  `);
  if (tables.length !== 5) {
    throw new Error(`目标业务表数量不是 5：${tables.length}；请先完成 v0.1.2 基础迁移`);
  }

  const [preconditions] = await connection.query(`
    SELECT COLUMN_TYPE AS columnType
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'amount_mode'
  `);
  if (preconditions.length !== 1) {
    throw new Error("缺少 amount_mode；请先完成 v0.1.4 增量迁移");
  }

  const sql = fs.readFileSync("migrate-v0.1.5-invoice-fuzzy-lookup.sql", "utf8");
  await connection.query(sql);

  const [columns] = await connection.query(`
    SELECT
      COLUMN_NAME AS columnName,
      COLUMN_TYPE AS columnType,
      IS_NULLABLE AS isNullable,
      COLUMN_DEFAULT AS columnDefault
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name IN (
        'lookup_mode', 'lookup_method', 'arrival_month', 'amount_mode',
        'title', 'tax_no', 'applicant_phone'
      )
    ORDER BY ORDINAL_POSITION
  `);
  const actual = Object.fromEntries(columns.map((column) => [column.columnName, column]));
  const expected = {
    lookup_mode: ["enum('exact','fuzzy')", "NO", "exact"],
    lookup_method: ["enum('account_name_date','bank_reference','account_name_month_keyword')", "NO", null],
    arrival_month: ["varchar(7)", "YES", null],
    amount_mode: ["enum('specified','full_available','unspecified')", "NO", "specified"],
    title: ["varchar(200)", "YES", null],
    tax_no: ["varchar(18)", "YES", null],
    applicant_phone: ["varchar(20)", "YES", null],
  };
  for (const [name, definition] of Object.entries(expected)) {
    const column = actual[name];
    if (
      !column
      || column.columnType !== definition[0]
      || column.isNullable !== definition[1]
      || column.columnDefault !== definition[2]
    ) {
      throw new Error(`${name} 字段定义不符合预期：${JSON.stringify(column)}`);
    }
  }

  const [modes] = await connection.query(`
    SELECT lookup_mode AS lookupMode, amount_mode AS amountMode, COUNT(*) AS recordCount
    FROM invoice_requests
    GROUP BY lookup_mode, amount_mode
    ORDER BY lookup_mode, amount_mode
  `);
  console.log(JSON.stringify({ columns, records: modes }, null, 2));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.5-local.sh
./deploy-update-optimized-v0.1.5-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.5-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 为 `online`，四条 `curl` 命令成功，日志无缺字段、依赖或构建产物错误。然后访问 `http://82.156.247.16:3002/`，完成以下浏览器验证：

- 模糊查找只需月份和到账户名关键字，提交后返回记录列表；有候选时进入待确认并可补录票据信息。
- 精确查找命中多条原始流水时进入待确认；无原始匹配时显示匹配失败。
- 到账认账流水可继续开票；明细认账流水在候选选择、确认或最终开票时被拦截。
- 审核页票据预览显示实际人民币大写、捐赠日期和 NC 项目名称，多项目名称后有“等”，窄屏下文字可完整换行。

### 8. 回退到 v0.1.4-local

部署脚本执行失败时先确认脚本已自动恢复部署前状态。部署成功后人工验证失败时，先取消或处理未完成的 `fuzzy` / `unspecified` 申请，再执行：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.4-local.tar.gz
test -s deploy-update-optimized-v0.1.4-local.sh
bash -n deploy-update-optimized-v0.1.4-local.sh
chmod +x deploy-update-optimized-v0.1.4-local.sh
./deploy-update-optimized-v0.1.4-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.4-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.4-local.tar.gz \
  releases/deploy-update-optimized-v0.1.4-local.sh \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

应用回退后保留 `v0.1.5` 新字段和扩展枚举，不执行 SQL 回退。收紧枚举、改回非空或删除字段可能丢失模糊申请数据，不作为常规回退步骤。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.5-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.5-local.sh
test -x releases/deploy-update-optimized-v0.1.5-local.sh
test -s migrate-v0.1.5-invoice-fuzzy-lookup.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.5-local.tar.gz \
  0.1.5 \
  migrate-v0.1.2-invoice-flow-queue.sql \
  migrate-v0.1.4-invoice-amount-mode.sql \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql
bash -n releases/deploy-update-optimized-v0.1.5-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.5-local.sh
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx dist/public/index.html
tar -tzf releases/ticket-platform-v0.1.5-local.tar.gz | grep -Fx migrate-v0.1.5-invoice-fuzzy-lookup.sql
```

### 2. 准备服务器目录

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform
test -f /home/administrator/finance-platform/.env
node --version
npm --version
pm2 --version
exit
```

确认认账平台 `.env`、Node.js、npm 和 PM2 均可用；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.5-local.tar.gz \
  releases/deploy-update-optimized-v0.1.5-local.sh \
  migrate-v0.1.5-invoice-fuzzy-lookup.sql \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 4. 登录服务器并检查环境

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform

if [ ! -e .env ] && [ ! -L .env ]; then
  ln -s /home/administrator/finance-platform/.env .env
fi

test -f .env
readlink -f .env
node --version
npm --version
pm2 --version
test -s ticket-platform-v0.1.5-local.tar.gz
test -s deploy-update-optimized-v0.1.5-local.sh
test -s migrate-v0.1.5-invoice-fuzzy-lookup.sql
bash -n deploy-update-optimized-v0.1.5-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不覆盖已有环境文件。

### 5. 执行并验证数据库迁移

以下命令检查五张基础业务表和 `v0.1.4` 前置字段，执行幂等迁移，再回读本版本全部字段。命令退出码为 0 后才能部署应用。

```bash
cd /home/administrator/ticket-platform
node --input-type=module <<'NODE'
import "dotenv/config";
import fs from "node:fs";
import mysql from "mysql2/promise";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
  multipleStatements: true,
});

try {
  const [tables] = await connection.query(`
    SELECT table_name AS tableName
    FROM information_schema.tables
    WHERE table_schema = DATABASE()
      AND table_name IN (
        'invoice_requests',
        'invoice_match_tasks',
        'invoice_flow_candidates',
        'invoice_flow_allocations',
        'invoice_status_events'
      )
    ORDER BY table_name
  `);
  if (tables.length !== 5) {
    throw new Error(`目标业务表数量不是 5：${tables.length}；请先完成 v0.1.2 基础迁移`);
  }

  const [preconditions] = await connection.query(`
    SELECT COLUMN_TYPE AS columnType
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'amount_mode'
  `);
  if (preconditions.length !== 1) {
    throw new Error("缺少 amount_mode；请先完成 v0.1.4 增量迁移");
  }

  const sql = fs.readFileSync("migrate-v0.1.5-invoice-fuzzy-lookup.sql", "utf8");
  await connection.query(sql);

  const [columns] = await connection.query(`
    SELECT
      COLUMN_NAME AS columnName,
      COLUMN_TYPE AS columnType,
      IS_NULLABLE AS isNullable,
      COLUMN_DEFAULT AS columnDefault
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name IN (
        'lookup_mode', 'lookup_method', 'arrival_month', 'amount_mode',
        'title', 'tax_no', 'applicant_phone'
      )
    ORDER BY ORDINAL_POSITION
  `);
  const actual = Object.fromEntries(columns.map((column) => [column.columnName, column]));
  const expected = {
    lookup_mode: ["enum('exact','fuzzy')", "NO", "exact"],
    lookup_method: ["enum('account_name_date','bank_reference','account_name_month_keyword')", "NO", null],
    arrival_month: ["varchar(7)", "YES", null],
    amount_mode: ["enum('specified','full_available','unspecified')", "NO", "specified"],
    title: ["varchar(200)", "YES", null],
    tax_no: ["varchar(18)", "YES", null],
    applicant_phone: ["varchar(20)", "YES", null],
  };
  for (const [name, definition] of Object.entries(expected)) {
    const column = actual[name];
    if (
      !column
      || column.columnType !== definition[0]
      || column.isNullable !== definition[1]
      || column.columnDefault !== definition[2]
    ) {
      throw new Error(`${name} 字段定义不符合预期：${JSON.stringify(column)}`);
    }
  }

  const [modes] = await connection.query(`
    SELECT lookup_mode AS lookupMode, amount_mode AS amountMode, COUNT(*) AS recordCount
    FROM invoice_requests
    GROUP BY lookup_mode, amount_mode
    ORDER BY lookup_mode, amount_mode
  `);
  console.log(JSON.stringify({ columns, records: modes }, null, 2));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.5-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.5-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.5-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 为 `online`，四条 `curl` 命令成功，日志无缺字段、依赖或构建产物错误。然后访问 `http://10.122.22.34:3002/`，完成以下浏览器验证：

- 模糊查找只需月份和到账户名关键字，提交后返回记录列表；有候选时进入待确认并可补录票据信息。
- 精确查找命中多条原始流水时进入待确认；无原始匹配时显示匹配失败。
- 到账认账流水可继续开票；明细认账流水在候选择、确认或最终开票时被拦截。
- 审核页票据预览显示实际人民币大写、捐赠日期和 NC 项目名称，多项目名称后有“等”，窄屏下文字可完整换行。

### 8. 回退到 v0.1.4-local

部署脚本执行失败时先确认脚本已自动恢复部署前状态。部署成功后人工验证失败时，先取消或处置未完成的 `fuzzy` / `unspecified` 申请，再执行：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.4-local.tar.gz
test -s deploy-update-optimized-v0.1.4-local.sh
bash -n deploy-update-optimized-v0.1.4-local.sh
chmod +x deploy-update-optimized-v0.1.4-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.4-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.4-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.4-local.tar.gz \
  releases/deploy-update-optimized-v0.1.4-local.sh \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

应用回退后保留 `v0.1.5` 新字段和扩展枚举，不执行 SQL 回退。收紧枚举、改回非空或删除字段可能丢失模糊申请数据，不作为常规回退步骤。
