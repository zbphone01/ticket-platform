---
name: ticket-platform
description: 票据管理系统的项目知识与维护指南，记录当前已实现功能、共享认证、双因素验证、会话管理、前后端路由、数据库边界、构建和部署关键逻辑。处理本项目的功能开发、认证调整、数据库映射、界面修改、构建打包、部署或排错时使用。
---

# 票据管理系统 v0.1.29-local

## 使用原则

- 修改项目前先阅读根目录 `AGENTS.md`，按其中的修改确认、Git、发版和汇报流程执行。
- 项目简介、环境准备、本地启动和部署入口见 `README.md`；本文件不重复人员快速上手步骤。
- 以源码和当前数据库结构为准；本文件只记录已经实现且需要长期保持的功能与关键逻辑。
- 不要把占位页面、产品设想或待开发事项描述为已实现功能。
- 功能、认证策略、数据库边界、构建方式或部署逻辑发生变化时，同步更新本文件。

## 项目状态

- 本地项目：`/Users/zhangbin/Documents/票据系统`
- 当前版本：`v0.1.29-local`，版本号来源于 `package.json` 和 `package-lock.json`。
- Skill 文件：`docs/ticket-platform-SKILL.md`
- 当前版本快照：`docs/VERSION_SNAPSHOT_v0.1.29-local.md`
- 当前部署说明：`docs/DEPLOY_v0.1.29-local.md`
- 默认开发与服务端口：`3002`
- PM2 应用名：`ticket-platform`
- 服务端构建入口：`dist/ticketBoot.js`
- 前端构建目录：`dist/public/`
- 当前发布包：`releases/ticket-platform-v0.1.29-local.tar.gz`
- 当前独立部署脚本：`releases/deploy-update-optimized-v0.1.29-local.sh`
- 基础业务表迁移脚本：`db/migrations/migrate-v0.1.2-invoice-flow-queue.sql`
- 全额开票模式增量迁移脚本：`db/migrations/migrate-v0.1.4-invoice-amount-mode.sql`
- 流水模糊查找增量迁移脚本：`db/migrations/migrate-v0.1.5-invoice-fuzzy-lookup.sql`
- 订单单号索引迁移脚本：`db/migrations/migrate-v0.1.6-order-identifier-index.sql`
- 订单开票业务迁移脚本：`db/migrations/migrate-v0.1.7-order-invoice.sql`
- 已认账订单窄表迁移脚本：`db/migrations/migrate-v0.1.8-recognized-invoice-orders.sql`
- 订单认账字段名快照迁移脚本：`db/migrations/migrate-v0.1.10-order-description-field.sql`
- 订单事实直查迁移执行器：`scripts/migrate-v0.1.16.mjs`
- 旧订单索引清理迁移脚本：`db/migrations/migrate-v0.1.10-drop-legacy-order-index.sql`
- 通用订单单号字段迁移脚本：`db/migrations/migrate-v0.1.13-generic-order-no-fields.sql`
- 退款红冲增量迁移脚本：`db/migrations/migrate-v0.1.18-refund-red-flush.sql`
- 支付凭证增量迁移脚本：`db/migrations/migrate-v0.1.19-payment-voucher.sql`
- 公益平台汇总增量迁移脚本：`db/migrations/migrate-v0.1.21-public-platform-summary.sql`
- 不认账订单来源迁移脚本：`db/migrations/migrate-v0.1.23-invoice-only-order-source.sql`
- 不认账订单来源迁移执行器：`scripts/migrate-v0.1.23.mjs`
- 票据信息设置迁移脚本：`db/migrations/migrate-v0.1.24-ticket-information-settings.sql`
- 票据信息设置迁移执行器：`scripts/migrate-v0.1.24.mjs`
- 批量退款红冲替换迁移脚本：`db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql`
- 批量退款红冲迁移执行器：`scripts/migrate-v0.1.26.mjs`
- 退款逐票审核增量迁移脚本：`db/migrations/migrate-v0.1.27-refund-review-workflow.sql`
- 退款逐票审核迁移执行器：`scripts/migrate-v0.1.27.mjs`
- 推荐部署脚本：`deploy-update-optimized.sh`

## 当前功能范围

### 已实现

