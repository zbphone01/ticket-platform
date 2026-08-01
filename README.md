# 票据管理系统

独立运行的票据平台，默认使用 `3002` 端口。当前代码已经实现与认账平台共享的登录认证，以及人工流水精确/模糊查找、持久化匹配队列、候选确认、申请信息补录、待审和实际开票金额记录；数据面板仍使用演示数据，订单开票和退款红冲尚未接入真实业务。

## 文档入口

- [AGENTS.md](AGENTS.md)：修改确认、Git、发版、验证和完成汇报规则。
- [项目 Skill](docs/ticket-platform-SKILL.md)：已实现功能、关键逻辑、架构和数据库边界。
- [当前版本快照](docs/VERSION_SNAPSHOT_v0.1.5-local.md)：`v0.1.5-local` 实际发布内容、验证结果和回滚风险。
- [当前部署说明](docs/DEPLOY_v0.1.5-local.md)：`v0.1.5-local` 在两台测试服务器上的完整部署步骤。

## 环境要求

票据系统复用认账平台数据库中的 `users`、`sessions` 和只读 `bank_flows` 数据，两个项目必须使用相同的 `DATABASE_URL` 和 `APP_SECRET`，Cookie 名称保持为 `session_token`。首次启用流水开票前，必须在该数据库依次执行 `migrate-v0.1.2-invoice-flow-queue.sql`、`migrate-v0.1.4-invoice-amount-mode.sql` 和 `migrate-v0.1.5-invoice-fuzzy-lookup.sql`；已有基础业务表的环境升级到包含模糊查找的代码前，仍需先确认前两个迁移已执行，再执行第三个增量迁移。

同一主机名下的 `3001` 和 `3002` 端口可以共享浏览器登录状态。本地访问请统一使用 `localhost`，不要与 `127.0.0.1` 混用。认证实现细节和兼容性约束见项目 Skill。

## 本地运行

首次使用时，把本项目 `.env` 链接到认账平台的本地环境文件：

```bash
cd /Users/zhangbin/Documents/票据系统
ln -s ../资金池认账/.env .env
npm install
# 首次启用时，先在 DATABASE_URL 指向的 MySQL 数据库执行：
# migrate-v0.1.2-invoice-flow-queue.sql
# migrate-v0.1.4-invoice-amount-mode.sql
# migrate-v0.1.5-invoice-fuzzy-lookup.sql
npm run dev
```

访问 `http://localhost:3002/`。

## 检查、构建与启动

```bash
npm run check
npm test
npm run build
npm run start
```

构建产物为 `dist/ticketBoot.js` 和 `dist/public/`。完整发版检查及打包规则见 `AGENTS.md`。

需要生成当前版本发布包时，统一执行：

```bash
npm run release:package
```

该命令会重新执行检查、测试和生产构建，自动按 `package.json` 版本号生成发布包及独立部署脚本，并从原始 tar 成员中拦截 macOS `._*` AppleDouble 元数据、敏感文件和不安全路径。不要手工直接调用 `tar` 代替该入口。

## 部署发布包

每个版本提供预构建发布包和独立版本化部署脚本；存在数据库迁移时，SQL 保留在发布包中，同时作为第三个独立文件上传，以便在切换应用代码前执行：

```text
releases/ticket-platform-vX-local.tar.gz
releases/deploy-update-optimized-vX-local.sh
migrate-vX-说明.sql
```

把当前版本所需文件同时上传到目标应用目录。若存在 SQL，先按版本部署文档检查并直接执行，再赋予更新脚本执行权限，并把发布包绝对路径作为脚本参数：

```bash
chmod +x deploy-update-optimized-vX-local.sh
./deploy-update-optimized-vX-local.sh /应用目录/ticket-platform-vX-local.tar.gz
```

测试服务器1和测试服务器2的环境准备、上传、部署、验证及回退命令分别维护在当前版本部署说明中，不在 README 重复。共享表或票据业务表结构发生变化时，必须同步更新显式 SQL 迁移、`db/schema.ts` 和项目 Skill。
