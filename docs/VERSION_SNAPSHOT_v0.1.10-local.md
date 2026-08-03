# v0.1.10-local 版本快照

## 发布范围

- 本版本从 `v0.1.9-local` 升级，调整订单明细确认与审核展示，并完成旧三行订单单号索引的代码侧退役。
- 订单候选页标题改为通用“订单明细确认”，说明文案不再列死单号类型，候选来源使用实际规则名称，不再硬编码“支付宝”。当前可开票资格仍只实现支付宝 T+1，页面通用化不扩大后端业务范围。
- 订单候选不再把 `bill_details.description` 固定标为“摘要”。服务端优先读取命中规则条件的 `keyword_field`；历史规则条件已重建时，只对当前申请涉及的明细按主键读取 `raw_data`，在字段值唯一相同时还原原始字段名，无法唯一判断时显示“认账关键字”。
- 新生成的订单候选和订单分配会快照 `description_field_name`，避免后续规则编辑改变待确认或待审核页面含义；审核页统一按“字段名：值”展示。
- 新增独立字段来源解析单元测试，覆盖现行规则字段、历史原始字段唯一还原、歧义回退和异常快照回退。
- 已认账订单投影工作器不再从旧 `invoice_order_index_jobs` 补建新投影任务，只继续处理 `invoice_recognized_projection_jobs` 的等待状态收敛、投影、归档搬运和孤儿清理。正常上传、认账变化和历史投影仍由 v10.67 之后的新投影任务链路负责。
- 本次按相同版本号优化重发部署脚本：新增生产依赖指纹工具，排除项目版本号、根开发依赖和 `dev: true` 条目；只有生产依赖指纹变化、服务器缺少 `node_modules` 或设置 `FORCE_NPM_INSTALL=1` 时才执行 `npm ci`。
- 真正安装依赖前会校验可用内存、应用盘空间和 inode，并通过单任务、384 MB Node 堆上限、较低 CPU 和磁盘 I/O 优先级、npm 下载超时与有限重试、900 秒总超时保护同机服务；运行依赖检查扩展为导入全部外置服务端模块。
- 发布源文件和压缩包校验新增 `scripts/runtime-lock-fingerprint.mjs` 必需项；新增 4 项依赖指纹自动测试，覆盖项目版本号变化、纯开发依赖变化、生产依赖变化和无效锁文件。

## 数据库、依赖与配置

- `migrate-v0.1.10-order-description-field.sql` 给 `invoice_order_candidates` 和 `invoice_order_allocations` 增加可空 `description_field_name varchar(100)`，并回填仍能关联现行 `rule_items` 的历史快照。该迁移不扫描或修改 `bill_details` 热表和月归档表，必须在切换 v0.1.10 应用代码前执行。
- `migrate-v0.1.10-drop-legacy-order-index.sql` 删除 `invoice_order_identifiers` 和 `invoice_order_index_jobs`。这是部署后的条件式第二阶段清理：必须先部署认账平台 v10.68 和票据平台 v0.1.10、确认两端代码不再引用旧表、确认新投影任务没有活动或失败状态，并备份旧表；不满足条件时保留旧表不会影响 v0.1.10 运行。
- 本版本不新增或升级 npm 依赖，不新增环境变量，不调整 `DATABASE_URL`、`TICKET_DATABASE_URL`、`APP_SECRET`、Cookie、端口或 PM2 配置。
- 部署资源阈值支持通过 `NPM_INSTALL_MIN_MEMORY_MB`、`NPM_INSTALL_MIN_DISK_MB`、`NPM_INSTALL_MIN_INODES`、`NPM_INSTALL_TIMEOUT_SECONDS`、`NPM_INSTALL_MAX_OLD_SPACE_MB`、`NPM_FETCH_TIMEOUT_MS` 和 `NPM_FETCH_RETRIES` 临时覆盖；降低默认保护值前必须评估同机 MySQL、认账平台和 PM2 进程。
- 从 `v0.1.9-local` 升级只需要执行 v0.1.10 的字段名快照迁移；历史 v0.1.2 至 v0.1.8 迁移不得重复执行。全新环境仍需按历史顺序完成既有迁移，再执行字段名快照迁移。

## 验证结果

- `npm test` 通过，共 46 项；其中 4 项覆盖生产依赖指纹，其余覆盖订单字段来源解析、投影工作器旧表引用退役检查，以及既有流水匹配、金额、队列锁、订单单号、支付宝 T+1 资格、订单备注、窄表归档和人民币大写逻辑。
- 已验证 `v0.1.9-local` 与 `v0.1.10-local` 仅项目版本变化时生产依赖指纹相同。
- `npm run check`、`npm run build`、`git diff --check`、`git diff --cached --check`、`node --check dist/ticketBoot.js`、部署辅助脚本语法检查和 `bash -n deploy-update-optimized.sh` 均通过。
- 构建生成非空 `dist/ticketBoot.js`、`dist/public/index.html` 和前端资源。
- `npm run release:package` 已通过统一发版入口生成并校验发布包与独立部署脚本；原始 tar 成员、版本号、全部历史与当前迁移脚本、生产依赖指纹工具、预构建产物、AppleDouble 和禁止内容校验通过。

## 风险与回退

- v0.1.10 服务端会直接读取两个新增字段。若未先执行 `migrate-v0.1.10-order-description-field.sql`，订单申请详情会因字段不存在而失败；应用切换前必须回读验证两列已创建。
- 历史候选的规则条件可能已删除并重建。`raw_data` 中只有一个字段值与 `description` 相同时才显示该字段名；多个字段同值或原始数据缺失时显示“认账关键字”，不会猜测来源。
- 旧记录缺少字段名快照时，详情接口可能按主键依次检查热表和月归档表，不执行全表扫描；归档月份很多时旧详情首次读取可能比新记录慢。
- 字段名快照迁移为加列和小表回填，回退到 v0.1.9 时可保留新增列，旧代码会忽略它们。
- 旧索引清理迁移会永久删除两张表及其数据。执行前必须保存可读备份；执行后若要回退票据 v0.1.9，必须先恢复 `invoice_order_index_jobs` 和 `invoice_order_identifiers`，否则旧投影协调逻辑会持续报缺表错误。
- 认账平台 v10.68 尚未部署、两端仍有旧表引用、新投影任务存在 `queued`、`running`、`retry_wait` 或 `failed` 时，必须跳过旧索引清理，仅完成字段迁移和 v0.1.10 应用部署。
- 服务器已有完整 `node_modules` 且生产依赖指纹未变化时不会执行 `npm ci`；运行依赖损坏时，复用路径会在产物切换前的模块导入检查中失败并保持旧服务运行，确认资源充足后可设置 `FORCE_NPM_INSTALL=1` 重装。
- 可用内存低于 512 MB、应用盘空间低于 1024 MB、inode 低于 10000，或缺少 `npm`、`ionice`、`nice`、`timeout` 时，只有需要安装依赖的部署会失败；`NPM_INSTALL_MAX_OLD_SPACE_MB=384` 只限制 npm 所在 Node 进程的 JavaScript 堆，不是操作系统级总内存隔离。
