---
name: ticket-platform
description: 票据管理系统的项目知识与维护指南，记录当前已实现功能、共享认证、双因素验证、会话管理、前后端路由、数据库边界、构建和部署关键逻辑。处理本项目的功能开发、认证调整、数据库映射、界面修改、构建打包、部署或排错时使用。
---

# 票据管理系统 v0.1.5-local

## 使用原则

- 修改项目前先阅读根目录 `AGENTS.md`，按其中的修改确认、Git、发版和汇报流程执行。
- 项目简介、环境准备、本地启动和部署入口见 `README.md`；本文件不重复人员快速上手步骤。
- 以源码和当前数据库结构为准；本文件只记录已经实现且需要长期保持的功能与关键逻辑。
- 不要把占位页面、产品设想或待开发事项描述为已实现功能。
- 功能、认证策略、数据库边界、构建方式或部署逻辑发生变化时，同步更新本文件。

## 项目状态

- 本地项目：`/Users/zhangbin/Documents/票据系统`
- 当前版本：`v0.1.5-local`，版本号来源于 `package.json` 和 `package-lock.json`。
- Skill 文件：`docs/ticket-platform-SKILL.md`
- 当前版本快照：`docs/VERSION_SNAPSHOT_v0.1.5-local.md`
- 当前部署说明：`docs/DEPLOY_v0.1.5-local.md`
- 默认开发与服务端口：`3002`
- PM2 应用名：`ticket-platform`
- 服务端构建入口：`dist/ticketBoot.js`
- 前端构建目录：`dist/public/`
- 当前发布包：`releases/ticket-platform-v0.1.5-local.tar.gz`
- 当前独立部署脚本：`releases/deploy-update-optimized-v0.1.5-local.sh`
- 基础业务表迁移脚本：`migrate-v0.1.2-invoice-flow-queue.sql`
- 全额开票模式增量迁移脚本：`migrate-v0.1.4-invoice-amount-mode.sql`
- 流水模糊查找增量迁移脚本：`migrate-v0.1.5-invoice-fuzzy-lookup.sql`
- 推荐部署脚本：`deploy-update-optimized.sh`

## 当前功能范围

### 已实现

