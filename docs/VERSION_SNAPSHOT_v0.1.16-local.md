# v0.1.16-local 版本快照

## 发布范围

- 订单开票不再依赖认账完成后生成的 `recognized_invoice_orders` 投影窄表，改为先查询票据侧 `invoice_order_claims` 防重窄表，再通过订单专用队列直接扫描认账平台的 `bill_details` 热表和月归档表。
- 查询窗口按上海当前月份月初减 24 个月计算。例如当前为 2026 年 8 月时，最早查询 `2024-08-01`；早于截止日的订单事实和归档月表不查询。
- 同一输入订单号允许对应多条订单明细。只有每个输入均恰好命中一条可开票明细且不存在其他不可用候选时自动进入待审核；存在多条候选、已开票候选或其他不可用候选时进入待确认。
- 已开票候选保留在待确认页面，整项置灰不可选择并显示“已开票”胶囊。某个输入只有已开票或不可用候选时可以跳过，但整批至少选择一条可开票明细才能提交审核。
- 每个 `bill_detail_id` 仍只能按订单全额开票一次；金额、资格、认账状态和占用归属在候选确认及最终开票时继续回读事实并复核。

## 数据库与队列变化

- `invoice_order_claims` 保留原 `bill_detail_id`、`request_id`、`allocation_id`、`status` 和时间字段，新增 `partition_date`、`order_no`、`other_order_no_1`、`other_order_no_2`。三个订单号字段不新增二级索引，原主键、分配唯一索引和申请状态索引全部保留。
- 新建 `invoice_order_lookup_tasks` 订单专用持久化队列表，保存窄表检查、事实扫描和结果收敛阶段。仅建立申请唯一索引、`status + available_at + id` 调度索引和租约索引。
- `invoice_match_tasks` 收敛为流水查找专用队列；订单与流水分别使用数据库消费者命名锁，避免多用户同时提交订单开票请求时并发扫描订单事实。
- 订单事实扫描按热表和单个月归档表分段取得跨应用重任务锁，服从认账平台的认账优先策略；不在 HTTP 提交事务内同步扫描。
- 已开票且超过 24 个月边界的 `invoice_order_claims` 按月迁入 `invoice_order_claims_archive_YYYYMM`，单批最多 10000 条；归档表继承现有结构，不为订单号新增索引。

## 原投影结构清理

- 删除票据侧 `recognized_invoice_orders` Drizzle 模型、投影工作器、调度器、月表辅助代码和相关测试，不再启动投影 Worker。
- 删除 `TICKET_DATABASE_URL` 运行依赖和独立投影数据库连接；票据业务、开票窄表及订单事实统一通过共享 `DATABASE_URL` 访问。
- 主迁移 `migrate-v0.1.16-order-fact-lookup.sql` 会迁移旧订单查找任务并删除共享库中的 `recognized_invoice_orders` 热表及月归档表。
- 若历史 `TICKET_DATABASE_URL` 指向独立票据库，还需在该旧票据库执行 `migrate-v0.1.16-drop-recognized-invoice-projection.sql`，删除遗留投影热表和月归档表。
- 新增 `scripts/migrate-v0.1.16.mjs` 版本化迁移执行器，可识别未迁移、已完成和部分迁移状态，且不在命令行显示数据库密码。

## 跨项目依赖与迁移顺序

- 本版本必须配合认账平台 `v10.71-local` 使用。认账平台先执行 `migrate-v10.71-order-invoice-fields.sql`，为 `bill_details` 热表及全部月归档表增加 `invoice_other_order_no_1`、`invoice_other_order_no_2`，为 `order_files` 增加 `invoice_order_no_field_snapshot`，更新归档显式列清单并删除 `invoice_recognized_projection_jobs`。
- 固定顺序为：停止票据 v0.1.15 → 备份受影响表 → 完成认账平台 v10.71 迁移及应用部署 → 在共享库执行票据 v0.1.16 主迁移，必要时清理独立旧票据库 → 部署票据 v0.1.16。认账平台迁移完成后不得重新启动票据 v0.1.15。
- 票据主迁移会扩展 `invoice_order_claims`、建立订单专用队列、迁移旧订单任务并删除原投影表，属于数据库结构变更。
- 本版本不新增或升级 npm 依赖，不新增端口、Cookie 或 PM2 配置。`TICKET_DATABASE_URL` 即使暂时保留在共享 `.env` 中也不再被新代码读取。

## 验证结果

- `npm run check`、`npm test`、`npm run build`、`git diff --check`、`git diff --cached --check`、`node --check dist/ticketBoot.js` 和部署脚本语法检查均通过。
- 自动化测试共 62 项，覆盖支付宝和指定财付通规则、24 个月月初边界、多明细选择、只有已开票候选时跳过、队列锁名称、迁移后部署检查和发布包校验。
- 构建生成非空 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源。
- `npm run release:package` 已通过统一发版入口生成并校验发布包与独立部署脚本；版本号、两份票据迁移脚本、预构建产物、AppleDouble 和禁止内容校验通过。
- 根部署脚本与 `releases/deploy-update-optimized-v0.1.16-local.sh` 内容一致，独立脚本非空、可执行且通过 `bash -n`。
- 当前没有连接真实共享数据库执行迁移或端到端开票测试；两台测试服务器部署后必须按部署文档验证三类单号、多候选、已开票置灰、24 个月边界和单明细全额防重。

## 风险与回退

- 认账平台新增字段及最近 24 个月历史回填未完成时，票据查询会因列缺失或数据未回填而失败；票据部署脚本会检查热表、保留范围内归档表和字段快照结构并阻止部署。
- 两个项目的旧投影任务表和投影窄表都会删除，不能只回退票据应用包。回退到票据 v0.1.15 前，必须同时恢复认账平台迁移前数据库备份、`invoice_recognized_projection_jobs`、票据投影热表/月归档表和旧订单队列任务。
- `invoice_order_claims` 新字段和 `invoice_order_lookup_tasks` 可在回退时暂时保留，但旧应用无法使用订单专用队列；必须把订单任务恢复到 `invoice_match_tasks`。
- 若无法恢复完整数据库备份，禁止回退到认账 v10.70 或票据 v0.1.15，应保持新数据库结构并修复 v10.71/v0.1.16 应用。
