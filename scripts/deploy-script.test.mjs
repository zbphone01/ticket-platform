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
  assert.match(deployScript, /invoice_order_lookup_tasks/);
  assert.match(deployScript, /invoice_order_claims/);
  assert.match(deployScript, /invoice_refund_requests/);
  assert.match(deployScript, /invoice_refund_lookup_tasks/);
  assert.match(deployScript, /invoice_refund_status_events/);
  assert.match(deployScript, /invoice_payment_vouchers/);
  assert.match(deployScript, /voucherColumnCount/);
  assert.match(deployScript, /voucherBlobColumnCount/);
  assert.match(deployScript, /ipv_request_uq/);
  assert.match(deployScript, /ipv_request_fk/);
  assert.match(deployScript, /invoice_platform_allocations/);
  assert.match(deployScript, /platformAllocationColumnCount/);
  assert.match(deployScript, /ipa_request_platform_uq/);
  assert.match(deployScript, /ipa_platform_request_idx/);
  assert.match(deployScript, /ipa_request_fk/);
  assert.match(deployScript, /bank_accounts/);
  assert.match(deployScript, /bankAccountColumnCount/);
  assert.match(deployScript, /bank_flows\.bank_account_id/);
  assert.match(deployScript, /bankFlowAccountColumnCount/);
  assert.match(deployScript, /invoiceNoColumnCount/);
  assert.match(deployScript, /orderClaimColumnCount/);
  assert.match(deployScript, /invoice_other_order_no_1/);
  assert.match(deployScript, /invoice_order_no_field_snapshot/);
  assert.doesNotMatch(deployScript, /TICKET_DATABASE_URL/);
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
  const escapedVersion = version.replaceAll(".", "\\.");
  const checkCommand = new RegExp(
    `^\\./deploy-update-optimized-v${escapedVersion}-local\\.sh --check-database$`,
    "gm",
  );
  assert.equal((deployDoc.match(checkCommand) ?? []).length, 2);
  assert.doesNotMatch(deployDoc, /mysql\s+--protocol=.*\s-p(?:\s|$)/);
  assert.match(projectSkill, /不得另写 `mysql -p` 命令形成第二套检查逻辑/);
});

test("生产依赖指纹与安装资源保护保持不变", () => {
  assert.match(deployScript, /runtime-lock-fingerprint\.mjs/);
  assert.match(deployScript, /check_install_resources/);
  assert.match(deployScript, /NPM_INSTALL_TIMEOUT_SECONDS/);
  assert.doesNotMatch(deployScript, /OLD_LOCK_HASH|NEW_LOCK_HASH/);
});
