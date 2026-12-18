import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const deployScript = fs.readFileSync("deploy-update-optimized.sh", "utf8");
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
const deployDoc = fs.readFileSync(`docs/DEPLOY_v${version}-local.md`, "utf8");
const projectSkill = fs.readFileSync("docs/ticket-platform-SKILL.md", "utf8");
const agentsRules = fs.readFileSync("AGENTS.md", "utf8");
const readme = fs.readFileSync("README.md", "utf8");
const testServer1Key = "/Users/zhangbin/Documents/测试服务器1密钥/codex.pem";
const currentMigrationRunner = `scripts/migrate-v${version}.mjs`;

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
  assert.match(deployScript, /invoice_refund_tasks/);
  assert.match(deployScript, /invoice_refund_results/);
  assert.match(deployScript, /invoice_refund_orders/);
  assert.match(deployScript, /invoice_refund_task_operations/);
  assert.match(deployScript, /invalidRefundClaimStatusTables/);
  assert.match(deployScript, /refundMigrationState/);
  assert.match(deployScript, /refundReviewMigrationState/);
  assert.match(deployScript, /refundReviewActiveQueueCount/);
  assert.match(deployScript, /refundPendingConfirmationCount/);
  assert.match(deployScript, /irfr_invoice_request_idx/);
  assert.match(deployScript, /irfo_identity_idx/);
  assert.match(deployScript, /irfo_allocation_idx/);
  assert.match(deployScript, /scripts\/migrate-v0\.1\.27\.mjs --migrate/);
  assert.match(deployScript, /LEGACY_REFUND_TABLES/);
  assert.match(deployScript, /REQUIRED_REFUND_TABLES/);
  assert.match(deployScript, /--migrate --discard-legacy-data/);
  assert.match(deployScript, /enum\('reserved','invoiced','refunded'\)/);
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
  assert.match(deployScript, /invoice_only_rules/);
  assert.match(deployScript, /invoice_only_order_files/);
  assert.match(deployScript, /invoice_only_order_details/);
  assert.match(deployScript, /invoiceOnlyColumnCount/);
  assert.match(deployScript, /orderSourceColumnCount/);
  assert.match(deployScript, /orderSourceIndexCount/);
  assert.match(deployScript, /needsOrderSourceMigration/);
  assert.match(deployScript, /recoverableOrderSourceMigration/);
  assert.match(deployScript, /claimSourceRecoverableCount/);
  assert.match(deployScript, /iocla_request_status_v0123_tmp/);
  assert.match(deployScript, /ticket_platform_settings/);
  assert.match(deployScript, /ticketSettingColumnCount/);
  assert.match(deployScript, /ticketRequestSnapshotColumnCount/);
  assert.match(deployScript, /ticketSettingsState/);
  assert.match(deployScript, /ticketSettingsDraftV1/);
  assert.match(deployScript, /ticketSettingsMigrationComplete/);
  assert.match(deployScript, /needsTicketSettingsMigration/);
  assert.match(deployScript, /reviewer_mode_snapshot/);
  assert.match(deployScript, /reviewer_account/);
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
  assert.match(deployScript, /APP_WAS_ONLINE/);
  assert.match(deployScript, /pm2 pid "\$PM2_NAME"/);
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
  if (fs.existsSync(currentMigrationRunner)) {
    const escapedRunner = currentMigrationRunner.replaceAll(".", "\\.");
    assert.equal((deployDoc.match(new RegExp(`${escapedRunner} --migrate`, "g")) ?? []).length, 2);
  } else {
    assert.doesNotMatch(deployDoc, /scripts\/migrate-v[^\s]+\.mjs --migrate/);
    const namedMigrations = {
      "0.1.30": ["migrate-invoice-cannot-invoice.sql", "migrate-meituan-issued-invoices.sql", "migrate-meituan-review-reservations.sql", "migrate-meituan-lookup-queue.sql"],
      "0.1.31": ["migrate-bytedance-invoice-uploads.sql", "migrate-bytedance-invoice-tasks.sql"],
      "0.1.32": ["migrate-bytedance-invoice-rule-scope.sql","migrate-gongyi-baobei-invoice-uploads.sql","migrate-gongyi-baobei-invoice-application-id.sql","migrate-gongyi-baobei-seller-periods.sql","migrate-gongyi-baobei-order-tasks.sql","migrate-gongyi-baobei-passed-application-id.sql"],
    };
    const migrations = namedMigrations[version] ?? fs.readdirSync("db/migrations")
      .filter(name => name.startsWith(`migrate-v${version}-`) && name.endsWith(".sql"));
    if (migrations.length) {
      for (const migration of migrations) assert.equal(deployDoc.split(migration).length - 1, 2);
    } else {
      assert.equal((deployDoc.match(/本版本不执行 SQL/g) ?? []).length, 2);
    }
  }
});

test("测试服务器1上传和登录固定使用本地 SSH 私钥", () => {
  assert.equal(
    deployDoc.split(`TEST_SERVER1_KEY="${testServer1Key}"`).length - 1,
    2,
  );
  assert.equal(deployDoc.split('test -s "$TEST_SERVER1_KEY"').length - 1, 2);
  assert.equal(deployDoc.split('chmod 600 "$TEST_SERVER1_KEY"').length - 1, 2);
  assert.match(deployDoc, /scp -i "\$TEST_SERVER1_KEY"/);
  assert.match(
    deployDoc,
    /ssh -i "\$TEST_SERVER1_KEY" ubuntu@82\.156\.247\.16/,
  );
  assert.doesNotMatch(deployDoc, /Desktop\/资金池测试文件1/);

  for (const source of [agentsRules, projectSkill, readme]) {
    assert.ok(source.includes(testServer1Key));
  }
  assert.match(agentsRules, /不得复制到仓库、发布包、上传清单或服务器/);
  assert.match(projectSkill, /不得写入仓库、发布包、上传清单或复制到服务器/);
});

test("生产依赖指纹与安装资源保护保持不变", () => {
  assert.match(deployScript, /runtime-lock-fingerprint\.mjs/);
  assert.match(deployScript, /check_install_resources/);
  assert.match(deployScript, /NPM_INSTALL_TIMEOUT_SECONDS/);
  assert.doesNotMatch(deployScript, /OLD_LOCK_HASH|NEW_LOCK_HASH/);
});
