# v0.1.0-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.0-local.tar.gz`：包含预构建 `dist/` 的基础框架部署包。
- `releases/deploy-update-optimized-v0.1.0-local.sh`：与部署包同时上传并直接执行的版本化部署脚本。
- `docs/VERSION_SNAPSHOT_v0.1.0-local.md`：本版本发布范围、验证结果和风险说明。

## 重要说明

- 本说明适用于票据系统首次部署 `v0.1.0-local`；数据面板、开票记录和退款红冲仍为占位页面。
- 本版本没有数据库结构变化或 SQL 迁移脚本，不执行 SQL，也不执行 `drizzle schema push`。
- 票据系统复用认账平台的 `users`、`sessions`、`DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 首次部署缺少 `node_modules` 时，部署脚本在暂存目录执行 `npm ci --omit=dev`，服务器必须能够访问 npm 软件源。
- 部署脚本负责停止、启动、健康检查和失败回滚，不需要提前手工停止 PM2 应用。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.0-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.0-local.sh
bash -n releases/deploy-update-optimized-v0.1.0-local.sh
```

### 2. 准备服务器目录

```bash
ssh ubuntu@82.156.247.16
mkdir -p /home/ubuntu/ticket-platform
test -f /home/ubuntu/finance-platform/.env
exit
```

确认认账平台 `.env` 存在；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.0-local.tar.gz \
  releases/deploy-update-optimized-v0.1.0-local.sh \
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
test -s ticket-platform-v0.1.0-local.tar.gz
test -s deploy-update-optimized-v0.1.0-local.sh
bash -n deploy-update-optimized-v0.1.0-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

`v0.1.0-local` 没有数据库迁移，本步骤不执行 SQL。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.0-local.sh
./deploy-update-optimized-v0.1.0-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.0-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志没有新增依赖缺失、构建产物缺失或启动失败错误。浏览器访问 `http://82.156.247.16:3002/`，使用认账平台账号验证登录、动态验证码、退出登录和三个导航入口。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.0-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.0-local.sh
bash -n releases/deploy-update-optimized-v0.1.0-local.sh
```

### 2. 准备服务器目录

```bash
ssh administrator@10.122.22.34
mkdir -p /home/administrator/ticket-platform
test -f /home/administrator/finance-platform/.env
exit
```

确认认账平台 `.env` 存在；检查失败时停止部署。

### 3. 上传文件

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.0-local.tar.gz \
  releases/deploy-update-optimized-v0.1.0-local.sh \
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
test -s ticket-platform-v0.1.0-local.tar.gz
test -s deploy-update-optimized-v0.1.0-local.sh
bash -n deploy-update-optimized-v0.1.0-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

`v0.1.0-local` 没有数据库迁移，本步骤不执行 SQL。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.0-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.0-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.0-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志没有新增依赖缺失、构建产物缺失或启动失败错误。浏览器访问 `http://10.122.22.34:3002/`，使用认账平台账号验证登录、动态验证码、退出登录和三个导航入口。

## 功能验证

- 未登录访问 `/dashboard`、`/invoices` 或 `/refunds` 时跳转到登录页。
- 使用认账平台有效账号可以登录；已启用双因素验证的账号需要输入动态验证码。
- 登录后显示当前用户名或姓名、角色名称和退出入口。
- 数据面板、开票记录和退款红冲导航可以切换，页面明确显示为待建设占位内容。
- 退出登录后会话失效并返回登录状态。

## 回退与失败处理

- 部署过程中发生依赖、启动或健康检查错误时，脚本自动恢复本轮部署前的 `dist`、依赖和 PM2 状态。
- 首次部署没有旧票据系统版本；本轮新建应用部署失败时，脚本会删除本轮创建的 PM2 应用。
- 脚本已经显示成功、但人工认证或页面验证失败时，先执行 `pm2 stop ticket-platform` 并检查日志与 `.env` 指向，不要重复部署或修改共享认证数据。
- 后续版本可使用上一版本部署包和对应独立部署脚本重新部署回退；具体命令以对应版本部署文档为准。
- 本版本没有数据库结构变化，无需执行数据库回滚。