- 使用认账平台已有账号登录，复用同一数据库中的 `users` 和 `sessions` 表。
- 支持用户名和密码登录、账号停用检查、账号锁定检查、密码失败次数累计与成功后清零。
- 支持验证器动态码二次登录，以及二次登录票据过期和错误次数限制。
- 支持服务端会话创建、浏览器会话恢复、受保护路由和退出登录。
- 登录后显示票据系统顶部导航、当前用户名称或用户名、角色名称和退出入口。
- 顶部登录信息左侧仅对管理员显示“系统设置”，直接访问 `/settings` 也必须通过管理员前端路由保护；设置接口在服务端再次限制为 `admin`，运营和财务角色不能读取或保存。系统设置页右上角显示当前版本号，取自构建时的 `package.json` 版本字段。系统设置第一项为“票据信息”，包含票据代码、复核人、收款人、默认勾选的“自动填写项目信息”和“自动填写捐赠日期”。票据代码和收款人可填写并允许留空；复核人可选择“审核账号”或“自定义”，选择自定义时必须填写内容。保存成功后只影响新提交申请。
- 流水和订单开票申请创建事务在幂等申请检查之后锁定读取 `ticket_platform_settings`，把两项开关、票据代码、复核人模式/自定义值和收款人写入 `invoice_requests` 快照；幂等重试复用原申请快照，设置修改不回写既有申请。确认开票时另外固化实际 `reviewer_id` 和 `reviewer_account`，即使配置选择自定义也保留真实审核审计信息。升级前历史申请的新增文本快照保持 `NULL`，继续使用原票据代码占位、审核状态文案和申请人收款人；两项自动填写开关通过字段默认值保持开启。
- 待审、开票成功和退款红冲的原票据预览统一读取申请快照。配置复核人为“审核账号”时，待审页对有审核权限的当前账号显示其 `username`，确认开票后固定显示实际审核账号；配置为“自定义”时始终显示提交申请时固化的自定义值。待审预览直接显示配置的票据代码，空票据代码或收款人显示“-”。银行流水、订单和美团单票的待审预览均以“-”显示票据号码和校验码，开票日期显示打开或刷新预览时的北京时间当天，格式为 `YYYY-MM-DD`。关闭项目信息时票据备注留空，关闭捐赠日期时其他信息中不生成整行“捐赠日期”；申请人自行填写的备注不受影响。
- 数据面板的“今年已开票数”、“今年退款红冲票据数”和“待审开票数”已接入真实统计。已开票数按所选上海自然年统计 `invoice_requests.status = 'invoice_success'` 且 `invoiced_at` 位于年度范围内的审核通过开票请求，红冲不从原开票数中扣减；退款红冲数按 `invoice_refund_results.status = 'red_flushed'` 及 `red_flushed_at` 年度范围统计关联开票记录；待审数直接统计当前 `invoice_requests.status = 'pending_review'` 的开票请求，不受年度选择影响。
- 数据面板“公益平台开票数据”第一列完整读取认账平台 `fundraising_platforms` 当前设置并按 `platform_id` 排序，无年度数据的平台仍显示为 0。年度收入以 `match_results.entry_time` 的上海自然年为边界，只汇总“捐赠收入 + 互联网募捐平台”和“订单退款”，金额固定使用 `split_amount`，订单退款保留负数；平台归属从认账结果保存的平台项目编号关联 `projects.platform_id`，不能按展示名称猜测。无法唯一关联的平台收入不计入正常平台行，并由接口返回未归属笔数和金额。
- 公益平台年度开票金额读取确认开票事务保存的 `invoice_platform_allocations`。单一公益平台自动归属全部票面金额；识别到多个公益平台时，财务必须在审核页逐平台填写金额，服务端按整数分校验合计等于实际开票金额后才允许确认。没有公益平台的银行直捐不写平台分配；无法唯一归属的历史成功开票迁移时不猜测。平台“已开票数量”按平台统计去重票据数，合计行重新按申请去重；“年度未开票差额”只是同年度收入减已开票金额，不等同于跨年度真实可开票余额。红冲继续不冲减原开票统计。
- 数据面板“银行直捐开票数据”第一列按认账平台 `bank_accounts.bank_name` 当前设置去重展示，同一银行多个到账账号只显示一行，无年度数据也补零。年度收入按 `match_results.entry_time` 日期范围只汇总“捐赠收入 + 银行直捐”的 `split_amount`；年度开票直接按 `invoice_requests.invoiced_at` 汇总成功流水开票的 `invoice_flow_allocations.invoiced_amount`，按申请去重计数，不与多条入账分账结果联表以免重复金额。银行归属优先使用 `bank_flows.bank_account_id`，历史空关联仅在 `bank_flows.bank_name` 命中当前配置银行时回退；其他数据作为未归属提示。“年度未开票差额”为同年收入减开票，红冲不冲减原开票统计。
- 已接入真实的人工流水开票申请、数据库记录、匹配队列、候选确认、待审和确认开票状态流转。流水和订单提交均只在事务内创建“排队中”申请及持久化查找任务，前端提示已经进入查找队列；用户关闭弹窗后统一返回开票记录列表。后台任务执行期间申请对用户继续显示“排队中”，查找完成后直接进入“等待认账”“待确认”“待审核”或“匹配失败”等业务状态；旧数据中的“匹配中”只作兼容并按“排队中”展示。开票记录页在有运行中任务时每 3 秒刷新。
- 开票记录九列的最小宽度依次为 50、100、80、80、130、130、130、130、138px，合计 968px。请求时间按日期、时间分两行显示，请求时间、开票来源和开票方式与订单号使用相同的小字号。流水号、订单号等长文本在单元格内换行。视口较窄时，通过浏览器底部横向滚动整页。
- 开票记录表格的状态列随表格正常滚动并居中展示，各状态沿用带颜色区分且不换行的“图标 + 状态文字”胶囊样式，不额外展示后台状态提示文案；列表不设置独立“银行”列，“流水号”列对流水开票依次展示银行名称、流水号和到账户名，对订单开票显示“-”；“订单号”列只展示订单申请输入的订单号，流水开票显示“-”。申请人点击“等待认账”胶囊会启动一次人工认账复查，点击行内其他位置进入详情并可按原权限取消。待确认、待审核、开票成功和已红冲记录可点击整行进入对应页面。流水或订单匹配失败时，列表不直接展示持久化失败详情，“匹配失败”胶囊使用失败提示图标，申请人悬浮时提示“点击进行重试”并可点击重新进入查找队列。匹配失败记录没有行级详情入口，其他用户只读查看状态。
- 流水查找分为精确查找和模糊查找。精确查找保留“到账日期 + 到账户名”和“银行 + 流水号”：前者以自然日为范围并与 `bank_flows.counterparty_name` 精确匹配，后者按银行名称和 `reference_no` 精确匹配。模糊查找只提交到账月份和到账户名关键字，以自然月为时间范围并按户名包含关键字查询；关键字中的 `%`、`_` 和转义字符按原字符匹配。只允许收入金额大于 0 的流水进入候选，候选同时保留未认账、金额不足或已占用原因供状态判断。
- 人工流水开票精确查找的“到账日期”使用中文弹出日历，可切换年月、选择今天或清空。日期必填，按 `YYYY-MM-DD` 提交。
- 流水匹配因明细认账最终失败时，申请进入“无法开票”。该状态共用于明确无法开票的业务原因，点击胶囊展开指向该胶囊的原因气泡，再次点击收起；切换胶囊时仅展示当前申请保存的原因，无重试或详情入口。
- 流水开票禁止使用明细认账的银行到账。服务端以到账认账证据优先：`bank_flows.income_rule_id` 或 `match_results.income_rule_id` 非空时视为到账认账；否则，存在 `match_results.rule_item_id`、多日明细匹配组关系，或流水任务关联的到账配置类型为“明细认账”时视为明细认账。明细认账候选保留展示但不可选择，进入待审核前的预占事务和最终确认开票事务必须再次校验；已选择的未认账流水后来确定为明细认账时，清除选择并返回待确认。`match_results.recognition_type` 表示“银行直捐/渠道捐赠”，不得用它判断到账认账或明细认账。
- 模糊查找创建时不提交票据抬头、税号、金额和联系人等开票资料，以 `amount_mode = unspecified` 和暂存金额 `0.00` 入队。只要查找到至少一条流水，无论候选数量和认账状态都进入“待确认”，不自动选中流水；完全没有匹配流水时进入“匹配失败”。银行流水确认页对缺失申请信息显示“-”，展示全部模糊匹配候选及其认账或不可用原因，并在候选流水下方提供“票据申请信息”补录表单。
- 模糊查找的申请人在确认页选择流水并补录票据抬头、统一社会信用代码、申请金额、手机号、邮箱、邮寄地址和备注。所选流水已认账时，服务端在同一事务内锁定申请、候选、银行流水及金额分配，保存补录内容、复算余额、建立预占并进入“待审核”；补录金额留空时转为 `full_available`，按所选流水事务内实时剩余可开票金额全额预占。所选流水未认账时，同一事务先保存选中流水和补录资料，申请进入静止的“等待认账”状态；申请人之后从开票记录点击状态胶囊启动人工复查，复查仍只跟踪所选流水，认账后再复算余额并进入“待审核”。
- 流水开票允许填写指定申请金额，也允许留空表示按所选流水的当前剩余可开票金额全额开票。留空申请以 `amount_mode = full_available` 和暂存金额 `0.00` 入队；匹配到单条流水自动预占，或申请人从多条候选中确认流水时，服务端在同一事务内锁定流水及全部金额分配、复算实时余额，将最终金额写回 `requested_amount` 后再建立预占。不能把“全额”解释为原始到账金额，也不能使用候选生成时的历史余额。
- 精确查找只匹配到一条原始流水且该流水可用、已认账时，自动预占申请金额并进入“待审核”；匹配到两条及以上原始流水时，无论各候选当前是否认账或可用，都进入“待确认”。确认页展示全部候选，只有可用候选可以选择，未认账、明细认账、金额不足或已占用候选禁用并显示原因。模糊查找命中任意流水时均先进入“待确认”，只有模糊申请可以选择未认账流水并进入“等待认账”。完全没有符合查询条件的流水时立即进入“匹配失败”，申请人点击状态胶囊重新入队。等待认账不设自动重试次数或 24 小时失效窗口。
- “等待认账”状态不自动复查，也不参与开票记录页的 3 秒轮询。只有申请人可以点击状态胶囊把任务重新置为“排队中”并启动一次复查；其他登录用户只读查看。复查仍未认账时任务完成并回到静止等待，已认账时在事务内复算实时可开票余额，再进入待确认、待审核或匹配失败状态。状态下方的独立入口可进入开票请求确认页查看匹配问题和原始开票内容，并由申请人经二次确认取消请求。
- “待确认”页面的申请人可在二次确认后取消本次开票申请；服务端只允许取消本人仍处于待确认状态的申请，并在同一事务中释放可能存在的金额预占、停止匹配任务、取消候选流水选中状态，将申请标记为“已取消”并保留在开票记录中。
- 银行流水和订单明细待确认页共用「取消开票」和「送审开票请求」二次确认弹窗。取消开票弹窗点击「暂不」可关闭，送审弹窗点击「取消」可关闭，两个弹窗也可按 Esc 关闭。送审在表单或明细选择校验通过后弹出确认，操作成功后返回开票记录。
- 管理员或财务人员可在开票审核页驳回开票；系统在同一事务内释放当前流水金额预占、清除已选流水并将申请退回“待确认”，随后由申请人重新选择流水。
- 等待认账、待确认和待审核页面的操作成功并进入后续状态后，前端统一返回开票记录列表，由用户从最新状态入口继续处理。
- 人工开票的提交幂等标识通过浏览器兼容的 UUID v4 生成器创建：优先使用 `crypto.randomUUID()`，普通 HTTP 环境回退到 `crypto.getRandomValues()`，旧环境再使用非安全随机数兜底，避免因浏览器 API 缺失导致整页空白。该标识仅用于重复提交去重，不作为认证或授权凭据。
- 人工开票表单在备注下方提供一张选填的支付凭证图片。前端只接受 JPG、PNG、WebP 且原图不超过 10 MB，显示本地预览并允许提交前移除；服务端重新识别真实图片格式，拒绝 SVG、GIF、动图和伪造扩展名，自动旋转、剥离元数据并转为 WebP。输出最长边不超过 1200px，通过质量和尺寸阶梯压缩到不超过 600 KB，压缩并发固定为 1，原图不落盘。
- 支付凭证采用“先幂等创建申请、再上传图片”的两阶段提交。上传失败时保留前端已选图片和同一幂等标识，再次提交只重试上传，不重复创建申请；凭证一旦保存不得替换。同一压缩内容按 SHA-256 分片路径复用磁盘文件，数据库仅保存申请关联、内容哈希、相对路径、文件大小和像素尺寸，不保存 BLOB。
- 流水开票查看详情、待审核页和开票成功页在共用的申请人信息区底部展示支付凭证缩略图，点击后通过同一受保护接口查看；没有凭证时显示“-”。申请人本人、管理员和财务可以读取图片，其他角色只显示“无查看权限”，不得把凭证目录改成公开静态资源。
- 待审和开票中的申请金额通过 `invoice_flow_allocations` 预占；审核页只读展示本次实际开票金额，不再额外展示“流水剩余全额”标签。申请的项目信息快照开启时，票据预览备注从所选流水认账结果的 `match_results.income_project` 读取 NC 项目名称，多个名称去重后按认账结果顺序显示第一个并追加“ 等”，单个名称不追加，缺失时显示“-”；关闭时备注留空。备注列保留足够最小宽度并允许连续编码强制换行，不得被票据容器裁切。金额合计大写字段按实际开票金额转为人民币大写；申请的捐赠日期快照开启时，其他信息中流水开票使用所选流水交易日期显示“捐赠日期：YYYY-MM-DD”，订单开票按未释放的订单分配 `bill_date` 去重排序，单一日期显示“YYYY-MM-DD”，多个不同日期显示最早至最晚的“YYYY-MM-DD至YYYY-MM-DD”，缺失时显示“-”；关闭时不生成捐赠日期行。确认开票时由服务端固定使用事务内已确定的申请开票金额，不接受客户端修改，并将该金额记录到申请和分配记录。单笔流水允许对应多条开票分配，可用金额统一按“流水收入 - 待审/开票中预占 - 已开票实际金额”计算。
- 流水查找使用 `invoice_match_tasks`，订单查找使用独立的 `invoice_order_lookup_tasks`；两张表都是可恢复的数据库持久化队列，分别使用消费者命名锁，避免订单事实扫描阻塞流水开票。订单任务按“开票窄表检查、订单事实扫描、结果收敛”记录阶段，系统异常最多自动重试三次。创建或重新查找事务提交后唤醒对应 Worker，队列空闲时每 60 秒兜底检查。
- 流水查找整段使用与认账平台一致的 MySQL 重任务命名锁协议。订单先查 `invoice_order_claims`，再按 `bill_details` 热表、每个月归档表及 `invoice_only_order_details` 分段取得并释放同一重任务锁；认账任务占用优先级锁时，票据查找释放共享锁并等待。票据任务不得使用 `recognition` 类型抢占认账优先级，也不得从重任务锁内部再次取得同一锁。
- 本地 Vite 开发环境的匹配 Worker 状态保存在 `globalThis`，模块热更新时必须刷新全局状态中的任务处理函数引用，并在调度器版本变化时清理旧定时器；生产环境仍通过进程重启加载新版本。
- 人工开票表单已接入所有订单明细，不限支付渠道、认账规则或明细包类型。申请人逐行填写任意类型订单号，服务端先扫描 `invoice_order_claims` 中的订单号、其他单号1和其他单号2，再直查 `bill_details` 热表、最近 24 个月的月归档表和 `invoice_only_order_details`，不要求申请人判断单号类型。三类订单号不建二级索引，扫描服从认账优先锁并按事实表分段释放，不得按用户输入直接信任金额、认账状态或业务类型。
- 订单开票候选、预占和最终开票的统一资格不校验支付渠道、规则 ID 或 `T+1 / 打包明细` 类型。查询截止日按上海当前月份的月初减 24 个月计算，早于截止日的订单不查找，候选确认和最终开票也必须复核该边界。普通认账订单只有现有事实 `total_amount` 大于 0、非退款、已完成认账并仍处于可用业务状态时才能开票；`invoice_only` 不认账明细仅豁免到账认账和分账完成校验，仍必须满足 24 个月、正金额、全局占用和最终实时复核。`split_replaced` 父明细只有存在拆分子明细且所有子明细均已认账时可用；`unmatched_package`、未认账、零金额、负数、退款和不可用业务状态候选保留原因但不可选择。
- 同一输入单号允许对应多条订单明细。只有每个输入都恰好命中一条可开票明细、且不存在已开票或其他不可用候选时，后台才自动确认并进入“待审核”；存在多条候选、不可用候选或任一输入无匹配结果时，整条申请进入“待确认”。系统保留已匹配的候选，并在无匹配结果的订单号下提示“该订单明细无匹配结果”。已开票候选置灰不可选并显示“已开票”胶囊。没有可用候选或完全未匹配的输入可跳过，但整批至少要选择一条可开票明细才能提交审核；全部输入均无候选的待确认申请可取消，提交审核按钮不可用。历史匹配失败记录继续按原状态处理。多个不同单号指向同一订单明细时只建立一条金额分配。
- 订单明细待确认页标题为“订单明细开票”，标题下不显示操作说明。候选明细按输入订单号分组，支持多选。匹配失败页保留“订单明细确认”标题及操作说明。候选来源展示实际规则名称，不硬编码支付渠道。候选摘要行和订单开票审核页明细列固定展示认账结果 `match_results.platform_project_name` 的“平台项目名称”；直接认账使用当前明细结果，拆分明细按子明细认账结果顺序去重展示，缺失时显示“-”，不得改用订单原始商品名称、认账字段值或票据备注的项目名称回退口径。候选单号最多展示订单文件上传时固化的三类非空单号，并使用字段快照中的实际名称（例如“账务流水号、业务流水号、商户订单号”）；缺少某个单号值时不显示空行，同一单号值只展示一次，历史候选缺少名称快照时才回退通用名称。升级前遗留的四类候选按主订单号、财务流水号、业务流水号、商户订单号顺序去重并最多保留三类；前序单号重复或为空时允许旧商户订单号补位，确认后统一保存为当前三类单号。订单事实的 `description` 保存命中认账条件所配置字段的值，并继续用于审计和认账字段来源恢复；规则条件已重建时只针对当前申请候选从 `raw_data` 按唯一相同值还原，无法唯一判断时使用通用字段名。新候选和分配必须快照单号实际名称及认账字段名，避免后续规则调整改变待确认或待审核页面含义。
- `invoice_order_claims` 使用 `(source_type, bill_detail_id)` 作为订单开票全局唯一占用键：`recognition_order` 对应 `bill_details`，`invoice_only` 对应 `invoice_only_order_details`。占用同时保存 `partition_date`、订单号和两个其他单号，三类订单号不建二级索引。候选和分配唯一约束同样包含 `source_type`；审核驳回释放 `reserved` 占用，确认开票将分配与占用标记为 `invoiced`，实际退款订单在红冲后标记为 `refunded` 并继续阻止再次开票。超过 24 个月且状态为 `invoiced` 或 `refunded` 的占用按月搬入 `invoice_order_claims_archive_YYYYMM`。
- 当前确认开票不调用第三方电子票据接口，而是在同一事务中用上海时间直接生成 `YYYYMMDDHHmmss` 格式的 14 位模拟票据号码并写入 `invoice_requests.invoice_no`。该字段不建索引，不使用序列表、锁或冲突重试；这是测试阶段的临时逻辑，秒内并发可能重复。迁移不为历史 `invoice_success` 记录补票据号码，历史无号码记录不能通过票据号码申请退款，通过订单号命中后也会明确匹配失败。
- 开票记录中的“开票成功”记录可点击整行进入开票成功页。流水、订单的成功详情和美团单票共用单票详情组件。流水和订单成功详情的内容最大宽度为 1280px。流水和订单成功详情标题为“人工开票”，标题旁显示任务状态胶囊，标题下方省略说明。成功详情包含票据预览和申请人信息，票据号码和校验码显示“-”，金额和开票日期来自开票记录，“票据预览”标题下方显示“票面为仿真内容”，区块右上角显示无链接、无点击事件的“查看真票”胶囊，暂不对接真实票据跳转。页面不提供驳回或确认开票操作。申请人信息与流水开票查看详情共用同一组姓名、手机号、邮箱、邮寄地址和备注字段及样式。
- 退款红冲统一按批量订单号任务处理，单笔退款就是只填写一个订单号的批量任务。每次最多填写100个去重订单号；提交弹窗等待接口确认任务入队，成功后把“排队中”任务写入列表缓存，用户点击确认返回列表即可立即看到。后台只扫描状态为 `invoiced` 的 `invoice_order_claims` 热表和全部 `invoice_order_claims_archive_YYYYMM` 月归档表中的订单号、其他单号1、其他单号2，不查询未开票订单或订单事实表。一个输入订单号可以匹配多张票据，多个输入或订单明细命中同一票据时按原开票申请归并为一条结果；所有可用匹配直接生成 `pending_review` 结果，不再经过退款 `pending_confirmation`。无可用票据时任务进入 `no_refund_needed`，系统异常仍使用 `match_failed`。
- 每个 `invoice_refund_results` 对应一张原票据；生成结果时按原开票申请 ID 顺序锁定 `invoice_requests`，并在同一事务检查该票据不存在 `pending_review` 或 `red_flushed` 有效结果，以替代会永久阻止驳回票据再次申请的静态唯一约束。`invoice_refund_orders` 保存该票据中被输入单号实际命中的订单明细和全部命中输入；历史驳回结果允许保留相同票据和订单快照。管理员或财务审核通过时红冲整张票据：实际退款订单占用从 `invoiced` 改为 `refunded`，同票据未退款订单占用删除；驳回只把结果改为 `rejected` 并保存操作轨迹，不修改原开票、订单分配或占用。
- 退款审核页不展示结果内部 ID、页头业务说明或订单区重复说明。订单表“处理结果”列把当次实际退款明细显示为“退款”，悬停提示“无法再开票”；原票据中未被当次退款命中的明细显示为“正常”，悬停提示“可重新开票”。审核区按正常订单数量显示结果：全部退款时说明所有订单不可再开票，部分退款时说明正常订单数量及 24 个月内仍可开票。驳回结果继续明确显示未执行红冲且占用不变。
- `invoice_refund_task_operations` 追加保存 `submitted`、历史兼容 `confirmed`、系统 `matched`、`approved` 和 `rejected` 操作及账号、时间和快照。所有登录用户可创建和查看，只有管理员或财务人员可审核通过或驳回。批次只要仍有 `pending_review` 结果就保持待审核；全部结果均已 `red_flushed` 或 `rejected` 后统一进入 `completed`。退款列表订单号每行一条、最多直接显示三条，超过时由“…”弹窗查看全部；待审核任务显示输入总数和实际命中票据的输入订单号去重数。
- 提供 tRPC 健康接口、认证接口以及生产环境静态资源和 SPA 路由回退。
- 提供本地开发、类型检查、生产构建、PM2 运行和带自动回滚的部署脚本。

