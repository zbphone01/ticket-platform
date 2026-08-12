import assert from "node:assert/strict";
import test from "node:test";
import { formatOrderDonationDateRange } from "../../src/lib/invoiceDonationDate.ts";

test("订单捐赠日期缺失时显示占位符", () => {
  assert.equal(formatOrderDonationDateRange([]), "-");
  assert.equal(formatOrderDonationDateRange([null, undefined, ""]), "-");
});

test("单一日期或多个同日订单显示一个日期", () => {
  assert.equal(formatOrderDonationDateRange(["2026-08-05"]), "2026-08-05");
  assert.equal(
    formatOrderDonationDateRange(["2026-08-05", "2026-08-05"]),
    "2026-08-05",
  );
});

test("多个不同日期按最早至最晚显示区间", () => {
  assert.equal(
    formatOrderDonationDateRange([
      "2026-08-10",
      "2026-08-01",
      "2026-08-05",
      "2026-08-10",
    ]),
    "2026-08-01至2026-08-10",
  );
});

test("日期格式化忽略无效值并接受时间前缀", () => {
  assert.equal(
    formatOrderDonationDateRange(["2026-02-30", "invalid", "2026-03-02T12:30:00"]),
    "2026-03-02",
  );
});