- 使用认账平台已有账号登录，复用同一数据库中的 `users` 和 `sessions` 表。
- 支持用户名和密码登录、账号停用检查、账号锁定检查、密码失败次数累计与成功后清零。
- 支持验证器动态码二次登录，以及二次登录票据过期和错误次数限制。
- 支持服务端会话创建、浏览器会话恢复、受保护路由和退出登录。
- 登录后显示票据系统顶部导航、当前用户名称或用户名、角色名称和退出入口。
- 提供数据面板静态样式原型和退款红冲占位页面。数据面板使用明确标注的演示数据展示本年度已开票数、当前可开票数、待审开票数，以及按公益平台和银行到账户汇总的收入金额、开票金额、已开票数量和可开票金额；年度选择当前只更新前端展示文案。
- 已接入真实的人工流水开票申请、数据库记录、匹配队列、候选确认、待审和确认开票状态流转。精确查找提交接口返回“排队中”后显示“提交成功”，模糊查找显示“流水查找中，请稍后进行确认”；用户关闭弹窗后返回开票记录列表。申请随后由后台任务依次进入“匹配中”“等待认账”“待确认”“待审核”“匹配失败”或后续开票状态，开票记录页在有运行中任务时每 3 秒刷新。
- 开票记录表格的状态列随表格正常滚动，各状态沿用带颜色区分的“图标 + 状态文字”胶囊样式，不额外展示后台状态提示文案；等待认账、待确认和待审核状态可点击胶囊进入对应页面，匹配失败时继续提供申请人的重新匹配入口。
- 流水查找分为精确查找和模糊查找。精确查找保留“到账日期 + 到账户名”和“银行 + 流水号”：前者以自然日为范围并与 `bank_flows.counterparty_name` 精确匹配，后者按银行名称和 `reference_no` 精确匹配。模糊查找只提交到账月份和到账户名关键字，以自然月为时间范围并按户名包含关键字查询；关键字中的 `%`、`_` 和转义字符按原字符匹配。只允许收入金额大于 0 的流水进入候选，候选同时保留未认账、金额不足或已占用原因供状态判断。
- 流水开票禁止使用明细认账的银行到账。服务端以到账认账证据优先：`bank_flows.income_rule_id` 或 `match_results.income_rule_id` 非空时视为到账认账；否则，存在 `match_results.rule_item_id`、多日明细匹配组关系，或流水任务关联的到账配置类型为“明细认账”时视为明细认账。明细认账候选保留展示但不可选择，进入待审核前的预占事务和最终确认开票事务必须再次校验；已选择的未认账流水后来确定为明细认账时，清除选择并返回待确认。`match_results.recognition_type` 表示“银行直捐/渠道捐赠”，不得用它判断到账认账或明细认账。
- 模糊查找创建时不提交票据抬头、税号、金额和联系人等开票资料，以 `amount_mode = unspecified` 和暂存金额 `0.00` 入队。只要查找到至少一条流水，无论候选数量和认账状态都进入“待确认”，不自动选中流水；完全没有匹配流水时进入“匹配失败”。银行流水确认页对缺失申请信息显示“-”，展示全部模糊匹配候选及其认账或不可用原因，并在候选流水下方提供“票据申请信息”补录表单。
- 模糊查找的申请人在确认页选择流水并补录票据抬头、统一社会信用代码、申请金额、手机号、邮箱、邮寄地址和备注。所选流水已认账时，服务端在同一事务内锁定申请、候选、银行流水及金额分配，保存补录内容、复算余额、建立预占并进入“待审核”；补录金额留空时转为 `full_available`，按所选流水事务内实时剩余可开票金额全额预占。所选流水未认账时，同一事务先保存选中流水和补录资料，申请进入“等待认账”并重置约 24 小时的后台重试窗口；后续只跟踪所选流水，认账后再复算余额并进入“待审核”。
- 流水开票允许填写指定申请金额，也允许留空表示按所选流水的当前剩余可开票金额全额开票。留空申请以 `amount_mode = full_available` 和暂存金额 `0.00` 入队；匹配到单条流水自动预占，或申请人从多条候选中确认流水时，服务端在同一事务内锁定流水及全部金额分配、复算实时余额，将最终金额写回 `requested_amount` 后再建立预占。不能把“全额”解释为原始到账金额，也不能使用候选生成时的历史余额。
- 精确查找只匹配到一条原始流水且该流水可用、已认账时，自动预占申请金额并进入“待审核”；匹配到两条及以上原始流水时，无论各候选当前是否认账或可用，都进入“待确认”。确认页展示全部候选，只有可用候选可以选择，未认账、明细认账、金额不足或已占用候选禁用并显示原因。模糊查找命中任意流水时均先进入“待确认”，只有模糊申请可以选择未认账流水并进入“等待认账”。完全没有符合查询条件的流水时立即进入“匹配失败”，由申请人按需重新匹配。等待认账任务每 5 分钟重试，最长约 24 小时。
- “等待认账”状态可进入开票请求确认页，查看匹配问题和原始开票内容，并由申请人经二次确认弹窗取消请求。页面不提供手动认账复查，后台任务继续每 5 分钟自动重试；流水已认账时仍会在事务内复算实时可开票余额，再进入待确认、待审核或匹配失败状态。
- “待确认”页面的申请人可在二次确认后取消本次开票申请；服务端只允许取消本人仍处于待确认状态的申请，并在同一事务中释放可能存在的金额预占、停止匹配任务、取消候选流水选中状态，将申请标记为“已取消”并保留在开票记录中。
- 管理员或财务人员可在开票审核页驳回开票；系统在同一事务内释放当前流水金额预占、清除已选流水并将申请退回“待确认”，随后由申请人重新选择流水。
- 等待认账、待确认和待审核页面的操作成功并进入后续状态后，前端统一返回开票记录列表，由用户从最新状态入口继续处理。
- 人工开票的提交幂等标识通过浏览器兼容的 UUID v4 生成器创建：优先使用 `crypto.randomUUID()`，普通 HTTP 环境回退到 `crypto.getRandomValues()`，旧环境再使用非安全随机数兜底，避免因浏览器 API 缺失导致整页空白。该标识仅用于重复提交去重，不作为认证或授权凭据。
- 待审和开票中的申请金额通过 `invoice_flow_allocations` 预占；审核页只读展示本次实际开票金额，不再额外展示“流水剩余全额”标签。票据预览的备注从所选流水认账结果的 `match_results.income_project` 读取 NC 项目名称，多个名称去重后按认账结果顺序显示第一个并追加“ 等”，单个名称不追加，缺失时显示“-”；备注列保留足够最小宽度并允许连续编码强制换行，不得被票据容器裁切。金额合计大写字段按实际开票金额转为人民币大写，其他信息使用所选流水交易日期显示“捐赠日期：YYYY-MM-DD”。确认开票时由服务端固定使用事务内已确定的申请开票金额，不接受客户端修改，并将该金额记录到申请和分配记录。单笔流水允许对应多条开票分配，可用金额统一按“流水收入 - 待审/开票中预占 - 已开票实际金额”计算。
- 流水匹配使用票据系统自己的数据库持久化队列，不直接复用认账平台的进程内队列；执行查找前使用与认账平台一致的 MySQL 命名锁协议。认账任务占用优先级锁时，票据匹配释放共享锁并等待，避免两个系统的数据库重任务并发挤占认账平台。
- 本地 Vite 开发环境的匹配 Worker 状态保存在 `globalThis`，模块热更新时必须刷新全局状态中的任务处理函数引用，使既有定时器调用最新代码；生产环境仍通过进程重启加载新版本。
- 人工开票表单仍保留订单开票的前端预览流程；订单匹配、订单队列和订单开票持久化尚未接入。
- 提供 tRPC 健康接口、认证接口以及生产环境静态资源和 SPA 路由回退。
- 提供本地开发、类型检查、生产构建、PM2 运行和带自动回滚的部署脚本。

