import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  getInvoiceOrderRetentionCutoffDate,
  isInvoiceOrderPartitionRetained,
  isMonthlyArchiveTableFullyExpired,
  isMonthlyArchiveTableRetained,
} from "./invoiceOrderRetention.ts";

test("订单开票保留截止日按上海自然日回溯两年", () => {
  assert.equal(
    getInvoiceOrderRetentionCutoffDate(new Date("2026-08-05T16:00:00.000Z")),
    "2024-08-06",
  );
  assert.equal(
    getInvoiceOrderRetentionCutoffDate(new Date("2024-02-29T04:00:00.000Z")),
    "2022-02-28",
  );
});

test("订单归属日在两年截止日当天仍可开票", () => {
  assert.equal(isInvoiceOrderPartitionRetained("2024-08-06", "2024-08-06"), true);
  assert.equal(isInvoiceOrderPartitionRetained("2024-08-05", "2024-08-06"), false);
  assert.equal(isInvoiceOrderPartitionRetained("invalid", "2024-08-06"), false);
});

test("月归档表按截止日所在月份判断保留与整表过期", () => {
  assert.equal(
    isMonthlyArchiveTableRetained("recognized_invoice_orders_archive_202408", "2024-08-06"),
    true,
  );
  assert.equal(
    isMonthlyArchiveTableFullyExpired("recognized_invoice_orders_archive_202407", "2024-08-06"),
    true,
  );
  assert.equal(isMonthlyArchiveTableRetained("bill_details_archive_202408", "2024-08-06"), true);
  assert.equal(isMonthlyArchiveTableFullyExpired("bill_details_archive_202407", "2024-08-06"), true);
});

test("订单查询和投影工作器均接入两年保留边界", () => {
  const lookupSource = readFileSync(new URL("./invoiceOrderLookup.ts", import.meta.url), "utf8");
  const serviceSource = readFileSync(new URL("./invoiceOrderService.ts", import.meta.url), "utf8");
  const projectionSource = readFileSync(
    new URL("./invoiceRecognizedProjectionQueue.ts", import.meta.url),
    "utf8",
  );
  assert.match(lookupSource, /partition_date >= \?/);
  assert.match(lookupSource, /isMonthlyArchiveTableRetained/);
  assert.ok(
    (serviceSource.match(/isInvoiceOrderPartitionRetained/g) ?? []).length >= 3,
    "候选确认和最终开票必须保留两年边界复核",
  );
  assert.match(projectionSource, /cleanupExpiredProjectionData/);
  assert.match(projectionSource, /DROP TABLE IF EXISTS/);
  assert.match(projectionSource, /RETENTION_DELETE_BATCH_SIZE/);
});
