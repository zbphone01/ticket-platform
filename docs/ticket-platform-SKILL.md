---
name: ticket-platform
description: 票据管理系统的项目知识与维护指南，记录当前已实现功能、共享认证、双因素验证、会话管理、前后端路由、数据库边界、构建和部署关键逻辑。处理本项目的功能开发、认证调整、数据库映射、界面修改、构建打包、部署或排错时使用。
---

# 票据管理系统 v0.1.1-local

## 使用原则

- 修改项目前先阅读根目录 `AGENTS.md`，按其中的修改确认、Git、发版和汇报流程执行。
- 项目简介、环境准备、本地启动和部署入口见 `README.md`；本文件不重复人员快速上手步骤。
- 以源码和当前数据库结构为准；本文件只记录已经实现且需要长期保持的功能与关键逻辑。
- 不要把占位页面、产品设想或待开发事项描述为已实现功能。
- 功能、认证策略、数据库边界、构建方式或部署逻辑发生变化时，同步更新本文件。

## 项目状态

- 本地项目：`/Users/zhangbin/Documents/票据系统`
- 当前版本：`v0.1.1-local`，版本号来源于 `package.json` 和 `package-lock.json`。
- Skill 文件：`docs/ticket-platform-SKILL.md`
- 当前版本快照：`docs/VERSION_SNAPSHOT_v0.1.1-local.md`
- 当前部署说明：`docs/DEPLOY_v0.1.1-local.md`
- 默认开发与服务端口：`3002`
- PM2 应用名：`ticket-platform`
- 服务端构建入口：`dist/ticketBoot.js`
- 前端构建目录：`dist/public/`
- 当前发布包：`releases/ticket-platform-v0.1.1-local.tar.gz`
- 当前独立部署脚本：`releases/deploy-update-optimized-v0.1.1-local.sh`
- 推荐部署脚本：`deploy-update-optimized.sh`

## 当前功能范围

### 已实现

- 使用认账平台已有账号登录，复用同一数据库中的 `users` 和 `sessions` 表。
- 支持用户名和密码登录、账号停用检查、账号锁定检查、密码失败次数累计与成功后清零。
- 支持验证器动态码二次登录，以及二次登录票据过期和错误次数限制。
- 支持服务端会话创建、浏览器会话恢复、受保护路由和退出登录。
- 登录后显示票据系统顶部导航、当前用户名称或用户名、角色名称和退出入口。
- 提供数据面板和退款红冲占位页面，以及开票记录静态原型和人工开票表单。
- 开票记录静态原型按数字自增 ID、请求时间、开票来源、开票方式、银行、流水号、订单号、开票金额、开票信息和状态展示测试数据，状态包含排队中、等待认账、匹配中、待审核、开票中、开票成功和匹配失败；点击“开票中”状态可打开票据式开票信息预览浮层，查看表格上方的票据代码、交款人、票据号码、校验码和开票日期，表格中的项目明细、大小写金额合计和其他信息，以及表格下方的收款单位、复核人和收款人。点击“待审核”状态可进入 `/invoices/:invoiceId/review` 静态审核页；审核页上方展示申请提交信息，并按审核记录分别展示流水匹配结果或订单匹配明细，下方复用票据样式预览，底部提供“关闭”和“确认开票”按钮；当前 ID `1` 为流水开票审核示例，ID `8` 为两笔订单合计 `¥300.00` 的订单开票审核示例，未知 ID 返回开票记录，“关闭”返回列表，“确认开票”尚未接入接口、权限检查或状态流转。预览项目明细支持多行展示，每行保持相同的紧凑高度且不增加横向分割线，明细区域的固定总高度和列竖线保持不变。预览中的票据代码、票据号码、校验码和开票日期只在展示层按原位数使用小写 `x` 脱敏，日期分隔符保留，原始数据不变。人工开票表单支持流水开票与订单开票条件字段切换，订单开票可每行输入一个订单号并在提交时忽略空行和重复项；表单不再要求填写申请金额，新增必填邮寄地址，静态提交生成的临时排队记录金额为 `¥0.00`，填写内容可作为带当前请求时间和“人工开票”来源的临时排队记录返回列表预览。当前静态原型使用从 `9` 开始的前端内存计数生成临时记录 ID，刷新页面后重置，接入真实业务表后应改由数据库生成并由匹配结果确定金额。
- 提供 tRPC 健康接口、认证接口以及生产环境静态资源和 SPA 路由回退。
- 提供本地开发、类型检查、生产构建、PM2 运行和带自动回滚的部署脚本。

### 尚未实现

- `/dashboard` 数据面板尚未接入指标、统计或业务数据。
- `/invoices` 和 `/invoices/new` 当前仅为前端静态原型，尚未接入真实申请、查询、队列、状态流转、导入导出或数据库表；页面测试数据和提交后的临时排队记录不得视为真实业务数据。
- `/refunds` 退款红冲尚未接入退款、红字冲销、审核或数据库表。
- 当前没有票据业务 tRPC 路由、业务数据库表、SQL 迁移脚本或自动化测试脚本。

新增业务功能时，先确认数据模型、权限边界、接口输入输出和与认账平台的共享范围，不要基于占位页面猜测业务规则。

## 技术结构

