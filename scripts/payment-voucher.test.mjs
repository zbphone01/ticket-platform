import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const imageProcessor = fs.readFileSync("api/lib/invoicePaymentVoucherImage.ts", "utf8");
const routes = fs.readFileSync("api/paymentVoucherRoutes.ts", "utf8");
const boot = fs.readFileSync("api/boot.ts", "utf8");
const form = fs.readFileSync("src/pages/ManualInvoicePage.tsx", "utf8");
const applicantInformation = fs.readFileSync("src/components/InvoiceApplicantInformation.tsx", "utf8");
const migration = fs.readFileSync("db/migrations/migrate-v0.1.19-payment-voucher.sql", "utf8");
const migrationRunner = fs.readFileSync("scripts/migrate-v0.1.19.mjs", "utf8");
const gitignore = fs.readFileSync(".gitignore", "utf8");
const releaseValidator = fs.readFileSync("scripts/validate-release-archive.mjs", "utf8");
const deployScript = fs.readFileSync("deploy-update-optimized.sh", "utf8");

test("支付凭证存储边界固定为1200px和600KB", () => {
  assert.match(imageProcessor, /PAYMENT_VOUCHER_MAX_EDGE = 1200/);
  assert.match(imageProcessor, /PAYMENT_VOUCHER_MAX_OUTPUT_BYTES = 600 \* 1024/);
  assert.match(imageProcessor, /sharp\.concurrency\(1\)/);
  assert.match(imageProcessor, /\.webp\(/);
  assert.doesNotMatch(imageProcessor, /keepMetadata|withMetadata/);
});

test("支付凭证接口先鉴权且注册在API兜底之前", () => {
  assert.match(routes, /createContext/);
  assert.match(routes, /x-requested-with/);
  assert.match(routes, /只能上传本人开票申请的支付凭证|savePaymentVoucher/);
  assert.ok(boot.indexOf("registerPaymentVoucherRoutes(app)") < boot.indexOf('app.all("/api/*"'));
});

test("人工开票在备注后提供支付凭证并保留失败重试语义", () => {
  assert.ok(form.indexOf('id="remarks"') < form.indexOf('id="paymentVoucher"'));
  assert.match(form, /image\/jpeg,image\/png,image\/webp/);
  assert.match(form, /最长边压缩至1200px以内，单张不超过600KB/);
  assert.match(form, /系统不会重复创建申请/);
});

test("申请人信息展示受保护的支付凭证预览", () => {
  assert.match(applicantInformation, /支付凭证/);
  assert.match(applicantInformation, /\/api\/invoices\/\$\{requestId\}\/payment-voucher/);
  assert.match(applicantInformation, /user\?\.role === "admin"/);
  assert.match(applicantInformation, /user\?\.role === "finance"/);
  assert.match(applicantInformation, /onError=\{\(\) => setPaymentVoucherState\("unavailable"\)\}/);
});

test("支付凭证数据库只存元数据且上传目录不进入代码包", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS `invoice_payment_vouchers`/);
  assert.match(migration, /UNIQUE KEY `ipv_request_uq` \(`request_id`\)/);
  assert.doesNotMatch(migration, /\b(?:tiny|medium|long)?blob\b/i);
  assert.match(gitignore, /^uploads\/$/m);
  assert.match(releaseValidator, /"uploads"/);
  assert.match(deployScript, /invoice_payment_vouchers/);
  assert.match(deployScript, /voucherBlobColumnCount/);
  assert.match(migrationRunner, /v0\.1\.18 基础表不完整/);
  assert.match(migrationRunner, /status = 'running'/);
  assert.match(migrationRunner, /databaseName !== "finance_recon"/);
});