### 尚未实现

- `/dashboard` 的银行到账户汇总表尚未接入真实指标或业务数据。
- 流水或订单待审页的“确认开票”目前只记录本系统中的实际开票金额、成功状态和模拟票据号码，退款审核通过也只记录本系统红冲状态；尚未对接外部电子票据开具、红字冲销、票据文件下载或真实票据信息回写。
- 待开发的第三方开票链路应把服务端统一生成的票据预览字段传给第三方平台，并以对方返回的票据代码、票据号码、校验信息、开票日期和票据文件等结果替换本地模拟号码逻辑；不得把前端显示值直接当作可信请求数据。
- 当前未实现开票记录导入导出。

新增业务功能时，先确认数据模型、权限边界、接口输入输出和与认账平台的共享范围，不要基于占位页面猜测业务规则。

## 技术结构

- 前端使用 React、React Router、TanStack Query、tRPC React、Tailwind CSS 和 Radix UI 组件。
- `src/main.tsx` 按 `BrowserRouter -> TRPCProvider -> AuthProvider -> App` 顺序装配应用。
- `src/App.tsx` 负责路由保护、顶部导航、用户信息和业务页面入口。
- `src/pages/InvoiceRecordsPage.tsx` 查询真实流水和订单开票记录、轮询运行中状态，并按开票方式提供请求确认、候选确认、审核和失败后重新匹配入口。
- `src/pages/ManualInvoicePage.tsx` 负责人工开票表单；流水和订单均提交真实申请，订单金额不接受手工填写，并在备注下方完成支付凭证选择、预览、移除和上传失败重试。
- `src/pages/InvoiceRequestConfirmationPage.tsx` 展示等待认账问题、开票申请摘要和申请人联系信息，并提供申请人取消请求。
- `src/pages/InvoiceFlowConfirmationPage.tsx` 查询并确认全部银行流水候选，按精确或模糊模式控制未认账候选是否可选；模糊查找同时补录票据申请信息。
- `src/pages/InvoiceOrderConfirmationPage.tsx` 按输入单号分组展示订单候选、不可用原因、认账字段来源和窄表保存的全部单号，由申请人对每组候选进行多选确认；页面文案和候选来源名称不硬编码支付渠道。
- `src/pages/InvoiceReviewPage.tsx` 按开票方式展示已选流水或已占用订单明细，在票据预览下方展示共用申请人信息，并由管理员或财务人员记录实际开票金额。
- `src/pages/InvoiceSuccessPage.tsx` 展示已开票票据预览和申请人信息，不展示匹配明细或操作按钮。
- `src/pages/SettingsPage.tsx` 展示管理员票据信息设置，保存票据代码、复核人模式/自定义值、收款人和两项自动填写开关，并提示只影响后续新申请。
- `src/components/InvoiceApplicantInformation.tsx` 在流水开票查看详情、待审核页和开票成功页共用申请人信息，并按当前用户权限加载支付凭证预览。
- `src/pages/RefundRecordsPage.tsx` 展示淡红色退款红冲列表、运行中状态轮询和审核或只读详情入口。
- `src/pages/NewRefundRequestPage.tsx` 按订单号提交批量退款任务，在弹窗内等待接口确认入队并缓存排队任务。
- `src/pages/RefundReviewPage.tsx` 展示原票据和全部订单分配，并由管理员或财务人员确认整票红冲或驳回误匹配票据。
- `src/components/InvoiceRequestMatchResult.tsx` 复用等待认账和待审核状态的“申请与流水匹配结果”模块。
- `src/Login.tsx` 负责账号密码与动态验证码两阶段登录界面。
- `src/hooks/useAuth.tsx` 维护前端用户状态，并封装登录、二次验证和退出操作。
- `src/providers/trpc.tsx` 使用 `/api/trpc` 批量请求，固定携带 Cookie，并共享 QueryClient。
- 后端使用 Hono 承载 HTTP 服务，使用 tRPC 定义类型安全接口，使用 Drizzle ORM 访问 MySQL。
- `api/boot.ts` 在开发环境作为 Vite Hono 入口，在生产环境同时提供 API、静态资源和 SPA 回退，并在配置数据库后启动流水匹配队列、订单专用查找队列和退款查找队列。
- `api/router.ts` 注册 `ping`、`auth`、`dashboard`、`invoice`、`refund` 和 `settings` 路由。
- `api/settingsRouter.ts` 提供管理员读取和保存票据信息设置的接口，并校验自定义复核人不能为空；`api/lib/settingsAuthorization.ts` 保存服务端管理员角色断言，`api/lib/ticketSettings.ts` 负责设置持久化及申请创建事务中的锁定快照读取。
- `api/lib/invoiceFlowService.ts` 负责申请、候选、金额预占、状态流转和实际开票金额记录。
- `api/paymentVoucherRoutes.ts` 提供受会话保护的支付凭证上传和读取接口；上传请求还要求同源及自定义请求头，文件不会通过公共静态目录暴露。
- `api/lib/invoicePaymentVoucherImage.ts` 负责图片真实性校验和单并发 WebP 压缩；`api/lib/invoicePaymentVoucherService.ts` 负责内容寻址落盘、不可变关联和读取权限检查。
- `api/lib/invoiceMatchQueue.ts` 负责流水查找任务的顺序领取、跨实例单消费者、租约恢复、等待认账和系统异常重试。
- `api/lib/invoiceLookupQueuePolicy.ts` 保存流水整任务加锁、订单分段加锁和消费者命名锁派生规则。
- `api/lib/invoiceOrderLookupQueue.ts` 负责订单专用持久化队列的领取、跨实例单消费者、租约恢复和系统异常重试。
- `api/lib/invoiceOrderLookup.ts` 先查开票占用窄表，再按原始单号依次扫描 24 个月内的 `bill_details` 热表、月归档表和 `invoice_only_order_details`；同一单号对应多条明细时原样返回候选，不得猜测唯一订单，明细身份使用 `source_type + bill_detail_id`。
- `api/lib/invoiceOrderEligibility.ts` 负责所有订单明细的统一资格判断和按分金额计算。
- `api/lib/invoiceOrderService.ts` 负责订单申请、候选快照、实时复核、唯一占用、驳回释放和确认开票状态流转。
- `api/lib/refundService.ts` 负责批量退款任务、已开票订单定位、提交人确认、逐票据唯一结果、订单占用释放和审核红冲。
- `api/lib/refundLookupQueue.ts` 直接从退款任务表领取查找任务，负责跨实例单消费者、租约恢复和系统异常重试。
- `api/lib/crossAppDbHeavyLock.ts` 实现与认账平台一致的数据库重任务命名锁和认账优先策略。
- `db/schema.ts` 映射共享认证表、只读银行流水字段和票据业务表。

## 页面与路由

```text
/login       登录与动态验证码验证
/dashboard   年度已开票数、红冲票据数真实统计和其他演示指标
/invoices    真实流水开票记录与状态入口
/invoices/new 人工开票表单
/invoices/:invoiceId/request-confirmation 等待认账开票请求确认页
/invoices/:invoiceId/confirm 多候选银行流水确认页
/invoices/:invoiceId/order-confirm 多候选订单明细确认页
/invoices/:invoiceId/review 流水或订单开票审核与实际金额确认页
/invoices/:invoiceId/success 流水或订单开票成功票据与申请人信息页
/refunds     退款红冲记录与状态入口
/refunds/new 批量订单号退款表单
/refunds/results/:resultId/review 单张票据退款审核或已红冲只读详情页
/settings    仅管理员可进入的系统设置页
```

- 未登录访问受保护路由时跳转到 `/login`。
- 已登录访问 `/login` 时跳转到 `/dashboard`。
- `/` 和未知前端路径最终跳转到 `/dashboard`，再由登录保护决定是否进入登录页。
- 公共应用布局的最小宽度为 1034px，页头和正文内侧左右各留 32px。正文可用宽度不足时，通过浏览器底部横向滚动整页。根元素使用 `scrollbar-gutter: stable`，切换长短页面时保持内容水平位置。业务导航支持横向滚动并隐藏导航自身的滚动条。
- 页内票面使用预览区提供的可用宽度。在公共应用布局的最小宽度下，正文宽 970px，扣除预览区 48px 内边距和 2px 外框后，票面可用宽度为 920px。新建人工开票页的开票选项和成组表单字段保持双列，窄视口通过整页横向滚动查看右列。
- 页面最小宽度由公共变量维护。数据面板顶部的三个统计模块固定三列。数据面板汇总表和美团门店认账明细随容器和内容排版。
- 页面顶部返回入口统一使用 36 × 36px 的左箭头按钮。悬停时加深蓝色底色和箭头颜色，键盘聚焦时显示轮廓。各入口保留对应的返回目标和无障碍名称。

## 共享认证边界

- `DATABASE_URL` 必须指向包含认账平台 `users` 和 `sessions` 表的同一数据库。
- `APP_SECRET` 必须与认账平台保持一致，否则无法解密已有双因素验证密钥。
- Cookie 名称固定为 `session_token`。浏览器 Cookie 不区分端口，因此同一主机名下的 `3001` 和 `3002` 可以共享登录状态。
- 本地访问必须统一使用 `localhost` 或统一使用同一个主机名；混用 `localhost` 与 `127.0.0.1` 时 Cookie 不共享。
- 修改 `users`、`sessions`、密码哈希、双因素密钥格式、Cookie 名称或会话规则时，必须同时评估认账平台兼容性。
- 当前票据系统只读取和维护共享认证字段，不负责创建账号、重置密码、解锁账号或配置双因素验证。

## 登录关键逻辑

### 账号密码

1. `auth.login` 先按客户端 IP 执行登录频率检查，再查询用户名。
2. IP 限速保存在当前 Node.js 进程内存中：每个 IP 在 60 秒窗口内最多允许 3 次登录请求，第 4 次开始拒绝并返回剩余等待秒数。
3. 用户不存在、已停用、已锁定或密码错误时拒绝登录；不存在和密码错误使用相同的通用提示。
4. 密码使用 `bcrypt.compare` 与 `users.password_hash` 比较。
5. 密码每错误一次增加 `login_failed_attempts`；累计达到 3 次时写入 `locked_at`，账号不会自动解锁。
6. 密码验证成功后把失败次数清零并清除锁定时间，再根据双因素配置决定创建会话或进入动态码步骤。

IP 限速依赖 `x-forwarded-for`、`x-real-ip`、`cf-connecting-ip` 等请求头。调整代理部署时，必须确认上游正确覆盖这些头，避免客户端伪造或所有用户被识别为同一 IP。

### 双因素登录

- 仅当 `two_factor_enabled` 为真且 `two_factor_secret` 非空时进入动态码步骤。
- 密码验证成功后生成一次性登录票据；票据只保存在当前 Node.js 进程内存中，有效期 5 分钟。
- 同一票据最多允许 5 次错误动态码；达到上限或票据过期后必须重新输入账号密码。
- 服务重启会使所有未完成的双因素登录票据立即失效；多实例部署时当前内存票据不能跨实例共享。
- 双因素密钥格式为 `iv.tag.ciphertext`，各段使用 Base64URL；使用 `SHA-256(APP_SECRET)` 生成 AES-256-GCM 解密密钥。
- 校验动态码前移除输入中的空白字符，再交给 `otplib` 验证。
- 动态码验证前重新检查用户是否存在、是否启用、是否锁定以及双因素配置是否仍有效。

### 会话

- 会话令牌由 32 个随机字节生成，并编码为 64 位十六进制字符串。
- 登录成功后把令牌写入 `sessions` 表，有效期为 7 天。
- Cookie 当前属性为 `Path=/`、`HttpOnly`、`SameSite=Lax`、`Max-Age=604800`，未设置独立 `Domain`。
- 每次 tRPC 请求从 Cookie 读取令牌，查询未过期会话及用户；用户停用后即使会话仍存在也不会进入登录态。
- `auth.me` 允许未登录调用，用于前端启动时恢复用户状态。
- 退出登录时删除数据库会话并让浏览器 Cookie 立即过期。
- 当前实现不会自动删除数据库中已经过期的历史会话；新增清理机制时需要与认账平台统一口径。

## API 与权限边界

```text
ping                       公共查询，返回服务状态和时间戳
auth.login                 公共变更，账号密码登录
auth.verifyTwoFactorLogin  公共变更，完成动态码登录
auth.me                    公共查询，返回当前用户或 null
auth.logout                登录后变更，删除当前会话
dashboard.summaryMetrics     登录后查询，返回按上海自然年统计的已开票数、红冲票据数及当前待审核数
invoice.create             登录后变更，创建流水开票申请和匹配任务
invoice.lookupOrders       登录后查询，按一至多个未指定类型的订单单号精确查找订单明细
invoice.createOrder        登录后变更，创建订单开票申请
invoice.list               登录后查询，读取开票记录
invoice.detail             登录后查询，按开票方式读取申请、候选和分配明细
invoice.confirmFlow        登录后变更，申请人确认候选流水；模糊查找同时提交补录信息
invoice.confirmOrders      登录后变更，申请人从待确认或部分匹配失败申请逐个确认订单候选并建立唯一占用
invoice.recheckRecognition 登录后变更，申请人手动启动等待认账复查
invoice.retryMatch         登录后变更，申请人重新提交匹配失败的流水或订单任务
invoice.cancelRequest      登录后变更，申请人取消等待认账或待确认请求并保留记录
invoice.rejectReview       管理员或财务变更，驳回开票并退回待确认
invoice.markIssued         管理员或财务变更，记录实际开票金额
POST /api/invoices/:id/payment-voucher  申请人上传本人申请的一张支付凭证
GET  /api/invoices/:id/payment-voucher  申请人本人、管理员或财务读取支付凭证
refund.create              登录后变更，按1至100个订单号创建批量退款任务
refund.list                登录后查询，读取退款任务及逐票据结果
refund.taskDetail          登录后查询，读取任务、订单匹配候选和操作轨迹
refund.resultDetail        登录后查询，读取单张票据的退款订单和全部原订单
refund.approve             管理员或财务变更，红冲整票并处理退款/未退款订单占用
refund.reject              管理员或财务变更，驳回单张匹配票据且不修改订单占用
settings.ticketInformation 管理员查询，读取当前票据信息设置
settings.updateTicketInformation 管理员变更，保存票据信息设置且只影响后续新申请
```

