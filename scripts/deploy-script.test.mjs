import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const deployScript = fs.readFileSync("deploy-update-optimized.sh", "utf8");
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const deployDoc = fs.readFileSync(`docs/DEPLOY_v${version}-local.md`, "utf8");
const projectSkill = fs.readFileSync("docs/ticket-platform-SKILL.md", "utf8");

test("部署脚本复用无明文密码的数据库就绪检查", () => {
  assert.match(deployScript, /--check-database/);
  assert.match(deployScript, /function parseDatabaseUrl/);
  assert.match(deployScript, /import \{ parse as parseEnv \} from "dotenv"/);
  assert.match(deployScript, /parseEnv\(readFileSync\("\.env"\)\)/);
  assert.match(deployScript, /import mysql from "mysql2\/promise"/);
  assert.match(deployScript, /check_database_readiness "\$APP_DIR"/);
  assert.match(deployScript, /check_database_readiness "\$STAGE_DIR"/);
  assert.match(deployScript, /TARGET_APP_VERSION/);
  assert.match(deployScript, /recognized_invoice_orders_archive_/);
  assert.match(deployScript, /目标版本 v\$\{targetAppVersion\} 需要先完成 v0\.1\.13/);
  assert.match(deployScript, /目标版本 v\$\{targetAppVersion\} 需要先恢复 v0\.1\.12/);
  assert.match(deployScript, /username !== "finance_user"/);
  assert.match(deployScript, /databaseName !== "finance_recon"/);
  assert.doesNotMatch(deployScript, /mysql\s+--protocol=.*\s-p(?:\s|$)/);
});

test("部署脚本校验发布版本与线上入口资源", () => {
  assert.match(deployScript, /ARCHIVE_BASENAME/);
  assert.match(deployScript, /STAGED_PACKAGE_VERSION/);
  assert.match(deployScript, /STAGED_LOCK_VERSION/);
  assert.match(deployScript, /STAGED_ROOT_LOCK_VERSION/);
  assert.match(deployScript, /DEPLOYED_PACKAGE_VERSION/);
  assert.match(deployScript, /cmp -s "\$LOCAL_ENTRY_ASSET" "\$STAGE_DIR\/\.health-entry\.js"/);
});

test("部署脚本只通过 EXIT trap 清理暂存目录并只输出一次 PM2 状态", () => {
  const failureHandler = deployScript.match(/handle_failure\(\) \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.doesNotMatch(failureHandler, /cleanup_stage/);
  assert.match(deployScript, /trap cleanup_stage EXIT/);
  assert.equal((deployScript.match(/^\s*pm2 status\s*$/gm) ?? []).length, 1);
  assert.match(deployScript, /pm2 stop "\$PM2_NAME" >\/dev\/null/);
  assert.match(deployScript, /pm2 restart "\$PM2_NAME" --update-env >\/dev\/null/);
  assert.match(deployScript, /pm2 start .* >\/dev\/null/);
  assert.match(deployScript, /pm2 save >\/dev\/null/);
});

test("数据库部署步骤统一调用版本化脚本检查入口", () => {
  assert.equal((deployDoc.match(/^### [1-4]\. /gm) ?? []).length, 8);
  assert.equal((deployDoc.match(/--check-database/g) ?? []).length, 2);
  assert.doesNotMatch(deployDoc, /mysql\s+--protocol=.*\s-p(?:\s|$)/);
  assert.match(projectSkill, /不得另写 `mysql -p` 命令形成第二套检查逻辑/);
});

test("生产依赖指纹与安装资源保护保持不变", () => {
  assert.match(deployScript, /runtime-lock-fingerprint\.mjs/);
  assert.match(deployScript, /check_install_resources/);
  assert.match(deployScript, /NPM_INSTALL_TIMEOUT_SECONDS/);
  assert.doesNotMatch(deployScript, /OLD_LOCK_HASH|NEW_LOCK_HASH/);
});
