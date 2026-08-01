import assert from "node:assert/strict";
import test from "node:test";
import { formatRmbUppercase } from "../../src/lib/rmbUppercase.ts";

test("人民币金额转换为大写", () => {
  assert.equal(formatRmbUppercase(3.83), "叁元捌角叁分");
  assert.equal(formatRmbUppercase(10_001.05), "壹万零壹元零伍分");
  assert.equal(formatRmbUppercase(100_000_000), "壹亿元整");
  assert.equal(formatRmbUppercase(0), "零元整");
});

test("无效或负数金额不生成大写", () => {
  assert.equal(formatRmbUppercase(Number.NaN), "-");
  assert.equal(formatRmbUppercase(-1), "-");
});