- 使用 `publicQuery` 暴露无需登录的接口。
- 使用 `authedQuery` 保护需要登录的接口；未登录时统一返回 `UNAUTHORIZED` 和“请先登录”。
- 新增票据业务接口时，不要因为页面已受路由保护而省略服务端鉴权。
- 候选确认（包括部分匹配失败申请的成功候选）、人工认账复查、匹配失败后重试以及等待认账或待确认申请的取消均在服务端校验申请人本人；开票驳回和实际开票确认在服务端限制为 `admin` 或 `finance`，系统设置读取和保存严格限制为 `admin`。
- 开票、退款记录和申请详情当前对所有已登录角色可见；如需按部门或申请人隔离，必须同时调整查询接口，不能只改前端。
- 新增敏感操作前必须明确角色权限并在服务端执行检查，不能只隐藏前端按钮。

## 数据库边界

- `users` 和 `sessions` 是与认账平台共享的既有表，本项目的 Drizzle 定义必须与真实表结构保持兼容。
- `users.role` 当前映射为 `admin`、`operator`、`finance`；前端分别显示管理员、运营人员、财务人员。
- `sessions` 通过唯一令牌定位会话，并为令牌和用户 ID 建立索引。
- `bank_accounts`、`bank_flows`、`match_results`、`recognition_tasks`、`recognition_rules`、`counterparty_records` 和 `multi_day_match_group_flows` 是认账平台共享表。票据系统读取银行/到账账号设置、银行流水匹配字段、认账状态、认账来源证据和审核页票据预览所需的 NC 项目名称，用于直捐年度汇总及排除明细认账银行到账；不修改认账结果及认账平台配置。
- `order_files` 是认账平台的订单上传文件元数据表，不是开票记录表。票据系统只读取规则、明细包类型和上传时固化的 `invoice_order_no_field_snapshot`，用于解释历史订单的三个单号字段名。
- 票据业务表包括 `ticket_platform_settings`、`invoice_requests`、`invoice_payment_vouchers`、`invoice_match_tasks`、`invoice_order_lookup_tasks`、`invoice_flow_candidates`、`invoice_flow_allocations`、`invoice_platform_allocations`、`invoice_order_request_inputs`、`invoice_order_candidates`、`invoice_order_allocations`、`invoice_order_claims`、`invoice_status_events`、`invoice_refund_tasks`、`invoice_refund_results`、`invoice_refund_orders` 和 `invoice_refund_task_operations`；批量退款替换迁移为 `db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql`，会直接删除尚未正式使用的 v0.1.18 三张旧退款表，并把占用热表及全部月归档表的状态扩展为 `refunded`。
- `invoice_requests.lookup_mode` 使用 `exact` 或 `fuzzy` 区分查找模式；模糊查找使用 `account_name_month_keyword` 查找方式和 `arrival_month` 保存自然月。`amount_mode` 使用 `specified`、`full_available` 或 `unspecified`，其中 `unspecified` 只允许用于模糊申请完成信息补录前。票据抬头、税号和手机号在数据库中允许暂时为空，但进入待审核前必须在确认事务中补齐。
- `invoice_match_tasks` 只保存流水查找任务，`invoice_order_lookup_tasks` 只保存订单查找任务；退款查找队列字段直接合并在 `invoice_refund_tasks`，以 `queue_status + available_at + id` 调度并使用租约索引，因此不再需要 `invoice_refund_lookup_tasks`。退款任务输入、业务状态和队列状态在一个事务内创建。
- `ticket_platform_settings` 只使用 `id = 1` 的单行保存票据代码、复核人模式/自定义值、收款人、两项自动填写开关和最后更新人；`invoice_requests` 是开票请求主表，集中保存 ID、请求时间、开票来源、开票方式、查找流水信息、申请金额和抬头至备注等开票资料。两项非空布尔快照固定自动填写行为，四项可空文本/模式快照以 `NULL` 区分升级前历史申请；`reviewer_id/reviewer_account` 固化实际确认开票账号。一对多的候选流水、选中流水分配、申请订单号、订单候选和订单分配仍保存在子表，通过详情接口聚合返回。`invoice_no` 是新增在主表上的可空票据号码字段，不建索引。
- `invoice_payment_vouchers` 每个申请最多一行，只保存压缩成品的 SHA-256、相对存储键、WebP 类型、字节数、像素尺寸和上传人；不保存原始文件名或图片二进制。申请删除时关联元数据级联删除，但内容寻址文件不会由数据库级联清理，文件清理必须先核对是否仍被其他记录引用并经备份后单独执行。
- 四张退款表职责固定：`invoice_refund_tasks` 保存批次输入、查找结果、申请人、当前业务状态和队列状态；`invoice_refund_results` 每个任务对每张匹配原票据生成一行，历史驳回后允许同票据在后续任务再次出现；`invoice_refund_orders` 保存当次匹配到的实际退款订单快照；`invoice_refund_task_operations` 追加保存提交、匹配、审核通过和驳回轨迹。未退款订单由原票据的 `invoice_order_allocations` 减实际退款订单推导，不在退款表重复保存；同票据当前有效退款结果的唯一性由锁定原开票申请后的事务检查保证。
- 票据系统不再使用 `invoice_recognized_projection_jobs` 和 `recognized_invoice_orders` 投影结构。订单事实中的主订单号使用 `bill_no`，两个其他订单号使用 `invoice_other_order_no_1`、`invoice_other_order_no_2`；字段名快照来自 `order_files.invoice_order_no_field_snapshot`。
- 订单明细日新增规模约 150 万条，且业务绝大多数为 `T+1`。三类单号索引及等价的哈希/拆行定位表会带来过大磁盘消耗，当前不采用也不作为默认优化建议，不得恢复旧 `invoice_order_identifiers` 或建立等价新索引。由于明细类型基数低且数据高度集中于 `T+1`，按 `T+1 / 打包明细` 分区几乎不减少主要查询的扫描量，当前不按明细类型分区，也不将其重复作为后续接口开票的性能方案。
- 订单明细匹配已纳入 `invoice_order_lookup_tasks` 持久化队列和后台 Worker。后续接口仍应使用“事务内入队、后台低优先级分段扫描、状态异步收敛”的方式，不得恢复接口内同步扫描或绕过认账优先重任务锁。
- `invoice_order_request_inputs` 保存申请人实际填写的去重单号；`invoice_order_candidates` 保存候选事实、全部单号、认账项目和认账字段名快照；`invoice_order_allocations` 按来源和明细 ID 保存预占或已开票金额；`invoice_order_claims` 以 `(source_type, bill_detail_id)` 复合主键保证跨申请只能存在一个有效占用，并额外保存 `partition_date` 和三类单号。候选和分配的唯一索引包含相同来源字段，三类单号不建索引。
- 订单开票票据备注优先使用认账结果的 `match_results.platform_project_display_name`，其次使用 `platform_project_name`，两者缺失时才回退 `income_project`。展示前去除公益平台、平台项目或 NC 项目的编码前缀，正常格式为“公益平台 / 平台项目名称”；订单申请与最终确认开票时把该内容写入订单候选和分配快照。流水开票仍按原逻辑使用 `income_project`，不得随订单备注规则一起改变。
- 规则的开票单号字段修改只影响之后上传的订单文件；历史文件始终使用上传时固化的字段快照，避免把当前规则错误套到历史 `raw_data`。如确需修复历史字段，必须先确认历史 `raw_data` 确实保存了目标列，再设计一次性、可审计的专项重投影脚本，不能直接批量替换快照。
- `invoice_flow_allocations.request_id` 唯一、`bank_flow_id` 非唯一；这一约束允许一个申请只占用一条流水，同时允许同一流水分多次开票。
- 金额计算统一先转换为整数分，数据库以 `decimal(18,2)` 保存；预占和确认开票必须在事务内锁定申请、银行流水和该流水的全部分配记录后复算余额。
- 数据库连接由 `api/queries/connection.ts` 延迟创建；认证查询使用 Drizzle，流水业务和命名锁使用 `mysql2/promise` 独立连接。
- 首次启用流水开票时，必须在同一共享数据库依次执行 `db/migrations/migrate-v0.1.2-invoice-flow-queue.sql`、`db/migrations/migrate-v0.1.4-invoice-amount-mode.sql` 和 `db/migrations/migrate-v0.1.5-invoice-fuzzy-lookup.sql`。已有基础业务表的环境升级时按缺失情况补执行增量迁移；三个脚本都不修改 `bank_flows`、`users` 或 `sessions`。
- 启用订单事实直查前，先在认账平台执行 `migrate-v10.71-order-invoice-fields.sql`，完成 `bill_details` 热表及月归档表的两个其他单号字段和 `order_files` 字段快照迁移，再在共享库执行 `db/migrations/migrate-v0.1.16-order-fact-lookup.sql`。该迁移扩展开票窄表、建立订单专用队列、搬迁旧订单队列任务，并删除原 `recognized_invoice_orders` 热表及月归档投影表。
- 启用不认账订单开票前，先在认账平台执行 `migrate-v10.72-invoice-only-orders.sql` 创建三张独立事实表，再执行票据迁移 `db/migrations/migrate-v0.1.23-invoice-only-order-source.sql`。两项迁移都完成后才能部署读取不认账明细的新代码；回退应用时保留独立事实表及带来源的候选、分配和占用记录，不能删除已开票防重依据。
- 启用票据信息设置前，必须在已完成 v0.1.23 来源迁移的票据业务库执行 `db/migrations/migrate-v0.1.24-ticket-information-settings.sql`。迁移创建或扩展 `ticket_platform_settings`，并给 `invoice_requests` 增加两项非空开关快照、四项可空设置快照及实际复核账号字段；历史申请的新增文本与复核字段保持 `NULL`，两项开关通过默认值保持开启。生产环境统一使用 `scripts/migrate-v0.1.24.mjs` 检查、执行和回读；部分字段或类型异常的混合状态必须停止人工核对。
- `db/migrations/migrate-v0.1.16-order-fact-lookup.sql` 的投影表删除不可由应用自动回滚。执行前必须备份原投影表；回退旧应用时先恢复投影表，再把订单任务迁回 `invoice_match_tasks`。新增开票窄表字段和订单专用队列表可暂时保留，不影响旧表读取。
- 若历史配置曾把 `TICKET_DATABASE_URL` 指向独立票据库，主迁移完成后还要在该旧票据库执行 `db/migrations/migrate-v0.1.16-drop-recognized-invoice-projection.sql`；该脚本只删除原投影热表和月归档表，不访问共享业务表。
- 启用订单开票状态流转前，在订单索引迁移完成后执行 `db/migrations/migrate-v0.1.7-order-invoice.sql`，确认四张订单申请业务表存在且 `invoice_requests.lookup_method` 已包含 `order_numbers`。该迁移不修改订单事实、认账结果、用户或会话数据。
- 启用订单认账字段名动态展示前，在票据业务表所在的共享数据库执行 `db/migrations/migrate-v0.1.10-order-description-field.sql`。该迁移只给 `invoice_order_candidates` 和 `invoice_order_allocations` 增加可空字段并回填仍能关联现行规则条件的快照，不扫描或修改 `bill_details` 热表和月归档表。
- 升级到 `v0.1.13-local` 前，必须在窄表目标库执行 `db/migrations/migrate-v0.1.13-generic-order-no-fields.sql`；配置 `TICKET_DATABASE_URL` 时使用该库，否则使用 `DATABASE_URL`。迁移把热窄表和全部现存月归档窄表的四类旧字段收敛为订单号、其他单号1、其他单号2，删除旧商户订单号列；脚本可重复执行，但应用回退到 v0.1.12 前必须先恢复迁移前数据库备份。
- 启用退款红冲前，必须在票据业务表所在的共享数据库执行 `db/migrations/migrate-v0.1.18-refund-red-flush.sql`。该迁移给 `invoice_requests` 增加可空且无索引的 `invoice_no`，并创建退款请求、查找任务和状态事件表；不回填历史票据号码，不修改认账事实。回退应用时可保留新增字段和表，避免丢失已产生的退款审计记录。
- 启用支付凭证前，必须在票据业务表所在的共享数据库执行 `db/migrations/migrate-v0.1.19-payment-voucher.sql`，并为应用进程准备持久化且可写的凭证目录。回退应用时可保留表和文件；删除表、目录或孤立文件属于独立数据清理，必须先备份并确认引用关系。
- 启用公益平台年度收入与开票汇总前，必须在票据业务表所在的共享数据库执行 `db/migrations/migrate-v0.1.21-public-platform-summary.sql`。迁移新增 `invoice_platform_allocations` 并仅回填能够唯一解析一个公益平台的历史成功开票；无法唯一解析的历史数据保持未归属。回退应用时保留该表不影响旧代码；删除表会永久丢失已确认的平台归属审计记录。
- `db/migrations/migrate-v0.1.10-drop-legacy-order-index.sql` 会直接删除 `invoice_order_identifiers` 和 `invoice_order_index_jobs` 及其全部数据、索引和外键，属于不可逆的第二阶段清理。只有认账平台 v10.68 或更高版本、票据平台 v0.1.10 或更高版本均已部署、两端源码不再引用旧表、新投影任务无失败或活动任务并完成旧表备份时才能执行；执行后回退票据 v0.1.9 前必须先从备份恢复两张旧表。
- 升级到批量退款红冲前，必须使用 `scripts/migrate-v0.1.26.mjs` 执行 `db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql`。执行器只接受完整的三张旧表或完整的四张新表状态，并在删表前拦截运行中任务；按本版本明确决策不备份、不迁移旧退款数据，非空旧表必须显式增加 `--discard-legacy-data` 才能执行。迁移后保留四张新表和 `refunded` 占用状态，不提供降级 SQL。
- 启用退款按票据直接待审和驳回前，必须使用 `scripts/migrate-v0.1.27.mjs` 执行 `db/migrations/migrate-v0.1.27-refund-review-workflow.sql`。执行器要求 v0.1.26 四表结构完整，阻止排队、运行、重试中的退款任务及任何遗留 `pending_confirmation` 任务，迁移后回读任务/结果/操作枚举和六个新旧索引状态。迁移会先建立外键替代普通索引，再删除会永久阻止驳回历史重复出现的唯一索引；ALTER TABLE 会自动提交，迁移前必须备份四张退款表。新代码不能在旧枚举和旧唯一索引上运行，应用回退也必须先把新状态数据转换或恢复迁移前备份。
- 不要直接使用 `drizzle schema push` 代替可审查、可回滚的迁移脚本。

