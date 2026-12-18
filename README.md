# 票据管理系统

独立运行的票据平台，默认使用 `3002` 端口。当前代码已经实现与认账平台共享的登录认证、人工流水开票流程，以及不限支付渠道、认账规则和明细包类型的订单开票申请、候选确认、唯一占用、审核和确认开票流程；并提供测试阶段的模拟票据号码和按 1 至 100 个已开票订单号提交、自动匹配、逐票审核或驳回的批量退款红冲流程。数据面板三项票据数量、公益平台与银行直捐年度收入和开票汇总已接入真实统计；第三方电子票据开具和真实红冲接口尚未接入。

## 文档入口

- [AGENTS.md](AGENTS.md)：修改确认、Git、发版、验证和完成汇报规则。
- [项目 Skill](docs/ticket-platform-SKILL.md)：已实现功能、关键逻辑、架构和数据库边界。
- [当前版本快照](docs/VERSION_SNAPSHOT_v0.1.32-local.md)：`v0.1.32-local` 实际发布内容、验证结果和回滚风险。
- [当前部署说明](docs/DEPLOY_v0.1.32-local.md)：`v0.1.32-local` 在两台测试服务器上的完整部署步骤。

## 环境要求

票据系统复用认账平台数据库中的 `users`、`sessions`、银行流水和订单明细数据，两个项目必须使用相同的 `DATABASE_URL` 和 `APP_SECRET`，Cookie 名称保持为 `session_token`。订单开票先查本项目的 `invoice_order_claims` 防重窄表，再通过订单专用队列查询最近 24 个月内的 `bill_details` 热表和月归档表；截止日按上海当月月初减 24 个月计算。原 `recognized_invoice_orders` 投影结构和 `TICKET_DATABASE_URL` 配置已取消。启用本链路前，先在认账平台执行 `migrate-v10.71-order-invoice-fields.sql`，再在共享库执行本项目 `db/migrations/migrate-v0.1.16-order-fact-lookup.sql`；若旧 `TICKET_DATABASE_URL` 指向另一数据库，再在旧票据库执行 `db/migrations/migrate-v0.1.16-drop-recognized-invoice-projection.sql` 清理遗留投影表。

启用模拟票据号码前必须完成 `db/migrations/migrate-v0.1.18-refund-red-flush.sql`。升级到批量退款红冲前，再执行 `db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql`：它用四张新表直接替换三张旧退款表，并扩展订单占用状态。本版本按明确业务决策不备份或迁移旧退款数据，非空旧表只能通迁移执行器的 `--discard-legacy-data` 显式确认删除。

启用退款按票据直接待审、无匹配“无需红冲”和逐票驳回前，必须执行 `db/migrations/migrate-v0.1.27-refund-review-workflow.sql`，并用 `scripts/migrate-v0.1.27.mjs` 完成活动队列、遗留待确认任务、枚举和索引的迁移门禁与回读。该迁移含自动提交的 DDL，执行前必须备份四张退款表。

启用人工开票支付凭证前，必须执行 `db/migrations/migrate-v0.1.19-payment-voucher.sql`。图片会在服务端压缩为最长边不超过 1200px、单张不超过 600KB 的 WebP，默认保存在项目下 `uploads/payment-vouchers/`；生产环境可通过 `INVOICE_PAYMENT_VOUCHER_DIR` 指向独立持久化目录。该目录不进入 Git 或发布包，必须单独备份并保证应用进程可写。

