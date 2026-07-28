# v0.1.1-local 部署说明

## 文件

- `releases/ticket-platform-v0.1.1-local.tar.gz`：包含预构建 `dist/` 的升级发布包。
- `releases/deploy-update-optimized-v0.1.1-local.sh`：与部署包同时上传并直接执行的版本化部署脚本。
- `docs/VERSION_SNAPSHOT_v0.1.1-local.md`：本版本发布范围、验证结果和风险说明。

## 适用范围与重要说明

- 本说明适用于票据系统从 `v0.1.0-local` 升级到 `v0.1.1-local`。
- 本版本增加开票记录、人工开票、票据预览和待审核页的前端静态原型，不接入真实票据业务数据。
- 本版本没有数据库结构变化或 SQL 迁移脚本，不执行 SQL，也不执行 `drizzle schema push`。
- 本版本没有新增、删除或升级 npm 依赖；锁文件因系统版本号变化而更新，部署脚本会按锁文件哈希判断是否重新安装生产依赖。
- 本版本不新增配置项，继续复用认账平台的 `users`、`sessions`、`DATABASE_URL` 和 `APP_SECRET`，不上传或覆盖服务器 `.env`。
- 发布包包含本地验证通过的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源，服务器不执行 TypeScript、Vite 或 esbuild 构建。
- 部署脚本负责停止、启动、健康检查和失败自动回滚，不需要提前手工停止 PM2 应用。

## 测试服务器1部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.1-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.1-local.sh
test -x releases/deploy-update-optimized-v0.1.1-local.sh
bash -n releases/deploy-update-optimized-v0.1.1-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.1-local.sh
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
  releases/ticket-platform-v0.1.1-local.tar.gz \
  releases/deploy-update-optimized-v0.1.1-local.sh \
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
test -s ticket-platform-v0.1.1-local.tar.gz
test -s deploy-update-optimized-v0.1.1-local.sh
bash -n deploy-update-optimized-v0.1.1-local.sh
```

`readlink -f .env` 应输出 `/home/ubuntu/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

`v0.1.1-local` 没有数据库迁移，本步骤不执行 SQL。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.1-local.sh
./deploy-update-optimized-v0.1.1-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.1-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志没有新增依赖缺失、构建产物缺失或启动失败错误。浏览器访问 `http://82.156.247.16:3002/`，使用认账平台账号验证登录、动态验证码和退出登录；进入开票记录，检查人工开票入口、开票中票据预览、ID `1` 流水待审核页和 ID `8` 订单待审核页。

### 8. 回退到 v0.1.0-local

如果部署脚本执行失败，先确认脚本已经自动恢复部署前的 `dist`、依赖和 PM2 状态。若部署成功后人工验证失败，使用上一版文件执行：

```bash
cd /home/ubuntu/ticket-platform
test -s ticket-platform-v0.1.0-local.tar.gz
test -s deploy-update-optimized-v0.1.0-local.sh
bash -n deploy-update-optimized-v0.1.0-local.sh
chmod +x deploy-update-optimized-v0.1.0-local.sh
./deploy-update-optimized-v0.1.0-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.0-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.0-local.tar.gz \
  releases/deploy-update-optimized-v0.1.0-local.sh \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

本版本没有数据库结构变化，回退不执行 SQL。

## 测试服务器2部署

### 1. 本地检查发布文件

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.1-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.1-local.sh
test -x releases/deploy-update-optimized-v0.1.1-local.sh
bash -n releases/deploy-update-optimized-v0.1.1-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.1-local.sh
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
  releases/ticket-platform-v0.1.1-local.tar.gz \
  releases/deploy-update-optimized-v0.1.1-local.sh \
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
test -s ticket-platform-v0.1.1-local.tar.gz
test -s deploy-update-optimized-v0.1.1-local.sh
bash -n deploy-update-optimized-v0.1.1-local.sh
```

`readlink -f .env` 应输出 `/home/administrator/finance-platform/.env`。路径不一致或检查失败时停止部署，不要覆盖已有环境文件。

### 5. 数据库迁移

`v0.1.1-local` 没有数据库迁移，本步骤不执行 SQL。

### 6. 部署应用

```bash
chmod +x deploy-update-optimized-v0.1.1-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.1-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.1-local.tar.gz
```

### 7. 最终验证

```bash
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

确认 `ticket-platform` 状态为 `online`，两条 `curl` 命令成功，日志没有新增依赖缺失、构建产物缺失或启动失败错误。浏览器访问 `http://10.122.22.34:3002/`，使用认账平台账号验证登录、动态验证码和退出登录；进入开票记录，检查人工开票入口、开票中票据预览、ID `1` 流水待审核页和 ID `8` 订单待审核页。

### 8. 回退到 v0.1.0-local

如果部署脚本执行失败，先确认脚本已经自动恢复部署前的 `dist`、依赖和 PM2 状态。若部署成功后人工验证失败，使用上一版文件执行：

```bash
cd /home/administrator/ticket-platform
test -s ticket-platform-v0.1.0-local.tar.gz
test -s deploy-update-optimized-v0.1.0-local.sh
bash -n deploy-update-optimized-v0.1.0-local.sh
chmod +x deploy-update-optimized-v0.1.0-local.sh
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.0-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.0-local.tar.gz
pm2 status
pm2 logs ticket-platform --lines 120 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/auth.me?input=%7B%22json%22%3Anull%7D'
```

服务器缺少上一版文件时，先在本地执行：

```bash
cd /Users/zhangbin/Documents/票据系统
scp \
  releases/ticket-platform-v0.1.0-local.tar.gz \
  releases/deploy-update-optimized-v0.1.0-local.sh \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

本版本没有数据库结构变化，回退不执行 SQL。

## 功能验证清单

- 未登录访问 `/dashboard`、`/invoices`、`/invoices/new`、`/invoices/1/review`、`/invoices/8/review` 或 `/refunds` 时进入登录状态。
- 使用认账平台有效账号可以登录；已启用双因素验证的账号需要输入动态验证码。
- 开票记录显示各状态示例，人工开票可以切换流水和订单方式，表单没有申请金额并包含必填邮寄地址。
- 点击“开票中”打开票据预览；票据代码、票据号码、校验码和开票日期按原位数显示小写 `x`。
- 票据预览显示两行紧凑项目明细且不增加行分割线，备注和其他信息内容正确。
- 点击待审核状态进入审核页；匹配结果显示在票据预览之前，ID `1` 展示银行流水，ID `8` 展示两笔订单及 `¥300.00` 合计。
- 待审核页“关闭”返回开票记录；“确认开票”只展示静态按钮，不应产生真实业务数据。
- 退出登录后会话失效并返回登录状态。

## 通用失败处理

- 部署过程中发生依赖、启动或健康检查错误时，脚本自动恢复本轮部署前的 `dist`、依赖和 PM2 状态。
- 脚本已经显示成功、但人工认证或页面验证失败时，按对应服务器的“回退到 v0.1.0-local”步骤执行，不修改共享认证数据。
- 本版本没有数据库结构变化，无需执行数据库回滚。
