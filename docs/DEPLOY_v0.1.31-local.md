# v0.1.31-local 部署说明

从 v0.1.30-local 升级。上传 `ticket-platform-v0.1.31-local.tar.gz`、`deploy-update-optimized-v0.1.31-local.sh` 和[版本快照](VERSION_SNAPSHOT_v0.1.31-local.md)。依赖增加直接声明的 `@fast-csv/parse@4.3.6`，由部署脚本按锁文件安装。沿用现有端口和环境变量。首次启用字节开票前必须依次执行上传表和开票任务迁移。

## 测试服务器1

### 1. 准备目录与上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16 'mkdir -p /home/ubuntu/ticket-platform'
scp -i "$TEST_SERVER1_KEY" releases/ticket-platform-v0.1.31-local.tar.gz releases/deploy-update-optimized-v0.1.31-local.sh docs/VERSION_SNAPSHOT_v0.1.31-local.md docs/DEPLOY_v0.1.31-local.md ubuntu@82.156.247.16:/home/ubuntu/ticket-platform/
```

### 2. 登录与环境检查

```bash
TEST_SERVER1_KEY="/Users/zhangbin/Documents/测试服务器1密钥/codex.pem"
test -s "$TEST_SERVER1_KEY"
chmod 600 "$TEST_SERVER1_KEY"
ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16
cd /home/ubuntu/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.30
test -s ticket-platform-v0.1.30-local.tar.gz
test "$(readlink -f .env)" = "/home/ubuntu/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.31-local.sh
bash -n deploy-update-optimized-v0.1.31-local.sh
./deploy-update-optimized-v0.1.31-local.sh --check-database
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
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method";'
backup="backups/pre-v031-$(date +%Y%m%d%H%M%S).sql"
mysqldump --defaults-extra-file="$RELEASE_DB_CONFIG" --single-transaction --no-tablespaces finance_recon invoice_requests > "$backup"
test -s "$backup"
pm2 stop ticket-platform
for f in migrate-bytedance-invoice-uploads.sql migrate-bytedance-invoice-tasks.sql; do
  tar -xOf ticket-platform-v0.1.31-local.tar.gz "db/migrations/$f" | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon
done
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW CREATE TABLE bytedance_invoice_uploads; SHOW CREATE TABLE bytedance_invoice_bill_details;'
rm -f -- "$RELEASE_DB_CONFIG"
trap - EXIT
```

回读应包含 `bytedance` 开票方式、上传表的账单 ID 唯一约束和账单明细表的申请索引。

### 4. 部署与验证

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.31-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.31-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.31
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://82.156.247.16:3002/ >/dev/null
```

人工验收从开票记录进入字节统计开票，检查上传、重复账单提示、待确认、送审反馈、取消重启及审核成功。覆盖含不可开明细的批次、美团待审核明细展开和收起，并核对审核权限。

### 5. 回退

暂停字节相关写入，清点排队、待确认、待审核及已开票记录。旧应用不支持字节流程，不再操作这些申请。保留扩展后的枚举、字节表、订单占用和所有已开票记录，避免重复开票。应用回退后检查票据和财务服务，并保持字节任务暂停直到恢复新版。

```bash
cd /home/ubuntu/ticket-platform
APP_DIR=/home/ubuntu/ticket-platform ACCESS_HOST=82.156.247.16 ./deploy-update-optimized-v0.1.30-local.sh /home/ubuntu/ticket-platform/ticket-platform-v0.1.30-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.30
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```

## 测试服务器2

### 1. 准备目录与上传

```bash
set -e
cd /Users/zhangbin/Documents/票据系统
ssh administrator@10.122.22.34 'mkdir -p /home/administrator/ticket-platform'
scp releases/ticket-platform-v0.1.31-local.tar.gz releases/deploy-update-optimized-v0.1.31-local.sh docs/VERSION_SNAPSHOT_v0.1.31-local.md docs/DEPLOY_v0.1.31-local.md administrator@10.122.22.34:/home/administrator/ticket-platform/
```

### 2. 登录与环境检查

```bash
ssh administrator@10.122.22.34
cd /home/administrator/ticket-platform
set -euo pipefail
test "$(node -p 'require("./package.json").version')" = 0.1.30
test -s ticket-platform-v0.1.30-local.tar.gz
test "$(readlink -f .env)" = "/home/administrator/finance-platform/.env"
chmod +x deploy-update-optimized-v0.1.31-local.sh
bash -n deploy-update-optimized-v0.1.31-local.sh
./deploy-update-optimized-v0.1.31-local.sh --check-database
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
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method";'
backup="backups/pre-v031-$(date +%Y%m%d%H%M%S).sql"
mysqldump --defaults-extra-file="$RELEASE_DB_CONFIG" --single-transaction --no-tablespaces finance_recon invoice_requests > "$backup"
test -s "$backup"
pm2 stop ticket-platform
for f in migrate-bytedance-invoice-uploads.sql migrate-bytedance-invoice-tasks.sql; do
  tar -xOf ticket-platform-v0.1.31-local.tar.gz "db/migrations/$f" | mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon
done
mysql --defaults-extra-file="$RELEASE_DB_CONFIG" finance_recon -e 'SHOW COLUMNS FROM invoice_requests LIKE "invoice_method"; SHOW CREATE TABLE bytedance_invoice_uploads; SHOW CREATE TABLE bytedance_invoice_bill_details;'
rm -f -- "$RELEASE_DB_CONFIG"
trap - EXIT
```

回读应包含 `bytedance` 开票方式、上传表的账单 ID 唯一约束和账单明细表的申请索引。

### 4. 部署与验证

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.31-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.31-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.31
node --check dist/ticketBoot.js
pm2 status
curl -fsS http://127.0.0.1:3002/api/trpc/ping
curl -fsS http://10.122.22.34:3002/ >/dev/null
```

人工验收从开票记录进入字节统计开票，检查上传、重复账单提示、待确认、送审反馈、取消重启及审核成功。覆盖含不可开明细的批次、美团待审核明细展开和收起，并核对审核权限。

### 5. 回退

暂停字节相关写入，清点排队、待确认、待审核及已开票记录。旧应用不支持字节流程，不再操作这些申请。保留扩展后的枚举、字节表、订单占用和所有已开票记录，避免重复开票。应用回退后检查票据和财务服务，并保持字节任务暂停直到恢复新版。

```bash
cd /home/administrator/ticket-platform
APP_DIR=/home/administrator/ticket-platform ACCESS_HOST=10.122.22.34 ./deploy-update-optimized-v0.1.30-local.sh /home/administrator/ticket-platform/ticket-platform-v0.1.30-local.tar.gz
pm2 save
test "$(node -p 'require("./package.json").version')" = 0.1.30
curl -fsS http://127.0.0.1:3002/api/trpc/ping
```
