# v0.1.2-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.2-local.tar.gz`：包含预构建 `dist/` 的升级发布包，不包含数据库迁移脚本。
- `releases/deploy-update-optimized-v0.1.2-local.sh`：与发布包同时上传并直接执行的版本化部署脚本。
- `docs/VERSION_SNAPSHOT_v0.1.2-local.md`：本版本发布范围、验证结果和风险说明。
- `migrate-v0.1.2-invoice-flow-queue.sql`：独立迁移文件，与发布包和更新脚本一起上传，检查后直接执行。

## 适用范围与重要说明

- 本说明适用于票据系统从 `v0.1.1-local` 升级到 `v0.1.2-local`。
- 本版本首次接入真实流水开票申请、持久化匹配队列、候选确认、金额预占、待审和实际开票金额记录。
- 部署新代码前必须在 `DATABASE_URL` 指向的 MySQL 数据库执行 `migrate-v0.1.2-invoice-flow-queue.sql`。
- 两台服务器均把数据库迁移单列为第 5 步；迁移前检查、直接执行独立 SQL 和迁移后校验全部在该步骤完成，通过后才能进入应用部署。
- 迁移只新增 `invoice_requests`、`invoice_match_tasks`、`invoice_flow_candidates`、`invoice_flow_allocations` 和 `invoice_status_events`，不修改共享 `users`、`sessions` 或 `bank_flows`。
- 从 `v0.1.1-local` 首次升级时，迁移前五张目标表应全部不存在。若已经存在 5 张，仅在确认同一数据库已执行过本版迁移后跳过；存在 1 至 4 张时必须停止并人工检查。
- 本版本没有新增、删除或升级 npm 依赖；锁文件版本号变化会使部署脚本重新执行一次 `npm ci --omit=dev`。
- 本版本不新增环境变量，继续复用认账平台的 `DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 部署脚本负责应用文件、依赖、PM2 启停、健康检查和失败自动回滚，但不会回滚 SQL 或删除业务数据。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.2-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.2-local.sh
test -s migrate-v0.1.2-invoice-flow-queue.sql
test -x releases/deploy-update-optimized-v0.1.2-local.sh
bash -n releases/deploy-update-optimized-v0.1.2-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.2-local.sh
! tar -tzf releases/ticket-platform-v0.1.2-local.tar.gz | grep -Fx migrate-v0.1.2-invoice-flow-queue.sql
```

### 2. 准备服务器目录

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform
test -f /home/ubuntu/finance-platform/.env
test -d /home/ubuntu/ticket-platform/node_modules/mysql2
test -d /home/ubuntu/ticket-platform/node_modules/dotenv
exit
```

确认认账平台 `.env` 和当前生产依赖存在；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.2-local.tar.gz \
  releases/deploy-update-optimized-v0.1.2-local.sh \
  migrate-v0.1.2-invoice-flow-queue.sql \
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
test -s ticket-platform-v0.1.2-local.tar.gz
test -s deploy-update-optimized-v0.1.2-local.sh
test -s migrate-v0.1.2-invoice-flow-queue.sql
bash -n deploy-update-optimized-v0.1.2-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

本步骤通过一个自包含命令依次完成迁移前检查、直接执行独立 SQL 和迁移后校验，不依赖前一条命令留下的 Shell 变量。当前存在 0 张目标表时执行迁移；存在 5 张时视为已经执行并跳过建表；存在 1 至 4 张时立即停止。命令成功输出五张表名后，才能进入第 6 步部署应用。

```bash
cd /home/ubuntu/ticket-platform
test -s migrate-v0.1.2-invoice-flow-queue.sql
node --input-type=module <<'NODE'
import "dotenv/config";
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
  multipleStatements: true,
});

const targetTablesQuery = `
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
`;

