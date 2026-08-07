import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
  isMonthlyArchiveTableFullyExpired,
  isMonthlyArchiveTableRetained,
} from "./invoiceOrderRetention.ts";

test("订单开票保留截止日按上海当月月初回溯 24 个月", () => {
  assert.equal(
    getInvoiceOrderRetentionCutoffDate(new Date("2026-08-05T16:00:00.000Z")),
    "2024-08-01",
  );
  assert.equal(
    getInvoiceOrderRetentionCutoffDate(new Date("2024-02-29T04:00:00.000Z")),
    "2022-02-01",
  );
});

test("订单归属日在 24 个月截止日当天仍可开票", () => {
  assert.equal(isInvoiceOrderPartitionRetained("2024-08-06", "2024-08-06"), true);
  assert.equal(isInvoiceOrderPartitionRetained("2024-08-05", "2024-08-06"), false);
  assert.equal(isInvoiceOrderPartitionRetained("invalid", "2024-08-06"), false);
});

test("月归档表按截止日所在月份判断保留与整表过期", () => {
  assert.equal(
    isMonthlyArchiveTableRetained("invoice_order_claims_archive_202408", "2024-08-01"),
    true,
  );
  assert.equal(
    isMonthlyArchiveTableFullyExpired("invoice_order_claims_archive_202407", "2024-08-01"),
    true,
  );
  assert.equal(isMonthlyArchiveTableRetained("bill_details_archive_202408", "2024-08-06"), true);
  assert.equal(isMonthlyArchiveTableFullyExpired("bill_details_archive_202407", "2024-08-06"), true);
});

test("订单事实查询和开票窄表归档均接入 24 个月边界", () => {
  const lookupSource = readFileSync(new URL("./invoiceOrderLookup.ts", import.meta.url), "utf8");
  const serviceSource = readFileSync(new URL("./invoiceOrderService.ts", import.meta.url), "utf8");
  const archiveSource = readFileSync(
    new URL("./invoiceOrderClaimArchive.ts", import.meta.url),
    "utf8",
  );
  assert.match(lookupSource, /partition_date >= \?/);
  assert.match(lookupSource, /isMonthlyArchiveTableRetained/);
  assert.ok(
    (serviceSource.match(/isInvoiceOrderPartitionRetained/g) ?? []).length >= 3,
    "候选确认和最终开票必须保留 24 个月边界复核",
  );
  assert.match(archiveSource, /archiveExpiredInvoiceOrderClaims/);
  assert.match(archiveSource, /invoice_order_claims_archive_/);
  assert.match(archiveSource, /ARCHIVE_BATCH_SIZE/);
});
