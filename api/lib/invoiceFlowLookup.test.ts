import assert from "node:assert/strict";
import test from "node:test";
import { getMonthDateRange, toLiteralLikePattern } from "./invoiceFlowLookup.ts";

test("月份范围覆盖自然月并正确跨年", () => {
  assert.deepEqual(getMonthDateRange("2026-07"), {
    start: "2026-07-01",
    end: "2026-08-01",
  });
  assert.deepEqual(getMonthDateRange("2026-12"), {
    start: "2026-12-01",
    end: "2027-01-01",
  });
});

test("到账户名关键字中的 LIKE 特殊字符按原字符查找", () => {
  assert.equal(toLiteralLikePattern("公益%_基金=会"), "%公益=%=_基金==会%");
});
