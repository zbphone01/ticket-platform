# v0.1.23-local 版本快照

## 本版本实际发布内容

- 订单开票查找新增认账平台 `invoice_only_order_details` 来源。申请人仍可输入订单号、其他单号1或其他单号2，不需要判断订单来自认账明细还是不认账明细。
- 普通认账订单继续校验正金额、非退款、到账认账和业务状态；不认账订单只豁免到账认账与分账完成校验，仍校验最近 24 个月、正金额、全局占用和最终实时状态。
- 候选、选择、预占、确认开票、驳回释放和归档链路统一使用 `source_type + bill_detail_id` 识别明细，避免两张事实表相同自增 ID 相互占用。
- 订单确认页对不认账候选显示“不认账明细”来源提示，其他订单号和摘要仍按上传快照展示。

## 数据库、依赖与配置

- 从 `v0.1.22-local` 升级必须先完成认账平台 `migrate-v10.72-invoice-only-orders.sql`，再执行 `migrate-v0.1.23-invoice-only-order-source.sql`。
- 票据侧迁移为 `invoice_order_candidates`、`invoice_order_allocations`、`invoice_order_claims` 及全部 `invoice_order_claims_archive_YYYYMM` 增加 `source_type`，历史数据回填为 `recognition_order`，并把候选、分配和占用唯一索引改为联合身份。
- `scripts/migrate-v0.1.23.mjs` 只允许连接 `finance_user / finance_recon`，会检查认账平台三张新表、票据前置结构、热占用和全部归档占用表、查找任务及不认账上传任务。仅当占用表已完成联合主键、请求索引仍为旧结构或停留在替代索引步骤时，执行器会按“先建替代索引、再删旧索引、最后重命名”的顺序继续修复；其他混合状态仍会拒绝。
- 本版本不新增或升级 npm 依赖，不新增环境变量，不修改端口、PM2 应用名、支付凭证目录或启动命令。

## 验证结果

- 订单来源联合身份、候选选择、资格复核、查找和迁移保护的自动测试通过。
- `npm test`、`npm run check`、`npm run build`、`node --check dist/ticketBoot.js`、`bash -n deploy-update-optimized.sh` 和 `git diff --check` 通过。
- `npm run release:package` 生成包含预构建 `dist/`、v0.1.23 SQL 和迁移执行器的发布包；版本一致性、禁止内容和 AppleDouble 元数据校验通过。

## 回滚和风险

- MySQL DDL 会自动提交。迁移执行器和部署检查可识别并恢复本版本已知的外键索引替换中断状态；其他部分字段或索引混合状态仍会拒绝继续。不要直接重跑 SQL，应先逐表核对来源字段、主键和索引。
- 应用可使用 v0.1.23 独立部署脚本回退到 `ticket-platform-v0.1.22-local.tar.gz`；新增 `source_type` 字段和联合索引保留，旧代码不会生成不认账订单候选。
- 认账平台三张新表和已上传不认账订单不得在代码回退时删除，否则会丢失后续开票事实。需要彻底回退数据库时必须先确认没有 `invoice_only` 候选、分配、占用或已上传明细，再单独制定数据迁移方案。
- 发布包不会自动执行数据库迁移、部署、提交或推送；这些操作必须按部署说明分别执行和验证。