升级到字节开票按认账规则查找的代码前，在目标业务库执行 `db/migrations/migrate-bytedance-invoice-rule-scope.sql`。首次启用字节开票的迁移顺序见 [项目维护文档](docs/ticket-platform-SKILL.md#字节统计开票文件)。

启用公益平台年度收入和开票汇总前，必须执行 `db/migrations/migrate-v0.1.21-public-platform-summary.sql`。迁移只新增票据侧 `invoice_platform_allocations`，并回填能够唯一定位公益平台的历史成功开票；不会修改认账平台的公益平台、平台项目或入账结果。无法唯一归属的历史票据不作猜测。

`v0.1.23-local` 新增不认账订单开票来源，依赖认账平台 v10.72 的三张独立不认账表，并通过票据侧迁移把候选、分配和全局占用的唯一身份扩展为“来源类型 + 明细 ID”。

`v0.1.24-local` 新增仅管理员可用的系统设置页，将票据代码、复核人、收款人、自动填写项目信息和自动填写捐赠日期在申请提交时固化到申请快照。启用前必须执行 `db/migrations/migrate-v0.1.24-ticket-information-settings.sql`；历史申请保持兼容，不会被后续设置修改反向改写。

`v0.1.25-local` 精简数据面板标题，统一开票记录状态列居中和胶囊不换行；订单开票部分匹配失败时保留成功候选，并允许申请人从失败详情勾选成功订单直接提交待审核。本版本不新增数据库迁移、依赖或配置。

`v0.1.26-local` 将单笔退款统一为单订单号的批量任务，支持批量查找、申请人确认、逐票审核和提交/确认/审核轨迹。整票红冲时，实际退款订单保留 `refunded` 占用，未退款订单删除占用并重新由 24 个月普通开票规则判断。部署前必须执行 v0.1.26 替换迁移；不新增 npm 依赖、环境变量、端口或 PM2 配置。

`v0.1.27-local` 在提交弹窗中等待接口返回，由用户确认后返回列表并立即看到“排队中”任务。查找完成后，有匹配票据直接待审，无匹配则显示“无需红冲”；逐票支持审核通过或驳回，全部处理后任务收敛为“已完成”。部署前必须执行 v0.1.27 增量迁移；不新增 npm 依赖、环境变量、端口或 PM2 配置。

本版新增美团统计开票与门店明细，升级前请按当前部署说明检查共享表并执行四份票务迁移。

同一主机名下的 `3001` 和 `3002` 端口可以共享浏览器登录状态。本地访问请统一使用 `localhost`，不要与 `127.0.0.1` 混用。认证实现细节和兼容性约束见项目 Skill。

## 本地运行

首次使用时，把本项目 `.env` 链接到认账平台的本地环境文件：

```bash
cd /Users/zhangbin/Documents/票据系统
ln -s ../资金池认账/.env .env
npm install
# 首次启用时，先在 DATABASE_URL 指向的 MySQL 数据库执行：
# db/migrations/migrate-v0.1.2-invoice-flow-queue.sql
# db/migrations/migrate-v0.1.4-invoice-amount-mode.sql
# db/migrations/migrate-v0.1.5-invoice-fuzzy-lookup.sql
# 认账平台 migrate-v10.65-invoice-order-no-fields.sql
# 认账平台 migrate-v10.66-invoice-order-index-jobs.sql
# db/migrations/migrate-v0.1.6-order-identifier-index.sql
# db/migrations/migrate-v0.1.7-order-invoice.sql
# db/migrations/migrate-v0.1.10-order-description-field.sql
# 仅在认账 v10.68+、票据 v0.1.10+ 均已部署且旧表已备份后：
# db/migrations/migrate-v0.1.10-drop-legacy-order-index.sql
# 认账平台 migrate-v10.71-order-invoice-fields.sql（先执行）
# db/migrations/migrate-v0.1.16-order-fact-lookup.sql
# db/migrations/migrate-v0.1.18-refund-red-flush.sql
# db/migrations/migrate-v0.1.19-payment-voucher.sql
# db/migrations/migrate-v0.1.21-public-platform-summary.sql
# 认账平台 migrate-v10.72-invoice-only-orders.sql（先执行）
# db/migrations/migrate-v0.1.23-invoice-only-order-source.sql
# db/migrations/migrate-v0.1.24-ticket-information-settings.sql
# db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql
# db/migrations/migrate-v0.1.27-refund-review-workflow.sql
# 仅旧 TICKET_DATABASE_URL 指向另一数据库时，在旧票据库执行：
# db/migrations/migrate-v0.1.16-drop-recognized-invoice-projection.sql
npm run dev
```

访问 `http://localhost:3002/`。

## 检查、构建与启动

```bash
npm run check
npm test
npm run build
npm run start
```

构建产物为 `dist/ticketBoot.js` 和 `dist/public/`。完整发版检查及打包规则见 `AGENTS.md`。

需要生成当前版本发布包时，统一执行：

```bash
npm run release:package
```

该命令会重新执行检查、测试和生产构建，自动按 `package.json` 版本号生成发布包及独立部署脚本，并从原始 tar 成员中拦截 macOS `._*` AppleDouble 元数据、敏感文件和不安全路径。不要手工直接调用 `tar` 代替该入口。

## 部署发布包

每个版本提供预构建发布包和独立版本化部署脚本；存在数据库迁移时，SQL 和版本迁移执行器均保留在发布包中，并同时作为独立文件上传，以便在切换应用代码前执行：

```text
releases/ticket-platform-vX-local.tar.gz
releases/deploy-update-optimized-vX-local.sh
db/migrations/migrate-vX-说明.sql
scripts/migrate-vX.mjs
```

把当前版本所需文件同时上传到目标应用目录。先使用独立部署脚本的 `--check-database` 模式读取服务器现有 `.env` 并完成数据库就绪检查；若存在 SQL，再按版本部署文档执行迁移和迁移后回读。检查通过后把发布包绝对路径作为脚本参数：

```bash
chmod +x deploy-update-optimized-vX-local.sh
./deploy-update-optimized-vX-local.sh --check-database
./deploy-update-optimized-vX-local.sh /应用目录/ticket-platform-vX-local.tar.gz
```

测试服务器1和测试服务器2的环境准备、上传、部署、验证及回退命令分别维护在当前版本部署说明中，不在 README 重复。测试服务器1固定使用本机 `/Users/zhangbin/Documents/测试服务器1密钥/codex.pem`：部署说明中的上传命令使用 `scp -i`，登录命令使用 `ssh -i`；私钥只留在本机，不进入仓库、发布包或上传清单。共享表或票据业务表结构发生变化时，必须同步更新显式 SQL 迁移、`db/schema.ts` 和项目 Skill。

目标 Ubuntu 服务器除 Node.js、npm 和 PM2 外，还需提供 `timeout`、`nice` 和 `ionice`。数据库检查从 `.env` 读取连接信息，不要求在命令行输入或显示密码；正式部署会在切换代码前复查数据库，并核对发布包文件名、包清单版本和线上入口资源一致。部署脚本只在生产依赖实际变化、服务器缺少 `node_modules` 或显式设置 `FORCE_NPM_INSTALL=1` 时执行 `npm ci`；安装前默认要求至少 512 MB 可用内存、1024 MB 应用盘空间和 10000 个可用 inode，并通过低优先级、Node 堆上限和总超时保护同机服务。完整阈值和临时覆盖方式见当前部署说明。

### 美团统计开票上传

使用此功能前，在目标业务库执行 `db/migrations/migrate-v0.1.29-meituan-invoice-uploads.sql`。服务端使用与认账系统一致的 ExcelJS 4.4.0 解析 XLSX，部署时按锁文件安装运行依赖。

启用美团批次开票还需在上传汇总表建成后执行一次 `db/migrations/migrate-v0.1.29-meituan-uploads-issue.sql`。升级保留既有上传记录，历史明细需从对应原文件补齐后才能开票。

启用美团年度余额校验和待确认、待审核流程前，在上述两次美团迁移完成后执行一次 `db/migrations/migrate-v0.1.29-meituan-review.sql`。历史未开票批次需按实际年度重新上传原文件。