## 环境约束

生产环境必须提供：

```text
DATABASE_URL  共享认证数据库连接
APP_SECRET    与认账平台一致的应用密钥
INVOICE_PAYMENT_VOUCHER_DIR  可选，支付凭证持久化目录；默认 uploads/payment-vouchers
```

- `api/lib/env.ts` 只在生产环境启动时主动拒绝缺失变量；开发环境变量为空仍可能在数据库访问或双因素解密时失败。
- 本地推荐把 `.env` 链接到 `../资金池认账/.env`，不要复制或提交真实密钥。
- `.env`、`.env.*`、日志、备份、缓存、`node_modules`、发布包目录和 `uploads` 不得提交或打入发布包。凭证目录必须独立纳入服务器持久化和备份，不得依赖发布包或 `dist` 回滚。
- 本地运行、构建和两台测试服务器的部署入口统一维护在 `README.md`。

## 构建与部署关键逻辑

- `npm run build` 先用 Vite 构建前端到 `dist/public/`，再用 esbuild 把 `api/boot.ts` 打包为 `dist/ticketBoot.js`。
- 服务端构建会外置 Hono、tRPC、MySQL、Drizzle、bcrypt、dotenv、sharp、superjson、zod 等运行依赖，因此服务器不能只保留 `dist/`，还必须有与锁文件匹配的生产依赖。
- 生产启动命令为 `NODE_ENV=production PORT=3002 node dist/ticketBoot.js`。
- 发布包必须包含预构建 `dist/`、`package.json`、`package-lock.json` 和当前版本快照；排除项和完整发版步骤以 `AGENTS.md` 为准。
- 发布包统一通过 `npm run release:package` 生成，不再手工调用 `tar`。`scripts/package-release.sh` 会重新执行类型检查、测试和生产构建，设置 `COPYFILE_DISABLE=1` 禁止 macOS BSD tar 写入 AppleDouble 元数据，再调用 `scripts/validate-release-archive.mjs` 直接解析 gzip/tar 原始成员；发现 `._*`、敏感文件、不安全路径、缺失或空的必要文件时立即失败。
- 每次发版把根目录 `deploy-update-optimized.sh` 作为源文件，另存为 `releases/deploy-update-optimized-vX-local.sh`；服务器直接执行该独立脚本并显式传入发布包路径。
- 独立部署脚本的 `--check-database` 模式通过 Node.js 和现有 `mysql2`、`dotenv` 运行依赖读取服务器 `.env`，禁止在命令、文档或输出中暴露数据库密码。检查必须阻止沙盒库、非 `finance_user / finance_recon` 主库、必需表或字段缺失和流水、订单、退款任一查找队列仍有 `running` 任务；`queued`、`retry_wait` 和 `failed` 只提示，不阻止部署。
- `v0.1.4-local` 新增 `invoice_requests.amount_mode` 增量迁移。部署时先单独上传并执行 `db/migrations/migrate-v0.1.4-invoice-amount-mode.sql`，验证字段类型、非空约束和默认值后再切换应用代码；发布包内同时保留该 SQL 供审计和回溯。
- `v0.1.5-local` 新增 `lookup_mode`、`arrival_month`，扩展流水查找和金额模式枚举，并放宽模糊申请需要延后补录的字段。部署时先单独执行并回读验证 `db/migrations/migrate-v0.1.5-invoice-fuzzy-lookup.sql`，再切换应用代码。
- `v0.1.6-local` 新增文件级订单索引任务与稀疏单号索引。部署时先完成认账平台 v10.65、v10.66 迁移，再执行并验证 `db/migrations/migrate-v0.1.6-order-identifier-index.sql`，最后启动票据工作器。
- T+1 订单开票代码启用前必须先执行 `db/migrations/migrate-v0.1.7-order-invoice.sql`；应用回退时保留四张订单业务表和已有占用记录，避免重新部署后失去防重复开票依据。
- `v0.1.8-local` 一次发布订单开票状态流转和已认账订单窄表。部署顺序固定为认账 v10.67、票据 v0.1.7、票据 v0.1.8；历史投影按 1000 条批次并服从认账优先锁。
- `v0.1.9-local` 把流水与订单提交统一接入票据持久化查找队列，申请在查找期间保持“排队中”；订单窄表、实时订单事实及自动预占按有界阶段服从认账优先重任务锁。该版本无新增 SQL，回退到 v0.1.8 前必须先等待订单查找活动任务全部结束。
- `v0.1.10-local` 把订单明细确认页改为通用页面，按实际认账字段名展示 `description` 并在候选与分配中保存字段名快照；同时移除投影工作器对旧订单索引任务表的补建依赖。部署应用前必须执行字段名快照迁移；旧索引清理是部署后的条件式第二阶段操作，不能与应用切换混为一步。本版本重发包同时优化部署运行依赖判断：项目版本号或仅开发依赖变化不再触发 `npm ci`；确需安装时先做资源预检，并使用内存、CPU、磁盘 I/O、网络重试和总时长保护，该优化不新增数据库迁移和 npm 依赖。
- `v0.1.11-local` 修正人工开票税号提示和提交后列表的即时回显，并把开票匹配 Worker 从固定 1 秒轮询改为“事务提交后主动唤醒 + 最长 60 秒低频兜底”；数据库消费者锁、持久化任务状态和重试时间仍是跨进程一致性的依据。独立部署脚本后续补充统一数据库就绪检查、发布版本一致性、线上入口资源比对和精简 PM2 输出，不新增数据库迁移、npm 依赖或环境配置。
- `v0.1.12-local` 将已认账订单开票窗口限制为按上海自然日和 `partition_date` 计算的最近两年，截止日当天仍可开票；查询、预占和最终开票均复核边界。投影 Worker 改为按最早 `available_at` 或租约到期时间自适应调度，并每日分批清理已过期且可重建的投影窄表数据；不删除认账事实、开票申请、候选、分配或防重占用记录。本版本不新增数据库迁移、npm 依赖或环境配置。
- `v0.1.13-local` 将订单单号配置和已认账订单窄表收敛为订单号、其他单号1、其他单号2，并让订单待确认页对每个输入订单号支持选择一条或多条可用明细；金额和占用仍按唯一 `bill_detail_id` 去重。部署前必须执行通用订单单号字段迁移；本版本不新增 npm 依赖、环境变量或端口配置。
- `v0.1.14-local` 将订单候选单号收敛为三类非空单号并固化实际字段名，把等待认账改为人工启动复查，并让申请人可从匹配失败状态重新入队；无数据库迁移、npm 依赖或环境配置变化。
- `v0.1.15-local` 在原支付宝 `T+1` 订单开票之外，放开认账规则 ID `18`、`20`、`21`、`22`、`23`、`25`、`26`、`35` 的财付通 `T+1` 明细，并在候选、预占和最终确认开票三阶段统一按实时规则 ID 复核。本版本不新增数据库迁移、npm 依赖或环境配置。
- `v0.1.16-local` 删除认账完成后生成票据投影窄表的链路，订单开票先查 `invoice_order_claims`，再通过独立 `invoice_order_lookup_tasks` 队列直查最近 24 个月的 `bill_details` 热表和月归档表。同一输入允许多条候选，已开票候选进入待确认并置灰；三个订单号字段不建索引。部署必须先完成认账平台 v10.71 配套迁移，再执行票据 v0.1.16 迁移。
- `v0.1.17-local` 修正订单候选三类流水号的去重与名称对应，订单确认页直接展示认账结果的“平台项目名称”；同时精简开票记录的银行、流水号和订单号列，并调整匹配失败胶囊图标及重试提示。本版本不新增数据库迁移、npm 依赖、环境变量或端口配置。
- `v0.1.18-local` 新增测试阶段的 14 位模拟票据号码、退款红冲持久化队列、淡红色列表、按票据号码或已开票订单号定位、整票审核红冲和开票记录联动。部署前必须执行 `db/migrations/migrate-v0.1.18-refund-red-flush.sql`；本版本不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.19-local` 取消订单开票对支付渠道、规则 ID 和明细包类型的限制；新增支付凭证上传、服务端 WebP 压缩、受保护预览、开票成功页及待审页申请人信息，并统一订单待审页的平台项目名称口径。部署前必须执行 `db/migrations/migrate-v0.1.19-payment-voucher.sql`，新增生产依赖 `sharp` 和可选持久化目录变量 `INVOICE_PAYMENT_VOUCHER_DIR`；不修改端口或 PM2 应用名。
- `v0.1.20-local` 将数据面板的年度已开票数、年度退款红冲票据数和当前待审开票数接入真实统计，年度边界按上海自然年计算，红冲不扣减原已开票数；订单开票在待审、成功和红冲详情票据预览中按订单分配日期显示单日或“最早日期至最晚日期”。本版本不新增数据库迁移、npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.21-local` 将数据面板“公益平台开票数据”接入认账平台公益平台设置和入账结果，按上海自然年实时汇总 `split_amount`、开票金额、去重票据数及年度未开票差额；确认开票时固化单平台或多平台金额归属。部署前必须执行 `db/migrations/migrate-v0.1.21-public-platform-summary.sql`；本版本不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.22-local` 将数据面板“银行直捐开票数据”接入认账平台银行/到账账号设置、入账结果和流水开票分配，按银行去重补零，独立汇总直捐收入、开票金额、去重票据数和年度未开票差额；部署检查新增认账平台银行账号共享结构前置校验。本版本不新增 SQL 迁移、npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.23-local` 将认账平台独立保存的 `invoice_only_order_details` 接入订单开票查找、候选选择、预占和最终开票。候选、分配、热占用表及全部占用归档表使用 `source_type + bill_detail_id` 联合身份，避免两类事实表自增 ID 相同时冲突；普通认账订单保持到账认账资格校验，不认账订单只豁免认账和分账完成校验。本版本必须先完成认账平台 v10.72 三表迁移，再执行票据侧来源迁移；占用请求索引必须先建立临时替代索引再删除旧索引，迁移执行器只允许自动恢复这一明确的外键索引中断状态，其他混合结构必须停止并核对。不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.24-local` 新增仅管理员可读写的系统设置页和“票据信息”设置，保存票据代码、复核人、收款人及两项自动填写开关。流水和订单申请在提交事务中固化设置快照，确认开票时固化实际审核账号；待审、成功和红冲预览统一读取申请快照，后续修改设置不影响既有申请。部署前必须执行 `db/migrations/migrate-v0.1.24-ticket-information-settings.sql`；不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.25-local` 删除数据面板“业务概览”、提示文案和“票据数量”标题，统一开票记录状态列居中及胶囊不换行；订单开票任一输入未匹配时保留其他输入的成功候选，整条申请显示“匹配失败”并提供详情入口，申请人可勾选成功候选直接提交待审核。本版本不新增数据库迁移、npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.26-local` 将单订单退款统一为单输入的批量退款任务，每次支持1至100个去重订单号、申请人确认、逐票审核和提交/确认/审核轨迹；退款任务、逐票结果、实际退款订单和操作轨迹固定为四张表。整票红冲后，实际退款订单改为 `refunded`，未退款订单删除占用并重新由 24 个月规则判定。部署前必须执行 v0.1.26 替换迁移；不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.27-local` 取消批量退款的待确认业务节点：提交成功后弹窗等待用户确认返回列表，列表立即显示排队任务；查找时忽略未匹配输入，有匹配票据直接生成待审结果，全部未匹配收敛为“无需红冲”。一个订单号可匹配多张票据，每张票据由财务人工审核通过或驳回；驳回只保留快照和审计轨迹，不修改订单占用。全部待审结果处理后任务统一收敛为“已完成”。部署前必须备份四张退款表并执行 v0.1.27 增量迁移；不新增 npm 依赖、环境变量、端口或 PM2 配置。
- `v0.1.28-local` 精简退款审核页页头、结果 ID 和订单区辅助说明，将订单处理结果收敛为“退款 / 正常”及悬停提示，并按全部退款或部分退款动态展示审核后说明。本版本不修改退款匹配、红冲事务、订单占用、数据库结构、依赖、环境变量、端口或 PM2 配置。
- `deploy-update-optimized.sh` 默认部署到 `/home/ubuntu/ticket-platform`，允许通过 `APP_DIR`、`PM2_NAME`、`APP_PORT` 和 `ACCESS_HOST` 覆盖。
- 部署前检查压缩包路径安全、禁止目录、预构建入口、前端资源和锁文件。
- 发布包文件名必须符合 `ticket-platform-vX.Y.Z-local.tar.gz`，其中版本必须与暂存 `package.json`、`package-lock.json` 根版本、切换后的正式目录版本一致。健康检查除 HTML、认证接口和入口资源可访问外，还必须逐字节比较线上入口脚本与本次发布产物，任一不一致都触发自动回滚。
- 部署脚本按 `package-lock.json` 的生产依赖指纹判断是否需要重装依赖；指纹排除项目版本号、根开发依赖和仅开发使用的锁文件条目，因此单纯升级系统版本号不会触发 `npm ci`。生产依赖实际变化、服务器缺少 `node_modules` 或设置 `FORCE_NPM_INSTALL=1` 时，才在暂存目录执行 `npm ci --omit=dev`。
- 真正安装依赖前默认要求至少 512 MB 可用内存、1024 MB 应用盘空间和 10000 个可用 inode；安装使用单任务、低 CPU/磁盘优先级、npm 下载超时与重试以及 900 秒总超时，随后导入全部外置服务端模块验证。阈值和超时可通过 `NPM_INSTALL_MIN_MEMORY_MB`、`NPM_INSTALL_MIN_DISK_MB`、`NPM_INSTALL_MIN_INODES`、`NPM_INSTALL_TIMEOUT_SECONDS`、`NPM_INSTALL_MAX_OLD_SPACE_MB`、`NPM_FETCH_TIMEOUT_MS`、`NPM_FETCH_RETRIES` 临时覆盖；降低默认阈值前必须确认不会影响同机 MySQL、认账平台和 PM2 进程。
- 生产依赖指纹和安装资源保护属于稳定部署边界，后续修改或发版不得恢复为“整个 `package-lock.json` 哈希不同就执行 `npm ci`”，不得因为系统版本号、锁文件格式化或纯开发依赖变化触发服务器重装。`scripts/runtime-lock-fingerprint.mjs`、对应自动测试、发布包必需项校验、安装原因日志、资源预检、低优先级和总超时必须同步保留；确需调整判定规则时先新增回归测试，证明生产依赖变化必定触发、非生产变化不会触发。
- 回退旧应用包时优先继续执行当前已验证的优化版独立部署脚本，并显式传入旧发布包绝对路径，不要改用可能仍按完整锁文件哈希判断的历史部署脚本。旧包没有指纹工具时，优化版脚本只允许回退使用当前应用目录中已经发布的 `scripts/runtime-lock-fingerprint.mjs`；回退日志必须确认生产依赖指纹是否一致，只有一致时才能复用 `node_modules`，真实生产依赖变化仍必须走资源预检和受保护安装。
- 部署时先暂存并校验新产物，再备份旧 `dist/`；需要安装依赖时同时备份旧 `node_modules`，之后切换产物并重启 PM2。
- 页面、入口脚本、发布版本或 `auth.me` 健康检查失败时恢复本轮部署前产物；部署成功后保留最近一份可回滚备份。
- 部署临时目录只由 `EXIT trap` 统一清理，错误处理函数不得重复调用清理；PM2 停止、启动、重启和保存状态保留错误输出但不重复显示正常状态表，脚本结束前统一执行一次 `pm2 status`。
- 两台测试服务器的版本化完整命令只维护在 `docs/DEPLOY_vX-local.md`，README 只保留通用部署入口。
- 测试服务器1的上传和登录固定使用本机私钥 `/Users/zhangbin/Documents/测试服务器1密钥/codex.pem`：上传步骤先检查私钥非空、设置 `600` 权限并使用 `scp -i "$TEST_SERVER1_KEY"`，登录步骤重复检查后使用 `ssh -i "$TEST_SERVER1_KEY" ubuntu@82.156.247.16`。私钥只保留在本机，不得写入仓库、发布包、上传清单或复制到服务器。
- 版本部署文档在“文件、适用范围与迁移状态”之后，必须分别为测试服务器1和测试服务器2提供且只提供四个编号主步骤：`1. 上传`、`2. 登录`、`3. 数据库检查和迁移（仅针对上个版本）`、`4. 部署代码`。数据库步骤只描述从紧邻上一版本升级到当前版本所需的检查和迁移，跨版本升级必须回到对应历史部署文档；没有迁移时明确写明不执行 SQL。环境检查归入“登录”，应用验证与回退归入“部署代码”，两台服务器都必须保留可直接执行的完整命令，不得互相引用。未经用户明确同意，不得增加、删除、重命名、拆分或调整这四个主步骤及其顺序。
- “数据库检查和迁移”必须优先调用当前版本独立部署脚本的 `--check-database` 模式，用一次数据库连接完成当前版本的结构前置检查并在结尾明确输出“可以继续部署”或“禁止继续部署”及具体原因，不得另写 `mysql -p` 命令形成第二套检查逻辑。当前版本确有 SQL 迁移时，仍需在同一步骤中补充使用 `.env` 连接信息的迁移与迁移后回读。连接失败、必需结构或迁移后结构不完整等硬性前置条件必须阻断；开票匹配任务处于 `running` 时必须等待任务结束后重查，`queued` 和 `retry_wait` 只作持久化任务信息提示，`failed` 默认作部署后排查警告，版本另有数据安全约束时从严处理。失败检查应返回非零状态但不得关闭当前 SSH 会话；没有迁移时通过提示必须明确说明“不执行 SQL/无需迁移”。未经用户明确同意，不得把明确结论恢复为只输出原始计数或依赖人工猜测是否可以继续。

