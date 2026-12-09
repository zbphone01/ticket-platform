import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync("db/migrations/migrate-v0.1.24-ticket-information-settings.sql", "utf8");
const migrationRunner = readFileSync("scripts/migrate-v0.1.24.mjs", "utf8");
const settingsService = readFileSync("api/lib/ticketSettings.ts", "utf8");
const settingsRouter = readFileSync("api/settingsRouter.ts", "utf8");
const settingsAuthorization = readFileSync("api/lib/settingsAuthorization.ts", "utf8");
const flowService = readFileSync("api/lib/invoiceFlowService.ts", "utf8");
const orderService = readFileSync("api/lib/invoiceOrderService.ts", "utf8");
const app = readFileSync("src/App.tsx", "utf8");
const settingsPage = readFileSync("src/pages/SettingsPage.tsx", "utf8");
const invoiceRouter = readFileSync("api/invoiceRouter.ts", "utf8");
const previewComponent = readFileSync("src/components/InvoicePreviewModal.tsx", "utf8");

test("迁移建立默认开启的系统设置和申请快照", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS `ticket_platform_settings`/);
  assert.match(migration, /`auto_fill_project_info` tinyint\(1\) NOT NULL DEFAULT 1/);
  assert.match(migration, /`auto_fill_donation_date` tinyint\(1\) NOT NULL DEFAULT 1/);
  assert.match(migration, /`auto_fill_project_info_snapshot` tinyint\(1\) NOT NULL DEFAULT 1/);
  assert.match(migration, /`auto_fill_donation_date_snapshot` tinyint\(1\) NOT NULL DEFAULT 1/);
  assert.match(migration, /`ticket_code` varchar\(50\) NOT NULL DEFAULT ''/);
  assert.match(migration, /`reviewer_mode` enum\('review_account','custom'\) NOT NULL DEFAULT 'review_account'/);
  assert.match(migration, /`custom_reviewer` varchar\(100\) NOT NULL DEFAULT ''/);
  assert.match(migration, /`payee` varchar\(100\) NOT NULL DEFAULT ''/);
  for (const column of [
    "ticket_code_snapshot",
    "reviewer_mode_snapshot",
    "custom_reviewer_snapshot",
    "payee_snapshot",
    "reviewer_id",
    "reviewer_account",
  ]) {
    assert.match(migration, new RegExp(`column_name = '${column}'`));
  }
  assert.match(migrationRunner, /票据信息设置结构处于部分迁移状态/);
  assert.match(migrationRunner, /return "draft-v1"/);
  assert.match(migrationRunner, /status = 'running'/);
  assert.match(migrationRunner, /databaseName !== "finance_recon"/);
});

test("流水和订单都在幂等检查后、创建申请前读取设置快照", () => {
  const createOrderAt = orderService.indexOf("export async function createInvoiceOrderRequest(");
  const insertOrderAt = orderService.indexOf("export async function insertInvoiceOrderTask(");
  assert.ok(insertOrderAt >= 0 && createOrderAt > insertOrderAt);
  const createOrder = orderService.slice(createOrderAt);
  const existingOrderAt = createOrder.indexOf("if (existingRows[0])");
  assert.ok(existingOrderAt >= 0);
  assert.ok(createOrder.indexOf("await insertInvoiceOrderTask(") > existingOrderAt);
  const existingFlowAt = flowService.indexOf("if (existingRows[0])");
  assert.ok(existingFlowAt >= 0);

  for (const source of [flowService.slice(existingFlowAt), orderService.slice(insertOrderAt, createOrderAt)]) {
    const snapshotAt = source.indexOf("loadTicketInformationSettingsSnapshot(connection)");
    const insertAt = source.indexOf("INSERT INTO invoice_requests", snapshotAt);
    assert.ok(snapshotAt >= 0);
    assert.ok(insertAt > snapshotAt);
    assert.match(source, /auto_fill_project_info_snapshot/);
    assert.match(source, /auto_fill_donation_date_snapshot/);
    assert.match(source, /ticket_code_snapshot/);
    assert.match(source, /reviewer_mode_snapshot/);
    assert.match(source, /custom_reviewer_snapshot/);
    assert.match(source, /payee_snapshot/);
  }
  assert.match(settingsService, /FOR SHARE/);
  assert.match(settingsService, /INSERT IGNORE INTO ticket_platform_settings/);
});

test("系统设置前后端都只允许管理员", () => {
  assert.match(settingsRouter, /requireSystemSettingsAdmin\(ctx\.user\.role\)/);
  assert.match(settingsAuthorization, /role !== "admin"/);
  assert.match(settingsAuthorization, /只有管理员可以访问系统设置/);
  assert.match(app, /user\?\.role === "admin"/);
  assert.match(app, /path="\/settings"/);
  assert.match(app, /<RequireAdmin><SettingsPage \/><\/RequireAdmin>/);
  assert.match(settingsPage, /自动填写项目信息/);
  assert.match(settingsPage, /自动填写捐赠日期/);
  assert.match(settingsPage, /票据代码/);
  assert.match(settingsPage, /复核人/);
  assert.match(settingsPage, /value="review_account">审核账号/);
  assert.match(settingsPage, /value="custom">自定义/);
  assert.match(settingsPage, /收款人/);
  assert.match(settingsPage, /仅影响后续新提交的申请/);
  assert.match(settingsRouter, /选择自定义时必须填写复核人/);
});

test("待审、成功和红冲票据预览统一使用申请快照", () => {
  for (const pagePath of [
    "src/pages/InvoiceReviewPage.tsx",
    "src/components/InvoiceDetailPageContent.tsx",
    "src/pages/RefundReviewPage.tsx",
  ]) {
    const page = readFileSync(pagePath, "utf8");
    assert.match(page, /<InvoicePreviewSection\s/);
  }
  const section = readFileSync("src/components/InvoicePreviewSection.tsx", "utf8");
  for (const rule of ["buildInvoiceTicketInformation", "autoFillProjectInfoSnapshot", "autoFillDonationDateSnapshot",
    "resolveInvoiceTicketIdentity", "ticketCodeSnapshot", "reviewerModeSnapshot", "payeeSnapshot"]) {
    assert.ok(section.includes(rule), rule);
  }
  assert.match(invoiceRouter, /ctx\.user\.username/);
  assert.match(flowService, /reviewer_account = \?/);
  assert.match(orderService, /reviewer_account = \?/);
  assert.match(previewComponent, /\{data\.ticketCode\}/);
  assert.doesNotMatch(previewComponent, /displayIdentifier\(data\.ticketCode\)/);
});