try {
  const [beforeRows] = await connection.query(targetTablesQuery);
  if (beforeRows.length === 0) {
    const sql = await readFile("migrate-v0.1.2-invoice-flow-queue.sql", "utf8");
    await connection.query(sql);
    console.log("v0.1.2 数据库迁移执行完成");
  } else if (beforeRows.length === 5) {
    console.log("五张目标表已存在，跳过重复建表");
  } else {
    throw new Error(`迁移前目标表数量异常：${beforeRows.length}；停止部署并人工检查`);
  }

  const [afterRows] = await connection.query(targetTablesQuery);
  if (afterRows.length !== 5) {
    throw new Error(`迁移后目标表数量不是 5：${afterRows.length}`);
  }
  console.log(afterRows.map((row) => row.tableName).join("\n"));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.2-local.sh
./deploy-update-optimized-v0.1.2-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.2-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志中流水匹配工作器正常启动且没有缺表、数据库锁、依赖或构建产物错误。浏览器访问 `http://82.156.247.16:3002/`，使用认账平台账号完成下方功能验证清单。

### 8. 回退到 v0.1.1-local

如果部署脚本执行失败，先确认脚本已经自动恢复部署前的 `dist`、依赖和 PM2 状态。若部署成功后人工验证失败，使用上一版文件执行：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.1-local.tar.gz
test -s deploy-update-optimized-v0.1.1-local.sh
bash -n deploy-update-optimized-v0.1.1-local.sh
chmod +x deploy-update-optimized-v0.1.1-local.sh
./deploy-update-optimized-v0.1.1-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.1-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.1-local.tar.gz \
  releases/deploy-update-optimized-v0.1.1-local.sh \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

回退应用时不执行 `DROP TABLE`，保留五张新增业务表及其中数据。`v0.1.1-local` 不读取这些表；如必须清理，先导出数据并由数据库管理员另行评估。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.2-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.2-local.sh
test -s migrate-v0.1.2-invoice-flow-queue.sql
test -x releases/deploy-update-optimized-v0.1.2-local.sh
bash -n releases/deploy-update-optimized-v0.1.2-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.2-local.sh
! tar -tzf releases/ticket-platform-v0.1.2-local.tar.gz | grep -Fx migrate-v0.1.2-invoice-flow-queue.sql
```

### 2. 准备服务器目录

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform
test -f /home/administrator/finance-platform/.env
test -d /home/administrator/ticket-platform/node_modules/mysql2
test -d /home/administrator/ticket-platform/node_modules/dotenv
exit
```

确认认账平台 `.env` 和当前生产依赖存在；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.2-local.tar.gz \
  releases/deploy-update-optimized-v0.1.2-local.sh \
  migrate-v0.1.2-invoice-flow-queue.sql \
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
test -s ticket-platform-v0.1.2-local.tar.gz
test -s deploy-update-optimized-v0.1.2-local.sh
test -s migrate-v0.1.2-invoice-flow-queue.sql
bash -n deploy-update-optimized-v0.1.2-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

本步骤通过一个自包含命令依次完成迁移前检查、直接执行独立 SQL 和迁移后校验，不依赖前一条命令留下的 Shell 变量。当前存在 0 张目标表时执行迁移；存在 5 张时视为已经执行并跳过建表；存在 1 至 4 张时立即停止。命令成功输出五张表名后，才能进入第 6 步部署应用。

```bash
cd /home/administrator/ticket-platform
test -s migrate-v0.1.2-invoice-flow-queue.sql
node --input-type=module <<'NODE'
import "dotenv/config";
import mysql from "mysql2/promise";
import { readFile } from "node:fs/promises";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
  multipleStatements: true,
});

const targetTablesQuery = `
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
`;

try {
  const [beforeRows] = await connection.query(targetTablesQuery);
  if (beforeRows.length === 0) {
    const sql = await readFile("migrate-v0.1.2-invoice-flow-queue.sql", "utf8");
    await connection.query(sql);
    console.log("v0.1.2 数据库迁移执行完成");
  } else if (beforeRows.length === 5) {
    console.log("五张目标表已存在，跳过重复建表");
  } else {
    throw new Error(`迁移前目标表数量异常：${beforeRows.length}；停止部署并人工检查`);
  }

  const [afterRows] = await connection.query(targetTablesQuery);
  if (afterRows.length !== 5) {
    throw new Error(`迁移后目标表数量不是 5：${afterRows.length}`);
  }
  console.log(afterRows.map((row) => row.tableName).join("\n"));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.2-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.2-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.2-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志中流水匹配工作器正常启动且没有缺表、数据库锁、依赖或构建产物错误。浏览器访问 `http://10.122.22.34:3002/`，使用认账平台账号完成下方功能验证清单。

### 8. 回退到 v0.1.1-local

如果部署脚本执行失败，先确认脚本已经自动恢复部署前的 `dist`、依赖和 PM2 状态。若部署成功后人工验证失败，使用上一版文件执行：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.1-local.tar.gz
test -s deploy-update-optimized-v0.1.1-local.sh
bash -n deploy-update-optimized-v0.1.1-local.sh
chmod +x deploy-update-optimized-v0.1.1-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.1-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.1-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.1-local.tar.gz \
  releases/deploy-update-optimized-v0.1.1-local.sh \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

回退应用时不执行 `DROP TABLE`，保留五张新增业务表及其中数据。`v0.1.1-local` 不读取这些表；如必须清理，先导出数据并由数据库管理员另行评估。

## 功能验证清单

- 未登录访问 `/dashboard`、`/invoices`、`/invoices/new`、`/invoices/1/request-confirmation`、`/invoices/1/confirm`、`/invoices/1/review` 或 `/refunds` 时进入登录状态。
- 使用认账平台有效账号可以登录；已启用双因素验证的账号需要输入动态验证码，退出后会话失效。
- 数据面板明确标注演示数据；年度选择只改变展示口径，不应误认为真实业务统计。
- 人工流水开票可以按“到账日期 + 到账户名”或“银行 + 流水号”提交，并保存申请金额、票据信息和申请人联系方式。
- 开票记录显示真实申请和状态；存在排队中、匹配中或等待认账任务时自动刷新。
- 等待认账状态进入请求确认页，只显示具体匹配问题，不显示“匹配说明：”前缀；页面没有“重新申请”按钮，申请人可以二次确认取消请求。
- 待确认状态进入候选流水页；未认账流水不能被选为开票流水，取消申请需要二次确认并删除待确认任务。
- 待审核状态进入审核页；管理员或财务人员可以驳回并返回待确认，也可以输入不超过申请金额的实际开票金额。
- 等待认账、待确认和待审核页面操作成功后返回开票记录列表。
- 部分开票后再次提交同一流水申请时，可开票金额正确扣除待审/开票中预占和历史实际开票金额。
- 订单开票仍为前端演示，退款红冲仍为占位功能，不应产生真实业务数据。

## 通用失败处理

- 部署过程中发生依赖、启动或健康检查错误时，脚本自动恢复本轮部署前的 `dist`、依赖和 PM2 状态。
- 脚本已经显示成功、但人工认证、队列或页面验证失败时，按对应服务器的“回退到 v0.1.1-local”步骤执行。
- 应用回退不删除五张新增业务表；部署脚本不回滚 SQL。保留数据可以避免丢失已经创建的申请、候选、金额预占和状态事件。
- 若迁移前发现 1 至 4 张目标表、同名表结构不一致或数据库账户没有建表权限，停止部署并由数据库管理员处理，不要执行 `drizzle schema push`。