## 关键文件

| 文件 | 职责 |
| --- | --- |
| `src/App.tsx` | 路由保护、导航框架和业务页面入口 |
| `src/pages/DashboardPage.tsx` | 数据面板票据数量、公益平台和银行直捐真实年度汇总 |
| `src/pages/InvoiceRecordsPage.tsx` | 真实流水开票记录、状态轮询和后续操作入口 |
| `src/pages/InvoiceRequestConfirmationPage.tsx` | 等待认账请求详情和取消请求 |
| `src/pages/InvoiceFlowConfirmationPage.tsx` | 银行流水候选确认和模糊申请信息补录 |
| `src/pages/InvoiceOrderConfirmationPage.tsx` | 订单待确认及部分匹配失败详情、候选逐项确认与认账字段来源展示 |
| `src/pages/InvoiceReviewPage.tsx` | 流水或订单申请审核和实际开票金额确认 |
| `src/pages/InvoiceSuccessPage.tsx` | 开票成功票据预览和申请人信息 |
| `src/pages/SettingsPage.tsx` | 管理员票据信息设置及生效范围提示 |
| `src/components/InvoiceApplicantInformation.tsx` | 共用申请人信息展示 |
| `src/pages/ManualInvoicePage.tsx` | 人工流水和订单申请提交 |
| `src/pages/RefundRecordsPage.tsx` | 淡红色退款红冲记录、轮询和状态入口 |
| `src/pages/NewRefundRequestPage.tsx` | 按1至100个订单号提交批量退款任务 |
| `src/pages/RefundReviewPage.tsx` | 整票退款审核和已红冲只读详情 |
| `src/components/InvoiceRequestMatchResult.tsx` | 等待认账和待审核共用的申请与流水匹配结果 |
| `src/lib/clientUuid.ts` | 兼容安全上下文和普通 HTTP 环境的前端 UUID v4 生成 |
| `src/lib/invoiceTicketInformation.ts` | 按申请快照生成票据备注和其他信息 |
| `src/Login.tsx` | 账号密码与动态码两阶段登录界面 |
| `src/hooks/useAuth.tsx` | 前端用户状态和认证操作封装 |
| `src/providers/trpc.tsx` | tRPC 与 TanStack Query 客户端配置 |
| `api/authRouter.ts` | 登录、动态码验证、会话创建和退出接口 |
| `api/settingsRouter.ts` | 管理员票据信息设置查询和保存接口 |
| `api/lib/ticketSettings.ts` | 设置持久化、默认值和申请提交事务快照读取 |
| `api/lib/settingsAuthorization.ts` | 系统设置管理员权限断言 |
| `api/dashboardRouter.ts` | 数据面板受保护统计接口 |
| `api/lib/dashboardService.ts` | 统计票据数量及公益平台、银行直捐年度收入、开票金额和未开票差额 |
| `api/lib/dashboardPublicPlatforms.ts` | 公益平台收入、开票分配和未归属收入的年度统计 SQL |
| `api/lib/dashboardBankDonations.ts` | 配置银行、银行直捐收入、流水开票及未归属数据的年度统计 SQL |
| `api/lib/loginSecurity.ts` | 进程内 IP 登录限速和账号锁定阈值 |
| `api/lib/twoFactor.ts` | 双因素密钥解密与动态码验证 |
| `api/lib/twoFactorLoginTickets.ts` | 进程内二次登录票据生命周期 |
| `api/lib/auth.ts` | 密码验证、会话令牌和用户恢复 |
| `api/invoiceRouter.ts` | 流水与订单开票 tRPC 接口分发和权限校验 |
| `api/lib/invoiceFlowService.ts` | 流水查询、候选、金额预占和状态流转 |
| `api/lib/invoiceMatchQueue.ts` | 流水查找持久化队列、单消费者和任务租约 |
| `api/lib/invoiceOrderLookupQueue.ts` | 订单查找专用持久化队列、单消费者和任务租约 |
| `api/lib/invoiceLookupQueuePolicy.ts` | 查找任务加锁方式和消费者锁名称规则 |
| `api/lib/crossAppDbHeavyLock.ts` | 跨票据/认账应用的数据库重任务锁 |
| `api/lib/invoiceOrderLookup.ts` | 开票窄表预查和最近 24 个月订单事实扫描 |
| `api/lib/invoiceOrderClaimArchive.ts` | 已开票或已退款占用超过 24 个月后的月归档维护 |
| `api/lib/invoiceOrderEligibility.ts` | 所有订单明细的统一资格与金额计算 |
| `api/lib/invoiceOrderRetention.ts` | 按上海当前月初减 24 个月计算订单开票边界 |
| `api/lib/invoiceOrderService.ts` | 订单申请、候选、唯一占用和开票状态流转 |
| `api/refundRouter.ts` | 退款红冲 tRPC 接口分发和审核权限校验 |
| `api/lib/refundService.ts` | 批量退款、逐票据结果、订单占用释放和红冲状态流转 |
| `api/lib/refundLookupQueue.ts` | 退款任务表内置查找队列、单消费者和任务租约 |
| `api/lib/refundLookupDecision.ts` | 退款占用表边界和单号候选分类 |
| `api/lib/invoiceNumber.ts` | 上海时间 14 位模拟票据号码生成 |
| `api/paymentVoucherRoutes.ts` | 受会话保护的支付凭证上传与读取接口 |
| `api/lib/invoicePaymentVoucherImage.ts` | 支付凭证真实格式校验、旋转、元数据剔除与 WebP 压缩 |
| `api/lib/invoicePaymentVoucherService.ts` | 支付凭证内容寻址存储、不可变关联与读取权限 |
| `api/lib/invoiceAmounts.ts` | 按分计算待审、已开票和可开票金额 |
| `api/lib/invoicePlatformAllocations.ts` | 解析稳定公益平台、按分校验多平台归属并保存开票分配 |
| `api/context.ts` | 从 Cookie 构造 tRPC 用户上下文 |
| `api/boot.ts` | API、静态资源、SPA 回退和生产服务启动 |
| `db/schema.ts` | 共享认证、银行流水和票据业务表映射 |
| `db/migrations/migrate-v0.1.2-invoice-flow-queue.sql` | 流水开票和任务队列表迁移 |
| `db/migrations/migrate-v0.1.6-order-identifier-index.sql` | 订单单号文件任务与稀疏索引表迁移 |
| `db/migrations/migrate-v0.1.7-order-invoice.sql` | 订单申请、候选、分配和全局唯一占用表迁移 |
| `db/migrations/migrate-v0.1.16-order-fact-lookup.sql` | 开票窄表扩展、订单专用队列和原投影结构清理 |
| `db/migrations/migrate-v0.1.16-drop-recognized-invoice-projection.sql` | 独立旧票据库的原投影表清理 |
| `db/migrations/migrate-v0.1.13-generic-order-no-fields.sql` | 窄表及已存月归档窄表收敛为订单号、其他单号1、其他单号2 |
| `db/migrations/migrate-v0.1.4-invoice-amount-mode.sql` | 流水剩余全额开票金额模式增量迁移 |
| `db/migrations/migrate-v0.1.5-invoice-fuzzy-lookup.sql` | 流水模糊查找和确认页信息补录增量迁移 |
| `db/migrations/migrate-v0.1.18-refund-red-flush.sql` | 模拟票据号码字段及退款请求、任务、事件表迁移 |
| `scripts/migrate-v0.1.18.mjs` | v0.1.18 生产库迁移前检查、SQL 执行和结构回读 |
| `db/migrations/migrate-v0.1.19-payment-voucher.sql` | 支付凭证元数据表、申请唯一索引和外键迁移 |
| `db/migrations/migrate-v0.1.21-public-platform-summary.sql` | 公益平台开票分配表及唯一可归属历史成功开票回填 |
| `scripts/migrate-v0.1.19.mjs` | v0.1.19 生产库迁移前队列检查、SQL 执行和结构回读 |
| `scripts/migrate-v0.1.21.mjs` | v0.1.21 生产库迁移前队列检查、幂等迁移和结构回读 |
| `db/migrations/migrate-v0.1.24-ticket-information-settings.sql` | 票据代码、复核人、收款人、默认开启项及申请/审核快照字段迁移 |
| `scripts/migrate-v0.1.24.mjs` | v0.1.24 生产库迁移前检查、SQL 执行和结构回读 |
| `db/migrations/migrate-v0.1.26-refund-batch-red-flush.sql` | 四张批量退款表、旧退款表替换和占用状态扩展 |
| `scripts/migrate-v0.1.26.mjs` | v0.1.26 旧/新结构、运行任务、旧数据丢弃授权和迁移回读 |
| `db/migrations/migrate-v0.1.27-refund-review-workflow.sql` | 退款任务完成/无需红冲、结果驳回、操作轨迹和历史审计索引增量迁移 |
| `scripts/migrate-v0.1.27.mjs` | 退款活动队列、遗留待确认任务、状态枚举和索引迁移门禁与回读 |
| `deploy-update-optimized.sh` | 发布包校验、依赖切换、健康检查和回滚 |
| `scripts/package-release.sh` | 当前版本检查、构建、打包和独立部署脚本生成入口 |
| `scripts/validate-release-archive.mjs` | 原始 tar 成员、禁止内容、必要文件和版本号校验 |

