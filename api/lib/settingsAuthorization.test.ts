import assert from "node:assert/strict";
import test from "node:test";
import { requireSystemSettingsAdmin } from "./settingsAuthorization.ts";

function isAdminForbidden(error: unknown) {
  return typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "FORBIDDEN"
    && "message" in error
    && error.message === "只有管理员可以访问系统设置";
}

test("运营人员不能访问系统设置", () => {
  assert.throws(() => requireSystemSettingsAdmin("operator"), isAdminForbidden);
});

test("财务人员不能访问系统设置", () => {
  assert.throws(() => requireSystemSettingsAdmin("finance"), isAdminForbidden);
});

test("管理员可以通过系统设置权限检查", () => {
  assert.doesNotThrow(() => requireSystemSettingsAdmin("admin"));
});
