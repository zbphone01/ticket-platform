# v0.1.32-local 部署说明

从 v0.1.31-local 升级。上传 `ticket-platform-v0.1.32-local.tar.gz`、`deploy-update-optimized-v0.1.32-local.sh` 和[版本快照](VERSION_SNAPSHOT_v0.1.32-local.md)。沿用依赖、端口和环境变量。仅在未迁移的 v0.1.31 上执行下列六项 SQL。部分迁移时先核对表、列和索引，跳过已完成项，备份已有公益宝贝表，成功申请 ID 冲突时停止。

## 测试服务器1

### 1. 准备目录与上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16 'mkdir -p /home/ubuntu/ticket-platform'
scp -i "$TEST_SERVER1_KEY" releases/ticket-platform-v0.1.32-local.tar.gz releases/deploy-update-optimized-v0.1.32-local.sh docs/VERSION_SNAPSHOT_v0.1.32-local.md docs/DEPLOY_v0.1.32-local.md ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录与环境检查

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.31
test -s ticket-platform-v0.1.31-local.tar.gz
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.32-local.sh
bash -n deploy-update-optimized-v0.1.32-local.sh
./deploy-update-optimized-v0.1.32-local.sh --check-database
```

### 3. 备份、迁移与回读

在维护窗口暂停共享库相关业务写入。以下命令从现有 `.env` 获取连接配置，用权限受限的临时文件传给 MySQL 客户端，退出时清理。若结构已部分迁移，先检查现状，核对已存在表与包内 SQL 后再继续。

```bash
cd /home/ubuntu/ticket-platform
umask 077
mkdir -p backups
RELEASE_DB_CONFIG=$(mktemp)
trap 'rm -f -- "$RELEASE_DB_CONFIG"' EXIT
node --env-file=.env - "$RELEASE_DB_CONFIG" <<'NODE'
const fs = require("node:fs");
const u = new URL(process.env.DATABASE_URL);
if (decodeURIComponent(u.pathname.slice(1)) !== "finance_recon") process.exit(1);
fs.writeFileSync(process.argv[2], "[client]\n" + [
  ["host", u.hostname], ["port", u.port || "3306"], ["protocol", "TCP"],
  ["user", decodeURIComponent(u.username)], ["password", decodeURIComponent(u.password)]
].map(([k, v]) => k + "=" + JSON.stringify(v)).join("\n") + "\n");
NODE
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW COLUMNS FROM invoice_requests LIKE "bytedance_rule_ids"; SHOW TABLES LIKE "gongyi%";'
backup="backups/pre-v032-$(date +%Y%m%d%H%M%S).sql"
mysqldump --defaults-extra-file="$RELEASE_DB_CONFIG" --single-transaction --no-tablespaces finance_recon invoice_requests > "$backup"
test -s "$backup"
pm2 stop ticket-platform
for f in migrate-bytedance-invoice-rule-scope.sql migrate-gongyi-baobei-invoice-uploads.sql migrate-gongyi-baobei-invoice-application-id.sql migrate-gongyi-baobei-seller-periods.sql migrate-gongyi-baobei-order-tasks.sql migrate-gongyi-baobei-passed-application-id.sql; do
  if [[ "$f" == *passed-application-id.sql ]]; then
    conflicts=$(tar -xOf ticket-platform-v0.1.32-local.tar.gz "db/migrations/$f" | sed '/^ALTER/,$d' | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" -N finance_recon)
    test -z "$conflicts" || exit 1
  fi
  tar -xOf ticket-platform-v0.1.32-local.tar.gz "db/migrations/$f" | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon
done
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW COLUMNS FROM invoice_requests LIKE "bytedance_rule_ids"; SHOW CREATE TABLE gongyi_baobei_invoice_uploads; SHOW CREATE TABLE gongyi_baobei_order_lines;'
rm -f -- "$RELEASE_DB_CONFIG"
trap - EXIT
```

回读确认 gongyi_baobei 枚举、bytedance_rule_ids、卖家与年度字段、申请哈希唯一索引及订单行表。

### 4. 部署与验证

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.32-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.32-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.32
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://82.156.247.16:3002/ >/dev/null
```

人工验收公益宝贝上传、重复申请、核对失败补传、确认审核、店铺年度金额，以及字节规则选择和美团分页。

### 5. 回退

暂停公益宝贝和字节写入，清点未完成任务和已开票记录。保留新增列、表、枚举和订单占用。旧版无法处理公益宝贝或限定字节规则，恢复新版前保持相关业务暂停，禁止直接覆盖共享库。

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.31-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.31-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.31
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```

## 测试服务器2

### 1. 准备目录与上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
ssh administrator@10.122.22.34 'mkdir -p /home/administrator/ticket-platform'
scp releases/ticket-platform-v0.1.32-local.tar.gz releases/deploy-update-optimized-v0.1.32-local.sh docs/VERSION_SNAPSHOT_v0.1.32-local.md docs/DEPLOY_v0.1.32-local.md administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录与环境检查

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.31
test -s ticket-platform-v0.1.31-local.tar.gz
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.32-local.sh
bash -n deploy-update-optimized-v0.1.32-local.sh
./deploy-update-optimized-v0.1.32-local.sh --check-database
```

### 3. 备份、迁移与回读

在维护窗口暂停共享库相关业务写入。以下命令从现有 `.env` 获取连接配置，用权限受限的临时文件传给 MySQL 客户端，退出时清理。若结构已部分迁移，先检查现状，核对已存在表与包内 SQL 后再继续。

```bash
cd /home/administrator/ticket-platform
umask 077
mkdir -p backups
RELEASE_DB_CONFIG=$(mktemp)
trap 'rm -f -- "$RELEASE_DB_CONFIG"' EXIT
node --env-file=.env - "$RELEASE_DB_CONFIG" <<'NODE'
const fs = require("node:fs");
const u = new URL(process.env.DATABASE_URL);
if (decodeURIComponent(u.pathname.slice(1)) !== "finance_recon") process.exit(1);
fs.writeFileSync(process.argv[2], "[client]\n" + [
  ["host", u.hostname], ["port", u.port || "3306"], ["protocol", "TCP"],
  ["user", decodeURIComponent(u.username)], ["password", decodeURIComponent(u.password)]
].map(([k, v]) => k + "=" + JSON.stringify(v)).join("\n") + "\n");
NODE
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW COLUMNS FROM invoice_requests LIKE "bytedance_rule_ids"; SHOW TABLES LIKE "gongyi%";'
backup="backups/pre-v032-$(date +%Y%m%d%H%M%S).sql"
mysqldump --defaults-extra-file="$RELEASE_DB_CONFIG" --single-transaction --no-tablespaces finance_recon invoice_requests > "$backup"
test -s "$backup"
pm2 stop ticket-platform
for f in migrate-bytedance-invoice-rule-scope.sql migrate-gongyi-baobei-invoice-uploads.sql migrate-gongyi-baobei-invoice-application-id.sql migrate-gongyi-baobei-seller-periods.sql migrate-gongyi-baobei-order-tasks.sql migrate-gongyi-baobei-passed-application-id.sql; do
  if [[ "$f" == *passed-application-id.sql ]]; then
    conflicts=$(tar -xOf ticket-platform-v0.1.32-local.tar.gz "db/migrations/$f" | sed '/^ALTER/,$d' | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" -N finance_recon)
    test -z "$conflicts" || exit 1
  fi
  tar -xOf ticket-platform-v0.1.32-local.tar.gz "db/migrations/$f" | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon
done
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW COLUMNS FROM invoice_requests LIKE "bytedance_rule_ids"; SHOW CREATE TABLE gongyi_baobei_invoice_uploads; SHOW CREATE TABLE gongyi_baobei_order_lines;'
rm -f -- "$RELEASE_DB_CONFIG"
trap - EXIT
```

回读确认 gongyi_baobei 枚举、bytedance_rule_ids、卖家与年度字段、申请哈希唯一索引及订单行表。

### 4. 部署与验证

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.32-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.32-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.32
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://10.122.22.34:3002/ >/dev/null
```

人工验收公益宝贝上传、重复申请、核对失败补传、确认审核、店铺年度金额，以及字节规则选择和美团分页。

### 5. 回退

暂停公益宝贝和字节写入，清点未完成任务和已开票记录。保留新增列、表、枚举和订单占用。旧版无法处理公益宝贝或限定字节规则，恢复新版前保持相关业务暂停，禁止直接覆盖共享库。

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.31-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.31-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.31
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```