## 修改与验证要求

- 修改认证链路时，至少覆盖账号不存在、账号停用、账号锁定、密码错误、无需双因素、需要双因素、票据过期、验证码错误、会话恢复和退出场景。
- 修改路由时，同时检查直接访问、刷新、未登录跳转和未知路径回退。
- 修改票据信息设置时，至少覆盖管理员入口与服务端权限、运营和财务拒绝、票据代码和收款人空值/填写值、审核账号与自定义复核人、自定义必填、两项默认开启、四种开关组合、流水和订单提交快照、幂等重试不重新取值、实际审核账号固化、设置修改前后申请隔离、历史申请兼容，以及待审、成功和红冲预览一致。
- 修改共享表映射或认证口径时，对照认账平台当前实现，不要只改票据系统一侧。
- 修改流水查询或重任务执行方式时，对照认账平台的命名锁协议，并验证认账优先锁能让票据匹配任务主动让行。
- 修改模糊查找时，至少覆盖自然月边界、户名关键字特殊字符、单条候选仍进入待确认、未认账候选仍可选择、选择后等待认账及只跟踪所选流水、补录前空值展示、指定金额补录、留空后全额预占和补录事务失败回滚。
- 修改认账来源限制时，至少覆盖到账认账优先、普通明细认账、同日汇总明细认账、多日汇总明细认账、手动认账、来源未确定、候选禁用、等待认账后退回待确认、预占事务拦截和确认开票释放预占。
- 修改开票金额逻辑时，至少覆盖指定金额、留空后按实时剩余余额全额预占、待审预占、同一流水多次开票、余额不足和并发复算。
- 修改公益平台汇总或归属逻辑时，至少覆盖当前设置平台补零、上海年度边界、分账金额防重复、退款负数、平台项目编号映射、未归属收入、单平台自动归属、多平台按分合计、银行直捐无平台分配、历史唯一回填和平台票据数合计去重。
- 修改银行直捐汇总时，至少覆盖配置银行去重补零、入账日期年度边界、捐赠收入与银行直捐双字段筛选、`split_amount` 分账汇总、账号关联优先、历史银行名称回退、未归属收入与开票、流水开票分配防分账重复、申请数去重及整数分差额计算。
- 修改开票驳回逻辑时，至少覆盖预占释放、选中流水清除、退回待确认、非财务角色操作，以及与确认开票并发时只能有一个事务成功。
- 修改等待认账操作时，至少覆盖静止等待、手动启动、重复点击、仍未认账、单条已认账、多条已认账、余额不足、无候选、非申请人操作、升级前 `queued/retry_wait` 任务收敛、任务执行中和取消状态竞争。
- 修改订单开票时，至少覆盖三类单号任意输入、不同支付渠道和规则 ID、`T+1` 与打包明细、不认账明细与普通明细 ID 冲突、尚未确定归属日期的打包明细、同一输入多明细、多号指向同一明细去重、已开票候选置灰、歧义候选逐项确认、部分输入未匹配时保存成功候选并从失败详情提交、全部输入未匹配、升级前失败申请无候选、未认账、退款或负数、拆分子明细未全部认账、24 个月月初边界、查询月表限定、开票窄表月归档、匹配失败后申请人重新入队、失败确认与重试并发、并发唯一占用、驳回释放和最终开票实时复核。
- 修改退款红冲时，至少覆盖订单号只查已开票占用热表和全部月归档表、无匹配无需红冲、一个输入匹配多张票据、多个输入归并同一票据、命中输入数去重、被驳回票据允许之后重新申请、同一票据有效结果并发唯一、订单票据全部分配展示、非财务角色审核/驳回、通过与驳回并发只能一个成功、驳回不改占用、全部结果处理后的任务完成收敛和开票记录同步显示已红冲。
- 修改构建或部署逻辑时，确认 `dist/ticketBoot.js`、`dist/public/index.html` 和 `dist/public/assets/` 非空，并验证部署脚本仍能识别。
- 每轮代码修改后至少运行 `npm run check` 和 `npm run build`；存在相关测试脚本时同步运行。
- `npm test` 当前覆盖金额分位转换、指定/流水剩余全额模式、待审/开票中预占、已开票扣减、可用金额不为负数、流水整任务与订单分段重任务策略、三类消费者锁命名、开票成功页路由与两区块结构、不限支付渠道/规则/明细包类型的订单资格、订单单号字段提取、窄表归档命名、模拟票据号码格式，以及退款只查已开票占用表和唯一票据解析。

### 美团公益商户明细

数据面板的美团公益详情页按所选认账年度（`recognition_year`）只读查询共享表 `meituan_invoice_summaries`，默认按商户 ID 升序。点击收入金额或已开票金额表头可对当前年度及搜索条件下的全部门店排序，首次降序，再次点击切换方向。切换排序时回到第一页，同金额按商户 ID 升序。收入金额取 `income`，已开票金额取 `invoiced_amount`，均保留数据库中的两位小数。

门店列表支持在当前年度按门店 ID 或捐款人/单位名称进行包含搜索。美团公益门店列表按内容自动分配列宽。美团公益、开票记录、退款红冲和美团统计开票列表均由服务端每页返回 20 条，并使用统一的分页栏。

统一分页栏放在列表卡片外，卡片下沿与分页栏之间留出 1rem，与数据面板的美团公益门店列表一致。分页栏隐藏时不额外留白。

点击门店列表整行可查看所选认账年度的收入变动，每页 20 条。银行到账日期和 NC 项目名称通过变动记录的 `match_result_id` 分别读取 `match_results.entry_time` 和 `match_results.income_project`。撤销沿用原认账年度和原认账结果。原结果或字段缺失时保留明细行，对应列显示“—”。金额取 `income_delta`，「订单明细ID」直接取变动记录的 `bill_detail_id`，「NC项目名称」显示在其右侧。

### 公益宝贝店铺列表

数据面板的公益平台统计可点击「公益宝贝」进入店铺列表。每个卖家ID显示一行，店铺名称取核对通过批次手填的名称，按首次上传顺序跨年去重并逐行展示。「开票请求金额」按明细账期年份汇总捐赠金额，无当年请求时显示零。已开票金额暂为空。历史批次缺少卖家ID和账期，不纳入店铺统计。返回数据面板时保留当前统计年度。

### 统计开票上传弹窗样式

以字节统计开票上传弹窗为样式标准。字节和公益宝贝共用 `InvoiceUploadDialog`、`InvoiceUploadResult`、`InvoiceProcessingStatus` 和 `RecognitionRulePicker`。

- 弹窗居中，最大宽度 28rem，窄屏两侧各留 1rem。使用白色圆角容器、浅蓝边框、阴影及半透明深色遮罩。内容超出可用高度时在弹窗内滚动。
- 顶部使用通用区块标题。表单和结果区距标题 1rem，内容区块间距 1.25rem。字段使用小号标签，文件选择使用描边按钮，文件名显示在按钮右侧，长文件名可以换行。
- 底部操作右对齐。填写阶段描边按钮关闭，主题按钮上传。处理中显示居中的转圈图标和文案，结果区显示小号提示，失败文案使用红色，确认按钮获得焦点。金额核对失败可在提示下方显示填写金额、文件合计和差额。

### 公益宝贝统计开票文件

开票任务列表的「订单号」列显示「公益宝贝统计开票文件xx条主订单」，数量取关联上传记录的主订单数量，包含零值。缺少关联上传记录时显示 `-`。

从开票记录点击「公益宝贝统计开票」进入 `/invoices/gongyi-baobei`。表头依次为「上传时间」「申请ID」「发票抬头」「主订单数量」「子订单数量」「申请开票金额」「状态」。申请 ID 读取 CSV 的「发票申请id」列，按文本保留前导零；历史记录或文件含多个 ID 时显示「—」。上传弹窗收集发票抬头、统一社会信用代码、店铺名称和申请开票金额，并复用字节统计开票的明细认账规则来源，至少勾选一项，可全选，含已停用规则。

公益宝贝与字节统计开票共用认账规则下拉组件。点击规则名称或该行的勾选框可切换选中状态，下拉保持展开。再次点击「请选择认账规则」可收起选项。收起后按钮显示已选数量，下方列出已选规则。下拉也支持全选、点击外部收起和按 Esc 收起。

服务端流式核对单个最大 8 MB 的 CSV，识别 UTF-8 和 GB18030。按「主订单编号」「子订单编号」「捐赠金额」「发票申请id」「卖家ID」「账期」读取明细。仅出现一次的主订单编号计入主订单数量。一个主订单编号出现多次时，该组每条明细计入子订单数量。每行捐赠金额按整数分累加，与填写金额精确比较。卖家ID按文本读取，保留前导零。卖家ID、发票申请id 和账期为必填项。核对失败状态依次优先判定卖家ID不一致、存在多个申请id、重复子订单、金额不一致。仅核对通过时将各账期年份的金额与上传记录一并写入，同一请求键重试沿用首次结果。弹窗等待服务端处理并写入完成后显示结果。

公益宝贝按 CSV 的发票申请id 跨上传人查重。仅核对通过的记录占用 ID；核对失败可修正后补传。重复提交已占用的 ID 提示「申请ID已重复，未保存账单」，点击「确定」返回原表单。同一次提交网络重试返回首次结果。启用前在已有公益宝贝迁移之后执行 `db/migrations/migrate-gongyi-baobei-passed-application-id.sql`，先核对脚本开头列出的历史成功记录冲突；若有冲突，暂停升级并确认处理方式。

上传和核对结果在同一弹窗显示。处理中提示「正在处理，请稍候…」，通用上传异常提示「上传失败，请重试」，结果按钮统一显示「确定」。通过时提示「核对通过：已成功上传」。金额不一致时展示填写金额、文件合计和带方向的差额，点击「确定」关闭结果。列表保留核对记录和所选规则 ID，核对通过后，在同一事务内保存逐行订单、开票申请和订单明细查找队列任务。上传弹窗等待事务完成；队列逐项使用上传时选择的认账规则，将 CSV 主订单编号作为分账文件侧，读取当前及保留期内归档父明细原始数据中的「多件拆分匹配字段」作为订单侧。完整匹配比较清理后的全文；差异匹配仅对配置的一侧去除非 ASCII 字母数字字符，再从指定位置（从 1 计）截取。历史空配置默认对订单侧从第 6 位截取。空匹配键跳过，相同父明细去重，不同父明细命中时报「匹配到多条主订单」。主子单号相同时核对普通订单的认账状态和金额；不同时先确认主订单的整组认账状态，再在该父单的拆分明细内按分账文件保存的子订单号核对金额。待确认页按文件顺序显示主订单号、子订单号、请求开票金额、认账订单金额和状态。申请人送审时复查可开明细，按实际开票的普通订单或子明细预占；整单与子单互斥，不同子单可以独立送审。历史上传不补建任务。首次启用依次执行 `db/migrations/migrate-gongyi-baobei-invoice-uploads.sql`、`db/migrations/migrate-gongyi-baobei-invoice-application-id.sql`、`db/migrations/migrate-gongyi-baobei-seller-periods.sql`、`db/migrations/migrate-gongyi-baobei-order-tasks.sql`，已有库仅执行尚未应用的迁移。

### 字节统计开票文件

从开票记录进入 `/invoices/bytedance`，登录后上传一个最大 8 MB 的 ZIP。服务端流式读取其中的 CSV，有效 CSV 解压后累计上限 64 MB。每份 CSV 对应一个账单，账单 ID、商家名称和申请笔数、金额分别取自正文的「#账单ID」「#商家名称」「#捐赠合计」。逐行按「捐赠编号」统计明细笔数，按分累加「捐赠金额(元)」。声明值与明细有差异的账单也会保存。

列表按上传批次、商家名称汇总，每页 20 个商家汇总行，按上传时间及组内最大记录 ID 倒序。同一商家分次上传会分行显示。每个账单按「账单ID（声明条数条/￥声明金额）」单独列出，申请开票明细和金额合计包含本组全部账单的声明值。全部账单核对通过时显示「核对通过」，任一账单笔数或金额不符时显示「账单核对失败」，对应账单 ID 标红。

首次启用依次执行 `db/migrations/migrate-bytedance-invoice-uploads.sql`、`db/migrations/migrate-bytedance-invoice-tasks.sql` 和 `db/migrations/migrate-bytedance-invoice-rule-scope.sql`。已启用字节开票的环境只需补做规则范围迁移。上传按账单 ID 防重。新上传持久化账单的捐赠编号、逐笔金额、商家信用代码及关联申请。历史汇总缺少逐笔数据，保留原记录。

上传 ZIP 时从下拉框至少勾选一条明细认账规则，也可全选。选项取自共享库当前的明细认账规则，包含已启用和已停用的规则。同一 ZIP 拆出的申请在入队事务内保存相同的规则 ID，首次查找、取消后重启和送审复查均使用申请中的选择。历史字节申请的规则字段为空时沿用原查找逻辑。

