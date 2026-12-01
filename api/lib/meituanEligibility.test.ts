import assert from "node:assert/strict";
import test from "node:test";
import type { MeituanInvoiceLine } from "../../db/schema";
import { classify } from "./meituanEligibility.ts";

function invoice(invoiceId: string, amount: string, shares: { storeId: string; amount: string }[]): MeituanInvoiceLine {
  return { invoiceId, amount, shares, storeIds: shares.map(s => s.storeId), donor: "", taxNo: "", project: "" };
}

test("同店按申请顺序分配，整张不能开票时释放给下一张", () => {
  const lines = [
    invoice("1", "7.00", [{ storeId: "A", amount: "5.00" }, { storeId: "B", amount: "2.00" }]),
    invoice("2", "5.00", [{ storeId: "A", amount: "5.00" }]),
    invoice("3", "0.01", [{ storeId: "A", amount: "0.01" }]),
  ];
  classify(lines, new Map([["A", 500n]]));
  assert.equal(lines[0].reason, "没有该门店认账收入");
  assert.equal(lines[1].reason, "");
  assert.equal(lines[2].reason, "余额不足（0.00）");
});

test("余额不足显示轮到该请求时剩余的两位小数金额", () => {
  const lines = [
    invoice("1", "1.00", [{ storeId: "A", amount: "1.00" }]),
    invoice("2", "13.00", [{ storeId: "A", amount: "13.00" }]),
  ];
  classify(lines, new Map([["A", 1330n]]));
  assert.equal(lines[1].reason, "余额不足（12.30）");
});

test("缺少门店或分摊不一致时不能开票", () => {
  const lines = [
    invoice("1", "1.00", [{ storeId: "", amount: "1.00" }]),
    invoice("2", "2.00", [{ storeId: "A", amount: "1.99" }]),
  ];
  classify(lines, new Map([["A", 200n]]));
  assert.match(lines[0].reason!, /缺少门店/);
  assert.match(lines[1].reason!, /分摊/);
});
