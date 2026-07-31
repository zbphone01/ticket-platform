# v0.1.3-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.3-local.tar.gz`：包含预构建 `dist/` 的升级发布包。
- `releases/deploy-update-optimized-v0.1.3-local.sh`：与发布包同时上传并直接执行的版本化部署脚本。
- `docs/VERSION_SNAPSHOT_v0.1.3-local.md`：本版本发布范围、验证结果和风险说明。

## 适用范围与重要说明

- 本说明适用于票据系统从 `v0.1.2-local` 升级到 `v0.1.3-local`。
- 本版本修复普通 HTTP IP 地址环境点击“人工开票”后页面空白的问题。
- 本版本不新增或修改数据库结构，不执行 SQL，也不上传数据库迁移脚本。
- 部署前必须确认 `v0.1.2-local` 的五张票据业务表已经存在；不存在或不完整时停止部署，先按 `docs/DEPLOY_v0.1.2-local.md` 完成基础迁移。
- 本版本没有新增、删除或升级 npm 依赖；锁文件版本号变化会使部署脚本重新执行一次 `npm ci --omit=dev`。
- 本版本不新增环境变量，继续复用认账平台的 `DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 部署脚本负责应用文件、依赖、PM2 启停、健康检查和失败自动回滚。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.3-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.3-local.sh
test -x releases/deploy-update-optimized-v0.1.3-local.sh
bash -n releases/deploy-update-optimized-v0.1.3-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.3-local.sh
tar -tzf releases/ticket-platform-v0.1.3-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.3-local.tar.gz | grep -Fx dist/public/index.html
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
  releases/ticket-platform-v0.1.3-local.tar.gz \
  releases/deploy-update-optimized-v0.1.3-local.sh \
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
test -s ticket-platform-v0.1.3-local.tar.gz
test -s deploy-update-optimized-v0.1.3-local.sh
bash -n deploy-update-optimized-v0.1.3-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库检查

本版本不执行 SQL。以下命令只读取数据库元数据并确认五张票据业务表全部存在；输出表名且退出码为 0 后才能部署应用。

```bash
cd /home/ubuntu/ticket-platform
node --input-type=module <<'NODE'
import "dotenv/config";
import mysql from "mysql2/promise";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
});

try {
  const [rows] = await connection.query(`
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
  if (rows.length !== 5) {
    throw new Error(`目标业务表数量不是 5：${rows.length}；请先完成 v0.1.2 基础迁移`);
  }
  console.log(rows.map((row) => row.tableName).join("\n"));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.3-local.sh
./deploy-update-optimized-v0.1.3-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.3-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，三条 `curl` 命令成功，日志中没有缺表、依赖或构建产物错误。然后在浏览器访问 `http://82.156.247.16:3002/`，使用认账平台账号登录，进入开票记录并点击“人工开票”，确认表单正常显示且页面没有变为空白。

### 8. 回退到 v0.1.2-local

部署脚本执行失败时先确认脚本已经自动恢复部署前状态。部署成功后人工验证失败时执行：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.2-local.tar.gz
test -s deploy-update-optimized-v0.1.2-local.sh
bash -n deploy-update-optimized-v0.1.2-local.sh
chmod +x deploy-update-optimized-v0.1.2-local.sh
./deploy-update-optimized-v0.1.2-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.2-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.2-local.tar.gz \
  releases/deploy-update-optimized-v0.1.2-local.sh \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

本版没有数据库变更，回退时不执行 SQL。回退到 `v0.1.2-local` 后普通 HTTP IP 地址环境可能再次出现人工开票空白页问题。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.3-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.3-local.sh
test -x releases/deploy-update-optimized-v0.1.3-local.sh
bash -n releases/deploy-update-optimized-v0.1.3-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.3-local.sh
tar -tzf releases/ticket-platform-v0.1.3-local.tar.gz | grep -Fx dist/ticketBoot.js
tar -tzf releases/ticket-platform-v0.1.3-local.tar.gz | grep -Fx dist/public/index.html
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
  releases/ticket-platform-v0.1.3-local.tar.gz \
  releases/deploy-update-optimized-v0.1.3-local.sh \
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
test -s ticket-platform-v0.1.3-local.tar.gz
test -s deploy-update-optimized-v0.1.3-local.sh
bash -n deploy-update-optimized-v0.1.3-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库检查

本版本不执行 SQL。以下命令只读取数据库元数据并确认五张票据业务表全部存在；输出表名且退出码为 0 后才能部署应用。

```bash
cd /home/administrator/ticket-platform
node --input-type=module <<'NODE'
import "dotenv/config";
import mysql from "mysql2/promise";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL 未配置");
const connection = await mysql.createConnection({
  uri: databaseUrl.replace(/^mysql2:/, "mysql:"),
});

try {
  const [rows] = await connection.query(`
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
  if (rows.length !== 5) {
    throw new Error(`目标业务表数量不是 5：${rows.length}；请先完成 v0.1.2 基础迁移`);
  }
  console.log(rows.map((row) => row.tableName).join("\n"));
} finally {
  await connection.end();
}
NODE
```

### 6. 部署应用

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.3-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.3-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.3-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 160 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/invoices/new > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，三条 `curl` 命令成功，日志中没有缺表、依赖或构建产物错误。然后在浏览器访问 `http://10.122.22.34:3002/`，使用认账平台账号登录，进入开票记录并点击“人工开票”，确认表单正常显示且页面没有变为空白。

### 8. 回退到 v0.1.2-local

部署脚本执行失败时先确认脚本已经自动恢复部署前状态。部署成功后人工验证失败时执行：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.2-local.tar.gz
test -s deploy-update-optimized-v0.1.2-local.sh
bash -n deploy-update-optimized-v0.1.2-local.sh
chmod +x deploy-update-optimized-v0.1.2-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.2-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.2-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.2-local.tar.gz \
  releases/deploy-update-optimized-v0.1.2-local.sh \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

本版没有数据库变更，回退时不执行 SQL。回退到 `v0.1.2-local` 后普通 HTTP IP 地址环境可能再次出现人工开票空白页问题。

## 功能验证清单

- 通过普通 HTTP IP 地址登录后，进入开票记录并点击“人工开票”，表单正常显示，页面不应空白。
- 人工流水开票可以按“到账日期 + 到账户名”或“银行 + 流水号”提交；提交幂等标识符合 UUID v4 格式。
- 开票记录显示真实申请和状态；等待认账、待确认和待审核状态入口可正常进入。
- 等待认账请求可以二次确认取消；待确认申请可以二次确认删除；待审核申请可以驳回或确认开票。
- 等待认账、待确认和待审核页面操作成功后返回开票记录列表。
- 数据面板仍明确标注演示数据；订单开票和退款红冲仍不应产生真实业务数据。

## 通用失败处理

- 部署过程中发生依赖、启动或健康检查错误时，脚本自动恢复本轮部署前的 `dist`、依赖和 PM2 状态。
- 脚本显示成功但人工验证失败时，按对应服务器的“回退到 v0.1.2-local”步骤执行。
- 本版本没有数据库迁移或数据结构变更，不需要执行 SQL 回退。
- 数据库检查发现目标表数量不是 5 时停止部署，不要执行 `drizzle schema push`；按 `v0.1.2-local` 部署文档完成基础迁移和校验。