保存规则的新申请只查热表和近 24 个月的月归档表，继续匹配三个单号字段。先按明细规则查询，再对明细规则为空的订单按文件规则补查。普通订单须有认账结果，拆分父单须有子明细且全部子明细已认账。无认账候选时显示「无匹配认账订单」；命中已认账候选后，按明细身份检查全局占用并执行唯一性、金额和开票资格校验。预占和最终确认开票也会复核实时规则归属。当前文件只读取捐赠编号和金额，月归档查询使用规则缩小范围，仍逐个匹配单号。本次迁移只增加票据申请字段。

同一 ZIP 按商家名称分组。任一 CSV 笔数或金额核对失败，该商家仅保存上传记录；其余全组通过的商家各生成一条独立申请。来源为平台操作、方式为字节统计开票、申请人为上传人。上传、建单和订单查找入队在同一事务内完成。通过人工订单的查找队列核对捐赠编号，已占用、已开票、金额不一致、无法唯一匹配或重复引用同一订单的明细列入「不能开票」。待确认页按订单号字段快照显示实际名称和单号，全部可开订单也需申请人点击「送审可开票」。提交时重新查找并比对可开明细快照，按唯一订单全额预占，财务驳回释放占用，通过后合开一张商家票。待审核、成功及票据预览使用送审金额；已开票订单沿用订单红冲流程。回退前先暂停新任务并核对订单查找、待审预占及已开票记录。

字节待确认页将没有匹配候选的明细标记为「无匹配认账订单」。申请人可取消整批待确认任务，即使本批没有可开明细。取消需要在弹窗内点击红色「取消开票」，送审需要确认弹窗中显示的本批可开票总额。点击弹窗的「取消」或按 Esc 可返回待确认页。确认取消或成功送审后返回开票记录。

字节和公益宝贝的待确认页、待审核页共用自适应明细表。明细区域最小宽度为 970 px，各列按内容和可用空间分配宽度。三个平台的待确认页直接分页展示，右上角胶囊仅显示当前分类的明细总数。切换分类回到第 1 页并保留每页条数，确认操作栏吸附在视口底部。三个平台的待审核页超过两条时默认预览前两条。点击第二行下方居中的三个圆点或右上角胶囊，从第 1 页展开明细。展开后圆点隐藏，点击右上角「收起」恢复预览。

字节统计开票按账单 ID 逐份去重。同一 ZIP 内相同 ID 仅保留首次读到的 CSV，已保存过的 ID（包括核对失败的账单）全部丢弃。仅本次新增的账单按商家汇总、核对和建单。部分重复时提示「已保存 X 个账单（丢弃 Y 个重复账单），点击确定查看核对结果」，Y 按丢弃的 CSV 文件数计算。全部重复时提示「账单ID全部重复，未保存账单」，点击确定返回列表。同一上传人用原提交标识重试同一文件时沿用首次保存数量，避免重复建单。

申请人可在开票记录列表点击本人字节统计开票任务的「已取消」状态胶囊，通过「是否重启开票？」弹窗确认重启。重启沿用原账单与申请单号，保留取消和重启的操作记录，并将原查找任务重新入队。查找完成后返回「待确认」，由申请人手动送审。

字节待审核页的「发票请求明细」只展示实际送审的账单明细，省略状态列，页面外层最大宽度为 1280 px。待审核页在页内显示票据预览与申请人信息。开票成功页复用单票成功详情，票面捐赠日期取本批已开票订单的账单日期。

### 美团统计开票文件

美团发票 ID 按原始字符串全局防重，跨上传批次和认账年度共用 `meituan_issued_invoices`。进入待审核时，实际送审的 ID 登记为 `pending_review`，按认账年度及门店增加 `pending_review_amount`。后台首次计算和申请人送审复核时，其他待审批次占用的 ID 显示「美团ID已占用」，已开票的显示「美团ID已开票」，两者均归为「不能开票」。门店余额为收入减已开票金额再减待审核金额。可开票金额为零或负数的有效明细显示「无可开票额」。驳回时释放本批 ID 和待审核金额，重算待确认快照。财务确认时校验本批占用归属，按送审快照将 ID 转为 `invoiced` 并把本批金额从待审核转入已开票。部分开票同样占用整个 ID。占用、金额更新和请求状态在同一事务内提交。

启用后台查询前执行 db/migrations/migrate-meituan-lookup-queue.sql 建立队列表。已有待确认任务沿用持久化明细，送审时补齐旧快照缺少的部分分摊并提示重新确认。启用前暂停美团上传、审核和认账写入。在共享业务库先执行 `db/migrations/migrate-meituan-issued-invoices.sql` 回填历史成功明细，再执行 `db/migrations/migrate-meituan-review-reservations.sql`，扩展发票登记状态并回填仍在待审核的占用和门店金额。后一迁移遇到重复 ID、异常分摊或余额不足会列出冲突，并在改表前停止。使用默认遇错即退出的 MySQL 客户端执行。回退应用时暂停美团上传、审核，保留登记表和待审核金额，避免旧应用漏记占用。

美团待确认页的三个 Tab 共用发票请求明细表，七列最小宽度依次为 170、100、170、100、160、150、118px。美团待审核页明细表的七列最小宽度依次为 170、100、180、100、170、160、88px，票据预览列表头和预览入口均居中。两种明细表均由各列撑开，列宽合计 968px。待确认、待审核和开票成功页的明细列表采用整页横向滚动。美团发票 ID 和纳税人识别号可在列内换行，状态值和不能开票原因使用小字号。

美团待确认页三个 Tab 的门店 ID 列复用字节统计开票上传列表的折叠交互。同一美团发票关联超过两个门店时默认显示前两个，点击「更多N个门店」查看全部门店，点击「收起」恢复。各发票行独立展开和收起。「可部分金额开票」有门店分摊数据时，在各门店 ID 后显示其可开金额。
待确认页的三个分类列表均允许七列内容在空间不足时换行，门店 ID 保留已有的分行。
美团待确认页点击「取消开票」后弹出对话框，标题为「取消开票无法恢复开票任务，确认取消吗？」。点击红色「取消开票」按钮才取消整批，点击「取消」或按 Esc 可关闭弹窗并返回当前页。
银行流水、订单和美团待审核页的二次确认弹窗由通用审核操作栏提供。操作栏提示为「驳回开票，开票请求退回到待确认状态；确认开票，会向财政系统申请票据并入库。」驳回标题为「确认需要驳回开票请求？」，点击红色「驳回开票」按钮提交驳回。开票标题为「请确认开票」，点击「确认」提交开票。驳回弹窗点击「暂不」、开票弹窗点击「取消」，或在任一弹窗按 Esc，均会关闭弹窗，申请保持待审核。

美团待审核和开票成功后的单张票据共用详情页，正文居中显示，最大宽度为 1280px。票面宽度随预览区变化。两个入口按申请状态显示对应内容，并返回相应的批次页。美团开票成功页主标题下方不显示提示。

美团开票成功页的批次列表与待审核页「发票请求明细」共用表格样式、最小外框宽度和固定表格布局，撑满公共内容区，窄屏下整页横向滚动。美团发票 ID、门店 ID、捐款人/单位、开票金额、纳税人识别号、项目、状态列的最小宽度依次为 170、100、180、100、170、160、88px。点击发票 ID 所在行可查看单票详情，状态列居中显示文字。

上传列表的六列按内容自动分配宽度。上传时间使用小字号，明细数、金额和上传状态居中。表头可随列宽换行，数据行单行显示。视口较窄时，通过浏览器底部横向滚动整页。

开票记录页的“美团统计开票”进入 `/invoices/meituan`。登录后可上传一个最大 8 MB 的 XLSX 工作簿，解压内容上限 64 MB。服务端使用 ExcelJS 4.4.0 解析工作簿，按“申请开票明细”的“合计金额(元)”和“捐赠账单明细”的“金额(元)”分别统计非空数据行和金额，按分累加。缺表、缺列或无效金额会中止整次上传。同一提交标识重试只保存一条记录。列表按上传时间、记录 ID 倒序，数据库保存统计结果和提交标识，文件内容仅用于当次解析。

**统一开票规则**：流水、订单和美团统计开票请求在判定可开票后均进入待审核。上传、匹配或申请人确认均不能直接完成开票；财务人员或管理员在待审核页确认后才记录实际开票结果。

新建人工流水、人工订单和美团统计开票申请共用请求单号格式 `INV-YYYYMMDD-NNN`。日期取服务端本地日期，每日序号从 `001` 开始，达到 `999` 后当天停止创建新申请。序号与申请在同一事务内保存，失败回滚时归还序号，重复提交复用已保存的单号。历史申请保留原单号。启用前执行 `db/migrations/migrate-invoice-request-daily-sequences.sql`。回滚应用时保留计数表和已生成单号，便于再次启用时继续分配。

美团、字节和公益宝贝共用发票请求明细列表。待确认页当前分类或待审核页展开后的明细总数超过 10 条时，在表格下方显示分页栏。切换到每页 20 或 50 条后即使仅有一页也保留分页栏。每页条数选择位于页码按钮左侧，默认为 10 条，可选 20 或 50 条，切换后回到第 1 页。待确认页的确认操作栏吸附在视口底部。待确认页按「可全额开票」「可部分金额开票」「不能开票」分类，切换时返回第 1 页并沿用所选的每页条数，总条数按当前分类统计。部分条目在申请金额列显示原金额，在状态列以「可开票xx.xx」显示可开票金额。送审按整批计算，金额显示在对应操作按钮上。

美团待审核页的「发票请求明细」超过两条时默认显示前两条，隐藏分页。点击右上角「展开共XX条明细」胶囊后，从第 1 页开始展示，胶囊切换为「收起」。整表展开时，关联超过两个门店的发票默认显示前两个门店，点击「更多N个门店」可独立展开该行。发票明细两条及以内直接显示全部。财务审核继续按整批送审明细处理。

美团待确认和待审核页的「发票请求明细」沿用人工开票审核页的表格样式。仅待审核页展示「公益平台归属」，金额为本次送审的可开条目合计。财务确认并通过余额复核后，系统在开票事务内将实际金额写入美团公益的平台归属记录；平台名称无法唯一匹配时整笔回滚。数据面板按实际开票年度累计金额、按请求计数。历史成功批次不回填。

美团待审核页在「公益平台归属」与审核操作栏之间展示「申请人信息」，复用人工开票审核页组件，显示批次上传人及请求中保存的联系信息，并沿用支付凭证查看权限。

美团上传可选择上海当前年度及前两年。上传成功与创建一条美团开票请求在同一事务中完成。新建美团任务的开票来源为「平台操作」（platform），申请人记录实际上传账号。历史任务按已保存的来源展示。明细按发票 ID、门店 ID 汇总到分，以所选年度的收入减已开票金额和待审核金额校验；同一文件先按申请顺序为可全额开票的整张票分配余额，再按申请顺序计算因缺少认账收入或余额不足而不能全额开票的条目的可用金额。多门店发票仍按发票 ID 送审一张票，部分金额按各门店剩余余额和原分摊金额的较小值加总，无认账收入或可用余额的门店按零计算。所有门店均无认账收入记录时显示「门店无收入」。至少一家有记录且整张票可开票金额为零时，显示「无可开票额」。财务确认时只扣减送审分摊中实际开票金额大于零的门店余额。后台生成快照时更新已存在门店的非空捐款人/单位。美团待确认页与人工流水、订单待确认页共用底部确认操作栏。新上传批次与 meituan_lookup_tasks 队列记录在同一事务创建。后台消费者持有 MySQL 命名锁，一次处理一个文件，生成待确认快照后出队。进程中断后未完成任务继续排队；连续查询失败三次后，申请人可从开票记录重试原任务。待确认、待审核页面均读取已保存明细。申请人送审时按实时可用余额和发票占用复核，只有本次实际可开的条目进入待审核。申请人可取消整批、仅送审可全额开票的条目，或将全额条目和部分条目的可用金额一并送审。提交前的确认弹窗展示对应的批次金额，取消或按 Esc 可返回当前页。服务端锁定门店余额并重新计算，发票 ID 占用、可开金额或逐门店分摊发生变化时保存最新快照并留在待确认页，即使合计相同也须重新确认。部分送审的分摊保存在批次明细 JSON 中，原始金额和分摊仍可用于退回后的重新计算。成功送审后返回开票记录列表。人工开票和美团统计开票待审核页共用 InvoiceReviewActions 底部操作栏，统一显示驳回、确认、处理中状态、权限提示和操作错误。各页面负责业务校验和提交。财务确认时按送审快照在事务中将本批预占转为已开票，成功页只显示实际开出的明细。旧成功批次保留，不回填或追扣历史金额。服务商逐票开具接口尚未接入。

美团待审核页驳回成功后返回开票记录列表，申请在列表中显示为「待确认」。

开票记录列表与开票详情页的任务状态胶囊共用 InvoiceStatusBadge，按任务状态统一显示文案、图标和颜色，「待审核」使用主题蓝色。美团发票明细状态保持现有文字样式。美团开票成功页标题为「美团统计开票」，标题旁显示「开票成功」胶囊。

票据预览和申请人信息分别使用 `InvoicePreviewSection` 和 `InvoiceApplicantInformation`。待审、成功、退款审核和美团单票预览统一按人工开票规则组装票面字段，使用申请快照。美团单票的抬头、税号、金额及备注项目取自对应发票明细。 美团待审核明细的「票据预览」列可打开对应单票，顶部展示请求单号和返回批次待审核页的入口。顶部区域下方仅展示票据预览模块，模块标题右侧不显示金额。美团单票的票据号码和校验码均显示「-」。待审核时开票日期显示北京时间当天，开票成功后显示实际开票记录中的日期。美团统计开票票据的其他信息省略捐赠日期。

前端页面样式以数据面板为基准，具体约定见[前端设计规范](./DESIGN_GUIDELINES.md)。