- 前端使用 React、React Router、TanStack Query、tRPC React、Tailwind CSS 和 Radix UI 组件。
- `src/main.tsx` 按 `BrowserRouter -> TRPCProvider -> AuthProvider -> App` 顺序装配应用。
- `src/App.tsx` 负责路由保护、顶部导航、用户信息和业务页面入口。
- `src/pages/InvoiceRecordsPage.tsx` 负责开票记录静态列表、状态样式和人工开票入口。
- `src/components/InvoicePreviewModal.tsx` 负责“开票中”状态的票据式开票信息预览浮层。
- `src/pages/ManualInvoicePage.tsx` 负责人工开票静态表单、开票方式切换和本地演示提交。
- `src/Login.tsx` 负责账号密码与动态验证码两阶段登录界面。
- `src/hooks/useAuth.tsx` 维护前端用户状态，并封装登录、二次验证和退出操作。
- `src/providers/trpc.tsx` 使用 `/api/trpc` 批量请求，固定携带 Cookie，并共享 QueryClient。
- 后端使用 Hono 承载 HTTP 服务，使用 tRPC 定义类型安全接口，使用 Drizzle ORM 访问 MySQL。
- `api/boot.ts` 在开发环境作为 Vite Hono 入口，在生产环境同时提供 API、静态资源和 SPA 回退。
- `api/router.ts` 当前只注册 `ping` 和 `auth` 路由。
- `db/schema.ts` 当前只映射共享认证所需的 `users` 和 `sessions` 表。

## 页面与路由

```text
/login       登录与动态验证码验证
/dashboard   数据面板，占位页
/invoices    开票记录静态原型
/invoices/new 人工开票静态表单
/invoices/:invoiceId/review 静态开票审核页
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
```

- 使用 `publicQuery` 暴露无需登录的接口。
- 使用 `authedQuery` 保护需要登录的接口；未登录时统一返回 `UNAUTHORIZED` 和“请先登录”。
- 新增票据业务接口时，不要因为页面已受路由保护而省略服务端鉴权。
- 当前角色仅作为用户信息返回和页面显示，尚未实现按 `admin`、`operator`、`finance` 的接口权限控制。
- 新增敏感操作前必须先明确角色权限并在服务端执行检查，不能只隐藏前端按钮。

## 数据库边界

- `users` 和 `sessions` 是与认账平台共享的既有表，本项目的 Drizzle 定义必须与真实表结构保持兼容。
- `users.role` 当前映射为 `admin`、`operator`、`finance`；前端分别显示管理员、运营人员、财务人员。
- `sessions` 通过唯一令牌定位会话，并为令牌和用户 ID 建立索引。
- 数据库连接由 `api/queries/connection.ts` 延迟创建，并使用 `mode: "planetscale"`。
- 当前没有票据业务表。新增表、字段或索引时，先设计显式 SQL 迁移、更新 `db/schema.ts`，并在版本快照中记录变更和回滚风险。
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
- 每次发版把根目录 `deploy-update-optimized.sh` 作为源文件，另存为 `releases/deploy-update-optimized-vX-local.sh`；服务器直接执行该独立脚本并显式传入发布包路径。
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
| `src/pages/InvoiceRecordsPage.tsx` | 开票记录静态列表、测试数据和状态展示 |
| `src/components/InvoicePreviewModal.tsx` | “开票中”状态的票据式开票信息预览浮层 |
| `src/pages/InvoiceReviewPage.tsx` | “待审核”状态的静态审核页、票据预览和匹配结果展示 |
| `src/pages/ManualInvoicePage.tsx` | 人工开票静态表单和本地演示提交 |
| `src/Login.tsx` | 账号密码与动态码两阶段登录界面 |
| `src/hooks/useAuth.tsx` | 前端用户状态和认证操作封装 |
| `src/providers/trpc.tsx` | tRPC 与 TanStack Query 客户端配置 |
| `api/authRouter.ts` | 登录、动态码验证、会话创建和退出接口 |
| `api/lib/loginSecurity.ts` | 进程内 IP 登录限速和账号锁定阈值 |
| `api/lib/twoFactor.ts` | 双因素密钥解密与动态码验证 |
| `api/lib/twoFactorLoginTickets.ts` | 进程内二次登录票据生命周期 |
| `api/lib/auth.ts` | 密码验证、会话令牌和用户恢复 |
| `api/context.ts` | 从 Cookie 构造 tRPC 用户上下文 |
| `api/boot.ts` | API、静态资源、SPA 回退和生产服务启动 |
| `db/schema.ts` | 共享 `users`、`sessions` 表映射 |
| `deploy-update-optimized.sh` | 发布包校验、依赖切换、健康检查和回滚 |

## 修改与验证要求

- 修改认证链路时，至少覆盖账号不存在、账号停用、账号锁定、密码错误、无需双因素、需要双因素、票据过期、验证码错误、会话恢复和退出场景。
- 修改路由时，同时检查直接访问、刷新、未登录跳转和未知路径回退。
- 修改共享表映射或认证口径时，对照认账平台当前实现，不要只改票据系统一侧。
- 修改构建或部署逻辑时，确认 `dist/ticketBoot.js`、`dist/public/index.html` 和 `dist/public/assets/` 非空，并验证部署脚本仍能识别。
- 每轮代码修改后至少运行 `npm run check` 和 `npm run build`；存在相关测试脚本时同步运行。
- 当前 `package.json` 没有 `test` 脚本。未补充自动化测试前，完成汇报必须明确说明未运行自动化测试。
