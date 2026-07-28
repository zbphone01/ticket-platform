# v0.1.0-local 版本快照

## 发布范围

- 发布票据管理系统基础框架，默认使用 `3002` 端口，PM2 应用名为 `ticket-platform`。
- 接入认账平台共享认证，复用同一数据库中的 `users` 和 `sessions` 表，支持账号密码登录、停用与锁定检查、登录失败计数和成功后清零。
- 接入验证器动态码二次登录，包括 5 分钟登录票据、验证码错误次数限制和 AES-256-GCM 密钥解密。
- 接入 7 天服务端会话、浏览器登录态恢复、受保护路由和退出登录。
- 提供数据面板、开票记录、退款红冲三个导航入口；本版本三个业务页面均为占位页，尚未接入票据业务数据。
- 提供 Hono、tRPC、React、Vite 和 Drizzle 基础架构，以及生产静态资源服务和 SPA 路由回退。
- 提供 `deploy-update-optimized.sh`，支持发布包校验、按需安装生产依赖、PM2 启停、健康检查和部署失败自动回滚。
- 整理项目文档分工：`README.md` 作为人员快速入口，`AGENTS.md` 保存协作和发版约束，`docs/ticket-platform-SKILL.md` 保存已实现功能与关键逻辑，`docs/DEPLOY_v0.1.0-local.md` 保存本版完整部署步骤，本文件保存本次发布内容。
- 部署包：`releases/ticket-platform-v0.1.0-local.tar.gz`，包含本地验证通过的预构建 `dist/`。
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.0-local.sh`，与发布包同时上传后直接执行，无需从压缩包提取。

## 数据库、依赖与配置

- 本版本不新增数据库表、字段或索引，没有 SQL 迁移脚本，也不执行 `drizzle schema push`。
- 票据系统只映射认账平台已有的 `users` 和 `sessions` 表；认证表结构变化时必须同步更新 `db/schema.ts`。
- 本版本没有新增 npm 依赖，服务器首次部署时由部署脚本执行 `npm ci --omit=dev` 安装锁文件对应的生产依赖。
- 两台测试服务器必须分别准备票据系统应用目录，并把 `.env` 链接到各自认账平台环境文件。
- `DATABASE_URL` 和 `APP_SECRET` 必须与认账平台一致；发布包不包含 `.env` 或其他本地环境文件。

## 验证结果

- `npm run check` 通过。
- `npm run build` 通过，生成非空的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端 JS、CSS 资源。
- `node --check dist/ticketBoot.js` 通过。
- README、AGENTS、项目 Skill 和版本化部署文档的入口及职责引用检查通过。
- 独立部署脚本非空且可执行，`bash -n` 通过，并与根目录 `deploy-update-optimized.sh` 内容一致。
- 发布包路径安全、必要文件、预构建资源和禁止内容检查通过。
- 从发布包临时解压后执行生产模式冒烟验证：首页、前端入口资源和未登录 `auth.me` 接口均检查通过。
- 当前 `package.json` 没有 `test` 脚本，因此本版本未运行自动化测试。
- 当前目录不是 Git 仓库，无法执行 `git status --short` 和 `git diff --check`。

## 风险与回退

- 数据面板、开票记录和退款红冲仅为占位页面，不能用于真实票据业务处理。
- 登录依赖认账平台数据库及一致的 `APP_SECRET`；环境链接错误会导致认证查询或双因素密钥解密失败。
- IP 登录限速和双因素登录票据保存在单个 Node.js 进程内存中；服务重启会清空状态，当前实现不支持多实例共享。
- 首次部署没有历史票据系统版本可供人工回退；部署失败时脚本会停止本轮新建的 PM2 应用并恢复部署前文件状态。
- 已有历史版本时，部署脚本会备份旧 `dist/`，依赖发生切换时同时备份旧 `node_modules`，健康检查失败后自动恢复。
- 本版本没有数据库结构变化，回退应用代码时无需执行数据库回滚。
