# 票据管理系统

独立运行的票据平台，默认使用 `3002` 端口。当前版本已经实现与认账平台共享的登录认证、基础导航框架，以及开票记录、人工开票、票据预览和待审核页面的前端静态原型；数据面板和退款红冲仍为占位页面，尚未接入票据业务数据。

## 文档入口

- [AGENTS.md](AGENTS.md)：修改确认、Git、发版、验证和完成汇报规则。
- [项目 Skill](docs/ticket-platform-SKILL.md)：已实现功能、关键逻辑、架构和数据库边界。
- [当前版本快照](docs/VERSION_SNAPSHOT_v0.1.1-local.md)：`v0.1.1-local` 实际发布内容、验证结果和回滚风险。
- [当前部署说明](docs/DEPLOY_v0.1.1-local.md)：`v0.1.1-local` 在两台测试服务器上的完整部署步骤。

## 环境要求

票据系统复用认账平台数据库中的 `users` 和 `sessions` 表，两个项目必须使用相同的 `DATABASE_URL` 和 `APP_SECRET`，Cookie 名称保持为 `session_token`。

同一主机名下的 `3001` 和 `3002` 端口可以共享浏览器登录状态。本地访问请统一使用 `localhost`，不要与 `127.0.0.1` 混用。认证实现细节和兼容性约束见项目 Skill。

## 本地运行

首次使用时，把本项目 `.env` 链接到认账平台的本地环境文件：

```bash
cd /Users/zhangbin/Documents/票据系统
ln -s ../资金池认账/.env .env
npm install
npm run dev
```

访问 `http://localhost:3002/`。

## 检查、构建与启动

```bash
npm run check
npm run build
npm run start
```

构建产物为 `dist/ticketBoot.js` 和 `dist/public/`。完整发版检查及打包规则见 `AGENTS.md`。

## 部署发布包

每个版本在 `releases/` 中提供预构建发布包和独立版本化部署脚本：

```text
releases/ticket-platform-vX-local.tar.gz
releases/deploy-update-optimized-vX-local.sh
```

把两个文件同时上传到目标应用目录，赋予脚本执行权限，并把发布包绝对路径作为脚本参数：

```bash
chmod +x deploy-update-optimized-vX-local.sh
./deploy-update-optimized-vX-local.sh /应用目录/ticket-platform-vX-local.tar.gz
```

测试服务器1和测试服务器2的环境准备、上传、部署、验证及回退命令分别维护在当前版本部署说明中，不在 README 重复。认证表结构发生变化时，必须同步更新本项目的 `db/schema.ts`。