### 尚未实现

- `/dashboard` 数据面板当前仅为静态样式原型，尚未接入真实指标、统计接口或业务数据。
- 订单开票当前仍为前端临时预览，尚未接入订单明细匹配、数据库队列或状态持久化。
- 流水待审页的“确认开票”用于记录本系统中的实际开票金额和成功状态；尚未对接外部电子票据服务、票据号码回写或票据文件。
- `/refunds` 退款红冲尚未接入退款、红字冲销、审核或数据库表。
- 当前未实现开票记录导入导出和退款红冲。

新增业务功能时，先确认数据模型、权限边界、接口输入输出和与认账平台的共享范围，不要基于占位页面猜测业务规则。

## 技术结构

- 前端使用 React、React Router、TanStack Query、tRPC React、Tailwind CSS 和 Radix UI 组件。
- `src/main.tsx` 按 `BrowserRouter -> TRPCProvider -> AuthProvider -> App` 顺序装配应用。
- `src/App.tsx` 负责路由保护、顶部导航、用户信息和业务页面入口。
- `src/pages/InvoiceRecordsPage.tsx` 查询真实流水开票记录、轮询运行中状态，并提供请求确认、候选确认、审核和失败后重新匹配入口。
- `src/pages/ManualInvoicePage.tsx` 负责人工开票表单；流水开票提交真实申请，订单开票暂保留本地预览。
- `src/pages/InvoiceRequestConfirmationPage.tsx` 展示等待认账问题、开票申请摘要和申请人联系信息，并提供申请人取消请求。
- `src/pages/InvoiceFlowConfirmationPage.tsx` 查询并确认全部银行流水候选，按精确或模糊模式控制未认账候选是否可选；模糊查找同时补录票据申请信息。
- `src/pages/InvoiceReviewPage.tsx` 展示申请和已选流水，并由管理员或财务人员记录实际开票金额。
- `src/components/InvoiceRequestMatchResult.tsx` 复用等待认账和待审核状态的“申请与流水匹配结果”模块。
- `src/Login.tsx` 负责账号密码与动态验证码两阶段登录界面。
- `src/hooks/useAuth.tsx` 维护前端用户状态，并封装登录、二次验证和退出操作。
- `src/providers/trpc.tsx` 使用 `/api/trpc` 批量请求，固定携带 Cookie，并共享 QueryClient。
- 后端使用 Hono 承载 HTTP 服务，使用 tRPC 定义类型安全接口，使用 Drizzle ORM 访问 MySQL。
- `api/boot.ts` 在开发环境作为 Vite Hono 入口，在生产环境同时提供 API、静态资源和 SPA 回退，并在配置数据库后启动流水匹配队列工作器。
- `api/router.ts` 注册 `ping`、`auth` 和 `invoice` 路由。
- `api/lib/invoiceFlowService.ts` 负责申请、候选、金额预占、状态流转和实际开票金额记录。
- `api/lib/invoiceMatchQueue.ts` 负责数据库任务领取、租约恢复、等待认账和系统异常重试。
- `api/lib/crossAppDbHeavyLock.ts` 实现与认账平台一致的数据库重任务命名锁和认账优先策略。
- `db/schema.ts` 映射共享认证表、只读银行流水字段和票据业务表。

