# v0.1.4-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.4-local.tar.gz`：包含预构建 `dist/`、版本文档和本版本迁移脚本的升级发布包。
- `releases/deploy-update-optimized-v0.1.4-local.sh`：与发布包同时上传并直接执行的版本化部署脚本。
- `migrate-v0.1.4-invoice-amount-mode.sql`：部署应用前单独执行的幂等数据库增量迁移，发布包内也保留同一文件。
- `docs/VERSION_SNAPSHOT_v0.1.4-local.md`：本版本发布范围、验证结果和风险说明。

## 适用范围与重要说明

- 本说明适用于票据系统从 `v0.1.3-local` 升级到 `v0.1.4-local`。
- 本版本调整提交成功提示、无匹配流水状态、取消申请保留、审核金额只读，并新增“申请金额留空后按流水实时剩余余额全额开票”。
- 本版本新增 `invoice_requests.amount_mode` 字段。必须先执行并验证 `migrate-v0.1.4-invoice-amount-mode.sql`，再部署应用代码。
- 增量迁移只修改票据系统自己的 `invoice_requests` 表，不修改共享的 `bank_flows`、`users` 或 `sessions`。
- 迁移脚本可重复执行；已有申请统一保持 `specified`。字段存在但类型、非空约束或默认值不正确时，验证命令会中止部署。
- 本版本没有新增、删除或升级 npm 依赖；锁文件版本号变化会使部署脚本重新执行一次 `npm ci --omit=dev`。
- 本版本不新增环境变量，继续复用认账平台的 `DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 部署脚本负责应用文件、依赖、PM2 启停、健康检查和失败自动回滚；数据库迁移不在部署脚本中自动执行。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.4-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.4-local.sh
test -x releases/deploy-update-optimized-v0.1.4-local.sh
test -s migrate-v0.1.4-invoice-amount-mode.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.4-local.tar.gz \
  0.1.4 \
  migrate-v0.1.4-invoice-amount-mode.sql
bash -n releases/deploy-update-optimized-v0.1.4-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.4-local.sh
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx dist/public/index.html
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx migrate-v0.1.4-invoice-amount-mode.sql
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
  releases/ticket-platform-v0.1.4-local.tar.gz \
  releases/deploy-update-optimized-v0.1.4-local.sh \
  migrate-v0.1.4-invoice-amount-mode.sql \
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
test -s ticket-platform-v0.1.4-local.tar.gz
test -s deploy-update-optimized-v0.1.4-local.sh
test -s migrate-v0.1.4-invoice-amount-mode.sql
bash -n deploy-update-optimized-v0.1.4-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 执行并验证数据库迁移

以下命令先确认五张票据业务表存在，再执行幂等迁移并回读 `amount_mode` 字段。输出字段定义和各金额模式记录数且退出码为 0 后才能部署应用。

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

  const sql = fs.readFileSync("migrate-v0.1.4-invoice-amount-mode.sql", "utf8");
  await connection.query(sql);

  const [columns] = await connection.query(`
    SELECT
      COLUMN_TYPE AS columnType,
      IS_NULLABLE AS isNullable,
      COLUMN_DEFAULT AS columnDefault
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'amount_mode'
  `);
  if (
    columns.length !== 1
    || columns[0].columnType !== "enum('specified','full_available')"
    || columns[0].isNullable !== "NO"
    || columns[0].columnDefault !== "specified"
  ) {
    throw new Error(`amount_mode 字段定义不符合预期：${JSON.stringify(columns)}`);
  }

  const [modes] = await connection.query(`
    SELECT amount_mode AS amountMode, COUNT(*) AS recordCount
    FROM invoice_requests
    GROUP BY amount_mode
    ORDER BY amount_mode
  `);
  console.log(JSON.stringify({ column: columns[0], records: modes }, null, 2));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.4-local.sh
./deploy-update-optimized-v0.1.4-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.4-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，四条 `curl` 命令成功，日志中没有缺字段、依赖或构建产物错误。然后在浏览器访问 `http://82.156.247.16:3002/`，按文末功能验证清单逐项检查。

### 8. 回退到 v0.1.3-local

部署脚本执行失败时先确认脚本已经自动恢复部署前状态。部署成功后人工验证失败时执行：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.3-local.tar.gz
test -s deploy-update-optimized-v0.1.3-local.sh
bash -n deploy-update-optimized-v0.1.3-local.sh
chmod +x deploy-update-optimized-v0.1.3-local.sh
./deploy-update-optimized-v0.1.3-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.3-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.3-local.tar.gz \
  releases/deploy-update-optimized-v0.1.3-local.sh \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

应用回退后保留 `amount_mode` 字段，不执行 SQL。该字段对 `v0.1.3-local` 无影响；直接删除字段可能丢失已经提交的全额模式信息，不作为常规回退步骤。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.4-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.4-local.sh
test -x releases/deploy-update-optimized-v0.1.4-local.sh
test -s migrate-v0.1.4-invoice-amount-mode.sql
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.4-local.tar.gz \
  0.1.4 \
  migrate-v0.1.4-invoice-amount-mode.sql
