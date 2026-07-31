import assert from "node:assert/strict";
import test from "node:test";
import { createClientUuid } from "../../src/lib/clientUuid.ts";

const uuidV4Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("createClientUuid 优先使用浏览器原生 randomUUID", () => {
  const nativeUuid = "11111111-2222-4333-8444-555555555555";

  assert.equal(createClientUuid({
    randomUUID: () => nativeUuid,
  }), nativeUuid);
});

test("createClientUuid 在普通 HTTP 环境使用 getRandomValues 生成 UUID v4", () => {
  const uuid = createClientUuid({
    getRandomValues(values) {
      values.fill(0);
      return values;
    },
  });

  assert.equal(uuid, "00000000-0000-4000-8000-000000000000");
  assert.match(uuid, uuidV4Pattern);
});

test("createClientUuid 在 Web Crypto 不可用时仍生成有效 UUID v4", () => {
  const uuid = createClientUuid(null, () => 0.5);

  assert.equal(uuid, "80808080-8080-4080-8080-808080808080");
  assert.match(uuid, uuidV4Pattern);
});
