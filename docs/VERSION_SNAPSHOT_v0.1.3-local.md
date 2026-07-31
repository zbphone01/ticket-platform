# v0.1.3-local 版本快照

## 发布范围

- 修复通过普通 HTTP IP 地址访问测试服务器时，点击“人工开票”后 React 渲染异常并导致所有页面空白的问题。
- 人工开票页不再直接依赖只在安全上下文可用的 `crypto.randomUUID()`；新增浏览器兼容 UUID v4 生成器，优先使用原生 `randomUUID()`，普通 HTTP 环境回退到 `getRandomValues()`，Web Crypto 完全不可用时使用非安全随机数兜底。
- UUID 仅作为人工开票提交的幂等标识，不作为认证、授权或其他安全凭据。
- 新增原生 UUID、普通 HTTP 回退和无 Web Crypto 回退三类自动化测试。
- 发布包：`releases/ticket-platform-v0.1.3-local.tar.gz`，包含本地验证通过的预构建 `dist/`。
- 独立部署脚本：`releases/deploy-update-optimized-v0.1.3-local.sh`，与发布包同时上传并直接执行，无需从压缩包提取。

## 数据库、依赖与配置

- 本版本不新增或修改数据库结构，不提供 `v0.1.3` 迁移脚本。
- 从 `v0.1.2-local` 升级前只校验 `invoice_requests`、`invoice_match_tasks`、`invoice_flow_candidates`、`invoice_flow_allocations` 和 `invoice_status_events` 五张业务表已经存在，不重复执行 `migrate-v0.1.2-invoice-flow-queue.sql`。
- 如果五张业务表不存在或不完整，停止本版部署，先按 `docs/DEPLOY_v0.1.2-local.md` 完成基础迁移并校验。
- 本版本没有新增、删除或升级 npm 依赖；`package-lock.json` 只同步系统版本号。
- 本版本不新增环境变量，继续复用认账平台的 `DATABASE_URL` 和 `APP_SECRET`。
- 发布包不包含 `.env`、`.env.*`、`.git/`、`node_modules/`、`releases/`、`backups/`、`logs/`、部署暂存目录、`AGENTS.md`、本地缓存、本地备份或数据库迁移脚本。

## 验证结果

- `npm run check` 通过。
- `npm test` 通过，共 6 项测试，其中 3 项覆盖客户端 UUID 兼容逻辑，3 项覆盖金额计算。
- `npm run build` 通过，生成非空的 `dist/ticketBoot.js`、`dist/public/index.html` 和前端 JS、CSS 资源。
- `node --check dist/ticketBoot.js` 通过。
- 普通 HTTP 环境的 `getRandomValues()` 回退和 Web Crypto 不可用时的最终回退均通过自动化测试，生成值符合 UUID v4 格式。
- `git diff --check` 通过；`git status --short` 已检查，当前工作区仍包含未提交改动。
- 独立部署脚本非空、可执行，`bash -n` 通过，并与根目录 `deploy-update-optimized.sh` 内容一致。
- 发布包路径安全、必要文件、预构建资源和禁止内容检查通过。
- 从发布包临时解压后执行生产模式冒烟验证：首页、人工开票 SPA 路由、前端入口资源和未登录 `auth.me` 接口均检查通过。

## 风险与回退

- 本修复主要针对普通 HTTP IP 地址环境；HTTPS 和 `localhost` 环境仍优先使用浏览器原生 `crypto.randomUUID()`。
- 最终随机数兜底只用于提交去重。极旧浏览器在 Web Crypto 完全不可用时，随机质量低于原生 Web Crypto，但不会扩大认证或授权权限。
- 部署脚本可以自动回退应用文件、依赖和 PM2 状态；本版没有数据库变更，因此无需数据库回退。
- 人工验证失败时可回退到 `v0.1.2-local`，但该版本在普通 HTTP IP 地址环境中仍可能复现人工开票空白页问题。
- 数据面板仍为演示数据，订单开票和退款红冲仍未接入真实业务。
