# v0.1.24-local 部署说明

## 文件、适用范围与迁移状态

- 发布包：`releases/ticket-platform-v0.1.24-local.tar.gz`
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.24-local.sh`
- 版本快照：`docs/VERSION_SNAPSHOT_v0.1.24-local.md`
- 迁移脚本：`migrate-v0.1.24-ticket-information-settings.sql`
- 迁移执行器：`scripts/migrate-v0.1.24.mjs`
- 升级范围：仅适用于已部署 `v0.1.23-local` 且 v0.1.23 不认账订单来源迁移完整的服务器；跨版本升级必须先按对应历史部署文档逐版处理。
- 迁移状态：本地 `finance_recon_sandbox` 已迁移并回读通过；测试服务器1和测试服务器2均未迁移、未部署。
- 依赖与配置：不新增 npm 依赖或环境变量；端口、PM2 应用名、共享 `.env` 和支付凭证目录保持不变。
- 回退：应用可回退到 v0.1.23；新增设置表和申请快照字段必须保留，不执行降级 SQL。

## 测试服务器1

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
test -s releases/ticket-platform-v0.1.24-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.24-local.sh
test -x releases/deploy-update-optimized-v0.1.24-local.sh
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s scripts/migrate-v0.1.24.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.24-local.md
test -s docs/DEPLOY_v0.1.24-local.md
node --check scripts/migrate-v0.1.24.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.24-local.tar.gz 0.1.24 \
  migrate-v0.1.24-ticket-information-settings.sql \
  scripts/migrate-v0.1.24.mjs
bash -n releases/deploy-update-optimized-v0.1.24-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.24-local.sh
cmp -s migrate-v0.1.24-ticket-information-settings.sql \
  <(tar -xOf releases/ticket-platform-v0.1.24-local.tar.gz migrate-v0.1.24-ticket-information-settings.sql)
cmp -s scripts/migrate-v0.1.24.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.24-local.tar.gz scripts/migrate-v0.1.24.mjs)

scp -i "$TEST_SERVER1_KEY" \
  releases/ticket-platform-v0.1.24-local.tar.gz \
  releases/deploy-update-optimized-v0.1.24-local.sh \
  migrate-v0.1.24-ticket-information-settings.sql \
  scripts/migrate-v0.1.24.mjs \
  docs/VERSION_SNAPSHOT_v0.1.24-local.md \
  docs/DEPLOY_v0.1.24-local.md \
  ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
grep -q '"version": "0.1.23"' package.json
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
test -s ticket-platform-v0.1.24-local.tar.gz
test -s deploy-update-optimized-v0.1.24-local.sh
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s migrate-v0.1.24.mjs
test -s VERSION_SNAPSHOT_v0.1.24-local.md
test -s DEPLOY_v0.1.24-local.md
test -s ticket-platform-v0.1.23-local.tar.gz
bash -n deploy-update-optimized-v0.1.24-local.sh
node --check migrate-v0.1.24.mjs
command -v node
command -v npm
command -v pm2
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。部署前应确认服务器已有可恢复的数据库备份；迁移会执行自动提交的 MySQL DDL，不能依赖应用包回退撤销字段。

### 3. 数据库检查和迁移（仅针对上个版本）

先执行当前版本独立部署脚本的只读检查：

```bash
cd /home/ubuntu/ticket-platform
chmod +x deploy-update-optimized-v0.1.24-local.sh
./deploy-update-optimized-v0.1.24-local.sh --check-database
```

- 如果明确显示“v0.1.24 票据信息设置迁移已完成，数据库检查通过，可以继续部署”，不要再次迁移。
- 如果显示需要执行 `scripts/migrate-v0.1.24.mjs --migrate`，先确认已完成数据库备份，再停止票据应用并执行显式迁移：

```bash
pm2 stop ticket-platform
pm2 status
node migrate-v0.1.24.mjs --check
node migrate-v0.1.24.mjs --migrate
node migrate-v0.1.24.mjs --check
```

最后一次迁移检查必须显示 v0.1.24 结构完整；正式部署会在切换代码前再次执行同一数据库就绪检查。如显示 `❌`、v0.1.23 前置结构缺失、存在 `running` 任务或设置结构处于其他混合状态，不要手工补字段、重跑 SQL、启动新代码或执行 `drizzle schema push`；保留旧应用和数据库备份并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/ubuntu/ticket-platform
set -o pipefail
./deploy-update-optimized-v0.1.24-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.24-local.tar.gz \
  2>&1 | tee deploy-v0.1.24-local.log
pm2 save
grep -q '"version": "0.1.24"' package.json
grep -q '票据管理系统 v0.1.24-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.24.mjs --check
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s scripts/migrate-v0.1.24.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用管理员账号确认顶部出现“系统设置”，运营和财务账号不可进入且接口返回无权限。保存票据代码、审核账号或自定义复核人、收款人及两项自动填写开关后，提交一笔新申请并确认待审预览使用提交时设置；再修改设置，确认原申请不变化、之后的新申请使用新设置。开票成功页和退款红冲页应继续读取原申请快照。

如需回退代码，保留 v0.1.24 设置表和申请字段：

```bash
cd /home/ubuntu/ticket-platform
./deploy-update-optimized-v0.1.24-local.sh \
  /home/ubuntu/ticket-platform/ticket-platform-v0.1.23-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

## 测试服务器2