bash -n releases/deploy-update-optimized-v0.1.4-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.4-local.sh
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx dist/public/index.html
tar -tzf releases/ticket-platform-v0.1.4-local.tar.gz | grep -Fx migrate-v0.1.4-invoice-amount-mode.sql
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
  releases/ticket-platform-v0.1.4-local.tar.gz \
  releases/deploy-update-optimized-v0.1.4-local.sh \
  migrate-v0.1.4-invoice-amount-mode.sql \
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
test -s ticket-platform-v0.1.4-local.tar.gz
test -s deploy-update-optimized-v0.1.4-local.sh
test -s migrate-v0.1.4-invoice-amount-mode.sql
bash -n deploy-update-optimized-v0.1.4-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 执行并验证数据库迁移

以下命令先确认五张票据业务表存在，再执行幂等迁移并回读 `amount_mode` 字段。输出字段定义和各金额模式记录数且退出码为 0 后才能部署应用。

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

  const sql = fs.readFileSync("migrate-v0.1.4-invoice-amount-mode.sql", "utf8");
  await connection.query(sql);

  const [columns] = await connection.query(`
    SELECT
      COLUMN_TYPE AS columnType,
      IS_NULLABLE AS isNullable,
      COLUMN_DEFAULT AS columnDefault
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'invoice_requests'
      AND column_name = 'amount_mode'
  `);
  if (
    columns.length !== 1
    || columns[0].columnType !== "enum('specified','full_available')"
    || columns[0].isNullable !== "NO"
    || columns[0].columnDefault !== "specified"
  ) {
    throw new Error(`amount_mode 字段定义不符合预期：${JSON.stringify(columns)}`);
  }

  const [modes] = await connection.query(`
    SELECT amount_mode AS amountMode, COUNT(*) AS recordCount
    FROM invoice_requests
    GROUP BY amount_mode
    ORDER BY amount_mode
  `);
  console.log(JSON.stringify({ column: columns[0], records: modes }, null, 2));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.4-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.4-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.4-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，四条 `curl` 命令成功，日志中没有缺字段、依赖或构建产物错误。然后在浏览器访问 `http://10.122.22.34:3002/`，按文末功能验证清单逐项检查。

### 8. 回退到 v0.1.3-local

部署脚本执行失败时先确认脚本已经自动恢复部署前状态。部署成功后人工验证失败时执行：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.3-local.tar.gz
test -s deploy-update-optimized-v0.1.3-local.sh
bash -n deploy-update-optimized-v0.1.3-local.sh
chmod +x deploy-update-optimized-v0.1.3-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.3-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.3-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.3-local.tar.gz \
  releases/deploy-update-optimized-v0.1.3-local.sh \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

应用回退后保留 `amount_mode` 字段，不执行 SQL。该字段对 `v0.1.3-local` 无影响；直接删除字段可能丢失已经提交的全额模式信息，不作为常规回退步骤。

## 功能验证清单

- 人工流水开票提交成功后只显示“提交成功”弹窗；点击“确定”返回开票记录，列表顶部不再出现排队成功提示条。
- 使用不存在的到账条件提交申请时，后台处理后状态进入“匹配失败”，不会显示“等待认账”。
- 确实匹配到尚未认账的流水时仍进入“等待认账”，并保持后台自动重试。
- 待确认或等待认账申请取消后，开票记录继续展示该申请，状态为“已取消”。
- 开票审核页的“本次实际开票金额”只读，不能修改；确认开票使用申请已预占金额。
- 流水开票填写金额时按指定金额处理；金额留空时，单候选自动匹配或多候选人工确认后，按选中流水实时剩余可开票金额全额预占。
- 全额模式进入待审核后，审核页显示最终确定金额和“流水剩余全额”标识。
- 数据面板仍明确标注演示数据；订单开票和退款红冲仍不应产生真实业务数据。

## 通用失败处理

- 数据库迁移前检查发现五张基础业务表不完整时停止部署，先按 `docs/DEPLOY_v0.1.2-local.md` 完成基础迁移；不要执行 `drizzle schema push`。
- `amount_mode` 字段验证不符合预期时停止部署，不要启动 `v0.1.4-local` 应用。
- 部署过程中发生依赖、启动或健康检查错误时，脚本自动恢复本轮部署前的应用文件、依赖和 PM2 状态。
- 脚本显示成功但人工验证失败时，按对应服务器的“回退到 v0.1.3-local”步骤执行。
- 应用回退时保留新增数据库字段最安全；只有在确认不存在 `full_available` 记录、所有应用实例都已回退且明确接受金额模式信息丢失风险时，才评估手工删除字段。
