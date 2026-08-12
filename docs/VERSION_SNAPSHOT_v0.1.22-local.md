# v0.1.22-local 版本快照

## 本版本实际发布内容

- 数据面板“银行直捐开票数据”从演示数据改为真实统计，第一列读取认账平台“财务凭证信息 / 银行/到账账号”的银行名称。同一银行多个账号去重为一行，已配置但无年度数据的银行仍显示为 0。
- 年度收入以 `match_results.entry_time` 的日期范围为边界，只汇总 `income_type = '捐赠收入'` 且 `donation_source = '银行直捐'` 的入账结果，金额固定使用分账后的 `split_amount`。
- 年度开票金额直接汇总成功流水开票的 `invoice_flow_allocations.invoiced_amount`，已开票数量按 `request_id` 去重。开票分配不再与多条 `match_results` 分账结果联表，避免同一流水的开票金额被重复累计。
- 银行归属优先按 `bank_flows.bank_account_id` 关联 `bank_accounts.bank_name`。历史流水缺少账号关联时，仅在 `bank_flows.bank_name` 命中当前已配置银行时回退归属；无法归属的直捐收入和流水开票由接口单独返回笔数、票据数和金额，数据面板不静默丢失。
- 表格第一列从“到账户名”更正为“银行”，末列从“可开票金额”更正为“年度未开票差额”。差额使用整数分计算当年直捐收入减当年流水开票，不表示跨年度真实可开票余额；红冲继续不冲减原开票统计。
- 部署脚本的数据库就绪检查新增 `bank_accounts.id/bank_name` 和 `bank_flows.bank_account_id` 校验，共享结构不完整时明确阻止部署。

## 数据库、依赖与配置

- 本版本不新增票据业务表、字段、索引或数据迁移，从 `v0.1.21-local` 升级时不执行 SQL。
- 真实汇总只读依赖认账平台已有的 `bank_accounts`、`bank_flows.bank_account_id`、`match_results` 和票据侧已有的 `invoice_flow_allocations`。这些结构不由 v0.1.22 重建或回填。
- 根部部署脚本的 `--check-database` 仍从 `.env` 读取共享库连接，仅进行只读结构、索引、外键和队列状态检查。
- 不新增或升级 npm 依赖，生产依赖指纹不变；服务器已有完整 `node_modules` 时不应仅因版本号升级执行 `npm ci`。
- 不新增环境变量，不修改端口、PM2 应用名、Cookie、数据库连接方式、支付凭证目录或服务启动命令。

## 验证结果

- `npm test` 通过，共 103 项测试，新增覆盖配置银行去重补零、日期型年度边界、直捐业务字段筛选、`split_amount` 汇总、账号优先归属、历史银行名称回退、未归属提示、流水开票防分账重复和申请数去重。
- `npm run check`、`npm run build` 和 `git diff --check` 通过；构建保留非空的 `dist/ticketBoot.js`、`dist/public/index.html` 和 `dist/public/assets/`。Vite 仅提示单个前端分块超过 500 KB，不影响构建成功。
- `node --check dist/ticketBoot.js` 和 `bash -n deploy-update-optimized.sh` 通过。
- 本地 `finance_recon_sandbox` 只读验算返回 2 个已配置银行：工商银行无年度数据且正确补零；广发银行直捐收入为 ¥30,000.00，流水开票为 ¥3.83 / 1 张，未归属收入和开票均为 0。
- `npm run release:package` 通过，发布包的版本、预构建资源、当前版本文档、全部历史迁移、禁止内容和 AppleDouble 元数据校验通过。
- 根部部署脚本与 `releases/deploy-update-optimized-v0.1.22-local.sh` 内容一致，独立脚本非空、可执行且通过 `bash -n`。

## 回滚和风险

- 可使用 v0.1.22 独立部署脚本回退应用到 `ticket-platform-v0.1.21-local.tar.gz`，无需数据库回退，不删除银行账号、银行流水、入账结果或开票分配数据。
- 回退到 v0.1.21 后，数据面板的银行直捐表恢复为演示数据，但不会改写任何认账或票据业务数据；重新部署 v0.1.22 后即恢复真实汇总。
- 直捐收入和流水开票是两个独立年度口径；同一票据也可能出现在公益平台表中，两张表不得直接相加解读为全年总收入或总开票。
- 银行名称来自认账平台当前配置；如果基础资料被修改，之后查询会按新名称展示。本版本没有新增票据侧银行名称快照表。
- 年度汇总在打开数据面板或切换年度时实时查询共享数据库，没有预计算缓存。数据量增长后应以真实慢查询为依据评估按日汇总，不应为展示表增加无意义的大索引。
- 本轮只完成本地发版和打包，未迁移或部署任何测试服务器，不代表真实服务器数据库或业务验证已完成。