### 1. 上传

```bash
cd /Users/zhangbin/Documents/票据系统
test -s releases/ticket-platform-v0.1.24-local.tar.gz
test -s releases/deploy-update-optimized-v0.1.24-local.sh
test -x releases/deploy-update-optimized-v0.1.24-local.sh
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s scripts/migrate-v0.1.24.mjs
test -s docs/VERSION_SNAPSHOT_v0.1.24-local.md
test -s docs/DEPLOY_v0.1.24-local.md
node --check scripts/migrate-v0.1.24.mjs
node scripts/validate-release-archive.mjs \
  releases/ticket-platform-v0.1.24-local.tar.gz 0.1.24 \
  migrate-v0.1.24-ticket-information-settings.sql \
  scripts/migrate-v0.1.24.mjs
bash -n releases/deploy-update-optimized-v0.1.24-local.sh
cmp -s deploy-update-optimized.sh releases/deploy-update-optimized-v0.1.24-local.sh
cmp -s migrate-v0.1.24-ticket-information-settings.sql \
  <(tar -xOf releases/ticket-platform-v0.1.24-local.tar.gz migrate-v0.1.24-ticket-information-settings.sql)
cmp -s scripts/migrate-v0.1.24.mjs \
  <(tar -xOf releases/ticket-platform-v0.1.24-local.tar.gz scripts/migrate-v0.1.24.mjs)

scp \
  releases/ticket-platform-v0.1.24-local.tar.gz \
  releases/deploy-update-optimized-v0.1.24-local.sh \
  migrate-v0.1.24-ticket-information-settings.sql \
  scripts/migrate-v0.1.24.mjs \
  docs/VERSION_SNAPSHOT_v0.1.24-local.md \
  docs/DEPLOY_v0.1.24-local.md \
  administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
grep -q '"version": "0.1.23"' package.json
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
test -s ticket-platform-v0.1.24-local.tar.gz
test -s deploy-update-optimized-v0.1.24-local.sh
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s migrate-v0.1.24.mjs
test -s VERSION_SNAPSHOT_v0.1.24-local.md
test -s DEPLOY_v0.1.24-local.md
test -s ticket-platform-v0.1.23-local.tar.gz
bash -n deploy-update-optimized-v0.1.24-local.sh
node --check migrate-v0.1.24.mjs
command -v node
command -v npm
command -v pm2
node --version
npm --version
pm2 status
```

任何检查失败都停止部署。部署前应确认服务器已有可恢复的数据库备份；迁移会执行自动提交的 MySQL DDL，不能依赖应用包回退撤销字段。

### 3. 数据库检查和迁移（仅针对上个版本）

先执行当前版本独立部署脚本的只读检查：

```bash
cd /home/administrator/ticket-platform
chmod +x deploy-update-optimized-v0.1.24-local.sh
./deploy-update-optimized-v0.1.24-local.sh --check-database
```

- 如果明确显示“v0.1.24 票据信息设置迁移已完成，数据库检查通过，可以继续部署”，不要再次迁移。
- 如果显示需要执行 `scripts/migrate-v0.1.24.mjs --migrate`，先确认已完成数据库备份，再停止票据应用并执行显式迁移：

```bash
pm2 stop ticket-platform
pm2 status
node migrate-v0.1.24.mjs --check
node migrate-v0.1.24.mjs --migrate
node migrate-v0.1.24.mjs --check
```

最后一次迁移检查必须显示 v0.1.24 结构完整；正式部署会在切换代码前再次执行同一数据库就绪检查。如显示 `❌`、v0.1.23 前置结构缺失、存在 `running` 任务或设置结构处于其他混合状态，不要手工补字段、重跑 SQL、启动新代码或执行 `drizzle schema push`；保留旧应用和数据库备份并按输出逐项核对。

### 4. 部署代码

```bash
cd /home/administrator/ticket-platform
set -o pipefail
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.24-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.24-local.tar.gz \
  2>&1 | tee deploy-v0.1.24-local.log
pm2 save
grep -q '"version": "0.1.24"' package.json
grep -q '票据管理系统 v0.1.24-local' docs/ticket-platform-SKILL.md
node --check dist/ticketBoot.js
node scripts/migrate-v0.1.24.mjs --check
test -s migrate-v0.1.24-ticket-information-settings.sql
test -s scripts/migrate-v0.1.24.mjs
pm2 status
pm2 logs ticket-platform --lines 200 --nostream
curl -fsS -H 'Accept: text/html' http://127.0.0.1:3002/ > /dev/null
curl -fsS -H 'Accept: text/html' http://10.122.22.34:3002/ > /dev/null
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```

使用管理员账号确认顶部出现“系统设置”，运营和财务账号不可进入且接口返回无权限。保存票据代码、审核账号或自定义复核人、收款人及两项自动填写开关后，提交一笔新申请并确认待审预览使用提交时设置；再修改设置，确认原申请不变化、之后的新申请使用新设置。开票成功页和退款红冲页应继续读取原申请快照。

如需回退代码，保留 v0.1.24 设置表和申请字段：

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform \
ACCESS_HOST=10.122.22.34 \
./deploy-update-optimized-v0.1.24-local.sh \
  /home/administrator/ticket-platform/ticket-platform-v0.1.23-local.tar.gz
pm2 status
curl -fsS 'http://127.0.0.1:3002/api/trpc/ping'
```