## 页面与路由

```text
/login       登录与动态验证码验证
/dashboard   数据面板静态样式原型
/invoices    真实流水开票记录与状态入口
/invoices/new 人工开票表单
/invoices/:invoiceId/request-confirmation 等待认账开票请求确认页
/invoices/:invoiceId/confirm 多候选银行流水确认页
/invoices/:invoiceId/review 流水开票审核与实际金额确认页
/refunds     退款红冲，占位页
```

- 未登录访问受保护路由时跳转到 `/login`。
- 已登录访问 `/login` 时跳转到 `/dashboard`。
- `/` 和未知前端路径最终跳转到 `/dashboard`，再由登录保护决定是否进入登录页。
- 业务导航可以横向滚动并隐藏滚动条，最小页面宽度为 `320px`。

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
invoice.create             登录后变更，创建流水开票申请和匹配任务
invoice.list               登录后查询，读取开票记录
invoice.detail             登录后查询，读取申请、选中流水和候选
invoice.confirmFlow        登录后变更，申请人确认候选流水；模糊查找同时提交补录信息
invoice.retryMatch         登录后变更，申请人重新提交匹配任务
invoice.cancelRequest      登录后变更，申请人取消等待认账或待确认请求并保留记录
invoice.rejectReview       管理员或财务变更，驳回开票并退回待确认
invoice.markIssued         管理员或财务变更，记录实际开票金额
```

- 使用 `publicQuery` 暴露无需登录的接口。
- 使用 `authedQuery` 保护需要登录的接口；未登录时统一返回 `UNAUTHORIZED` 和“请先登录”。
- 新增票据业务接口时，不要因为页面已受路由保护而省略服务端鉴权。
- 候选确认、人工重试以及等待认账或待确认申请的取消均在服务端校验申请人本人；开票驳回和实际开票确认在服务端限制为 `admin` 或 `finance`。
- 开票记录和申请详情当前对所有已登录角色可见；如需按部门或申请人隔离，必须同时调整查询接口，不能只改前端。
- 新增敏感操作前必须明确角色权限并在服务端执行检查，不能只隐藏前端按钮。

## 数据库边界

- `users` 和 `sessions` 是与认账平台共享的既有表，本项目的 Drizzle 定义必须与真实表结构保持兼容。
- `users.role` 当前映射为 `admin`、`operator`、`finance`；前端分别显示管理员、运营人员、财务人员。
- `sessions` 通过唯一令牌定位会话，并为令牌和用户 ID 建立索引。
- `bank_flows`、`match_results`、`recognition_tasks`、`recognition_rules`、`counterparty_records` 和 `multi_day_match_group_flows` 是认账平台共享表。票据系统读取银行流水匹配字段、认账状态、认账来源证据和审核页票据预览所需的 NC 项目名称，用于排除明细认账银行到账；不修改认账结果及认账平台配置。
- 票据业务表包括 `invoice_requests`、`invoice_match_tasks`、`invoice_flow_candidates`、`invoice_flow_allocations` 和 `invoice_status_events`；建表脚本为 `migrate-v0.1.2-invoice-flow-queue.sql`。
- `invoice_requests.lookup_mode` 使用 `exact` 或 `fuzzy` 区分查找模式；模糊查找使用 `account_name_month_keyword` 查找方式和 `arrival_month` 保存自然月。`amount_mode` 使用 `specified`、`full_available` 或 `unspecified`，其中 `unspecified` 只允许用于模糊申请完成信息补录前。票据抬头、税号和手机号在数据库中允许暂时为空，但进入待审核前必须在确认事务中补齐。
- `invoice_match_tasks` 是数据库持久化队列，使用状态、可执行时间和租约字段支持进程重启恢复；认账等待次数和连续系统异常次数分别记录，不能共用重试计数。
- `invoice_flow_allocations.request_id` 唯一、`bank_flow_id` 非唯一；这一约束允许一个申请只占用一条流水，同时允许同一流水分多次开票。
- 金额计算统一先转换为整数分，数据库以 `decimal(18,2)` 保存；预占和确认开票必须在事务内锁定申请、银行流水和该流水的全部分配记录后复算余额。
- 数据库连接由 `api/queries/connection.ts` 延迟创建；认证查询使用 Drizzle，流水业务和命名锁使用 `mysql2/promise` 独立连接。
- 首次启用流水开票时，必须在同一共享数据库依次执行 `migrate-v0.1.2-invoice-flow-queue.sql`、`migrate-v0.1.4-invoice-amount-mode.sql` 和 `migrate-v0.1.5-invoice-fuzzy-lookup.sql`。已有基础业务表的环境升级时按缺失情况补执行增量迁移；三个脚本都不修改 `bank_flows`、`users` 或 `sessions`。
- 不要直接使用 `drizzle schema push` 代替可审查、可回滚的迁移脚本。

## 环境约束

生产环境必须提供：

```text
DATABASE_URL  共享认证数据库连接
APP_SECRET    与认账平台一致的应用密钥
```

- `api/lib/env.ts` 只在生产环境启动时主动拒绝缺失变量；开发环境变量为空仍可能在数据库访问或双因素解密时失败。
- 本地推荐把 `.env` 链接到 `../资金池认账/.env`，不要复制或提交真实密钥。
- `.env`、`.env.*`、日志、备份、缓存、`node_modules` 和发布包目录不得提交或打入发布包。
- 本地运行、构建和两台测试服务器的部署入口统一维护在 `README.md`。

## 构建与部署关键逻辑

- `npm run build` 先用 Vite 构建前端到 `dist/public/`，再用 esbuild 把 `api/boot.ts` 打包为 `dist/ticketBoot.js`。
- 服务端构建会外置 Hono、tRPC、MySQL、Drizzle、bcrypt、dotenv、superjson、zod 等运行依赖，因此服务器不能只保留 `dist/`，还必须有与锁文件匹配的生产依赖。
- 生产启动命令为 `NODE_ENV=production PORT=3002 node dist/ticketBoot.js`。
- 发布包必须包含预构建 `dist/`、`package.json`、`package-lock.json` 和当前版本快照；排除项和完整发版步骤以 `AGENTS.md` 为准。
- 发布包统一通过 `npm run release:package` 生成，不再手工调用 `tar`。`scripts/package-release.sh` 会重新执行类型检查、测试和生产构建，设置 `COPYFILE_DISABLE=1` 禁止 macOS BSD tar 写入 AppleDouble 元数据，再调用 `scripts/validate-release-archive.mjs` 直接解析 gzip/tar 原始成员；发现 `._*`、敏感文件、不安全路径、缺失或空的必要文件时立即失败。
- 每次发版把根目录 `deploy-update-optimized.sh` 作为源文件，另存为 `releases/deploy-update-optimized-vX-local.sh`；服务器直接执行该独立脚本并显式传入发布包路径。
- `v0.1.4-local` 新增 `invoice_requests.amount_mode` 增量迁移。部署时先单独上传并执行 `migrate-v0.1.4-invoice-amount-mode.sql`，验证字段类型、非空约束和默认值后再切换应用代码；发布包内同时保留该 SQL 供审计和回溯。
- `v0.1.5-local` 新增 `lookup_mode`、`arrival_month`，扩展流水查找和金额模式枚举，并放宽模糊申请需要延后补录的字段。部署时先单独执行并回读验证 `migrate-v0.1.5-invoice-fuzzy-lookup.sql`，再切换应用代码。
- `deploy-update-optimized.sh` 默认部署到 `/home/ubuntu/ticket-platform`，允许通过 `APP_DIR`、`PM2_NAME`、`APP_PORT` 和 `ACCESS_HOST` 覆盖。
- 部署前检查压缩包路径安全、禁止目录、预构建入口、前端资源和锁文件。
- 锁文件变化、服务器缺少 `node_modules` 或设置 `FORCE_NPM_INSTALL=1` 时，在暂存目录执行 `npm ci --omit=dev` 并验证运行依赖。
- 部署时先暂存并校验新产物，再备份旧 `dist/`；需要安装依赖时同时备份旧 `node_modules`，之后切换产物并重启 PM2。
- 页面、入口脚本或 `auth.me` 健康检查失败时恢复本轮部署前产物；部署成功后保留最近一份可回滚备份。
- 两台测试服务器的版本化完整命令只维护在 `docs/DEPLOY_vX-local.md`，README 只保留通用部署入口。

## 关键文件

| 文件 | 职责 |
| --- | --- |
| `src/App.tsx` | 路由保护、导航框架和业务页面入口 |
| `src/pages/DashboardPage.tsx` | 数据面板静态指标卡和渠道汇总表示例 |
| `src/pages/InvoiceRecordsPage.tsx` | 真实流水开票记录、状态轮询和后续操作入口 |
| `src/pages/InvoiceRequestConfirmationPage.tsx` | 等待认账请求详情和取消请求 |
| `src/pages/InvoiceFlowConfirmationPage.tsx` | 银行流水候选确认和模糊申请信息补录 |
| `src/pages/InvoiceReviewPage.tsx` | 申请审核、流水余额展示和实际开票金额确认 |
| `src/pages/ManualInvoicePage.tsx` | 人工开票表单和流水申请提交 |
| `src/components/InvoiceRequestMatchResult.tsx` | 等待认账和待审核共用的申请与流水匹配结果 |
| `src/lib/clientUuid.ts` | 兼容安全上下文和普通 HTTP 环境的前端 UUID v4 生成 |
| `src/Login.tsx` | 账号密码与动态码两阶段登录界面 |
| `src/hooks/useAuth.tsx` | 前端用户状态和认证操作封装 |
| `src/providers/trpc.tsx` | tRPC 与 TanStack Query 客户端配置 |
| `api/authRouter.ts` | 登录、动态码验证、会话创建和退出接口 |
| `api/lib/loginSecurity.ts` | 进程内 IP 登录限速和账号锁定阈值 |
| `api/lib/twoFactor.ts` | 双因素密钥解密与动态码验证 |
| `api/lib/twoFactorLoginTickets.ts` | 进程内二次登录票据生命周期 |
| `api/lib/auth.ts` | 密码验证、会话令牌和用户恢复 |
| `api/invoiceRouter.ts` | 流水开票 tRPC 接口和权限校验 |
| `api/lib/invoiceFlowService.ts` | 流水查询、候选、金额预占和状态流转 |
| `api/lib/invoiceMatchQueue.ts` | 持久化匹配队列和任务租约 |
| `api/lib/crossAppDbHeavyLock.ts` | 跨票据/认账应用的数据库重任务锁 |
| `api/lib/invoiceAmounts.ts` | 按分计算待审、已开票和可开票金额 |
| `api/context.ts` | 从 Cookie 构造 tRPC 用户上下文 |
| `api/boot.ts` | API、静态资源、SPA 回退和生产服务启动 |
| `db/schema.ts` | 共享认证、银行流水和票据业务表映射 |
| `migrate-v0.1.2-invoice-flow-queue.sql` | 流水开票和任务队列表迁移 |
| `migrate-v0.1.4-invoice-amount-mode.sql` | 流水剩余全额开票金额模式增量迁移 |
| `migrate-v0.1.5-invoice-fuzzy-lookup.sql` | 流水模糊查找和确认页信息补录增量迁移 |
| `deploy-update-optimized.sh` | 发布包校验、依赖切换、健康检查和回滚 |
| `scripts/package-release.sh` | 当前版本检查、构建、打包和独立部署脚本生成入口 |
| `scripts/validate-release-archive.mjs` | 原始 tar 成员、禁止内容、必要文件和版本号校验 |

## 修改与验证要求

- 修改认证链路时，至少覆盖账号不存在、账号停用、账号锁定、密码错误、无需双因素、需要双因素、票据过期、验证码错误、会话恢复和退出场景。
- 修改路由时，同时检查直接访问、刷新、未登录跳转和未知路径回退。
- 修改共享表映射或认证口径时，对照认账平台当前实现，不要只改票据系统一侧。
- 修改流水查询或重任务执行方式时，对照认账平台的命名锁协议，并验证认账优先锁能让票据匹配任务主动让行。
- 修改模糊查找时，至少覆盖自然月边界、户名关键字特殊字符、单条候选仍进入待确认、未认账候选仍可选择、选择后等待认账及只跟踪所选流水、补录前空值展示、指定金额补录、留空后全额预占和补录事务失败回滚。
- 修改认账来源限制时，至少覆盖到账认账优先、普通明细认账、同日汇总明细认账、多日汇总明细认账、手动认账、来源未确定、候选禁用、等待认账后退回待确认、预占事务拦截和确认开票释放预占。
- 修改开票金额逻辑时，至少覆盖指定金额、留空后按实时剩余余额全额预占、待审预占、同一流水多次开票、余额不足和并发复算。
- 修改开票驳回逻辑时，至少覆盖预占释放、选中流水清除、退回待确认、非财务角色操作，以及与确认开票并发时只能有一个事务成功。
- 修改等待认账操作时，至少覆盖仍未认账、单条已认账、多条已认账、余额不足、无候选、非申请人操作、任务执行中和取消状态竞争。
- 修改构建或部署逻辑时，确认 `dist/ticketBoot.js`、`dist/public/index.html` 和 `dist/public/assets/` 非空，并验证部署脚本仍能识别。
- 每轮代码修改后至少运行 `npm run check` 和 `npm run build`；存在相关测试脚本时同步运行。
- `npm test` 当前覆盖金额分位转换、指定/流水剩余全额模式、待审/开票中预占、已开票扣减和可用金额不为负数。
