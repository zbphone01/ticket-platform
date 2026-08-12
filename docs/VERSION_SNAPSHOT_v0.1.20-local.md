# v0.1.20-local 版本快照

## 本版本实际发布内容

- 数据面板“今年已开票数”改为按所选上海自然年统计审核通过的开票请求，即 `invoice_requests.status = 'invoice_success'` 且 `invoiced_at` 位于年度范围内；后续红冲不从该数量中扣减。
- 原“当前可开票数”改为“今年退款红冲票据数”，按所选上海自然年统计状态为 `red_flushed` 的退款红冲票据，并以 `red_flushed_at` 作为年度归属时间。
- “待审开票数”改为直接统计当前 `invoice_requests.status = 'pending_review'` 的开票请求，不随年度选择变化。
- 三张真实统计卡移除“笔”和辅助提示文案；退款红冲卡使用票据红冲图标，统计接口异常时统一显示“统计加载失败”。
- 移除数据面板“部分为演示数据”提示；公益平台和银行到账户汇总表仍为演示数据，未改成真实统计。
- 订单开票票据预览的捐赠日期统一按订单分配中的 `bill_date` 去重排序。单一日期显示 `YYYY-MM-DD`，多个不同日期显示 `YYYY-MM-DD至YYYY-MM-DD`，日期缺失时显示“-”。
- 捐赠日期规则同时应用于订单待审核页、开票成功页和退款红冲审核或只读详情页，避免同一票据在不同入口显示不一致。

## 数据库、依赖与配置

- 本版本不新增或修改数据库表、字段、索引和数据，不执行 SQL 迁移。
- 数据面板统计只读取现有 `invoice_requests` 和 `invoice_refund_requests`，订单捐赠日期只读取现有订单分配 `bill_date`。
- 不新增或升级 npm 依赖，生产依赖指纹不因本版本功能变化而改变；服务器已有 `node_modules` 完整时不应仅因版本号升级执行 `npm ci`。
- 不新增环境变量，不修改端口、PM2 应用名、Cookie、数据库连接方式、支付凭证目录或服务启动命令。

## 验证结果

- `npm test` 通过，共 90 项测试，覆盖数据面板三项真实统计、上海自然年边界、红冲不扣减口径、当前待审口径、卡片文案，以及订单捐赠日期缺失、单日、去重、排序和区间显示。
- `npm run check` 通过。
- `npm run build` 通过，保留非空的 `dist/ticketBoot.js`、`dist/public/index.html` 和 `dist/public/assets/`。Vite 仅提示单个前端分块约 500 KB，不影响构建成功。
- `node --check dist/ticketBoot.js`、`bash -n deploy-update-optimized.sh` 和 `git diff --check` 通过。
- `npm run release:package` 通过，发布包原始 tar 成员、版本、必需文件、全部历史迁移文件、禁止内容和 AppleDouble 元数据校验通过。
- 根部署脚本与 `releases/deploy-update-optimized-v0.1.20-local.sh` 内容一致，独立脚本非空、可执行且通过 `bash -n`。

## 回滚和风险

- 应用可使用本版本独立部署脚本回退到 `ticket-platform-v0.1.19-local.tar.gz`。本版本没有数据库迁移，回退不执行 SQL，也不删除现有业务数据或支付凭证。
- 回退后数据面板恢复 v0.1.19 行为，订单票据预览恢复旧的多日期缩略展示；已经产生的开票、红冲、订单分配和支付凭证数据不受影响。
- 年度统计依赖数据库中的 `invoiced_at` 和 `red_flushed_at` 完整且使用既有时间口径；测试服务器部署后仍需使用实际业务数据核对年度边界和数量。
- 公益平台和银行到账户汇总表仍为演示数据，不得将其金额或数量用于真实业务判断。
- 本轮只完成本地发版和打包，未部署任何测试服务器，不代表真实服务器数据库或业务验证已完成。
