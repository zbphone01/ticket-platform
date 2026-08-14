import { TRPCError } from "@trpc/server";

export function requireSystemSettingsAdmin(role: string) {
  if (role !== "admin") {
    throw new TRPCError({ code: "FORBIDDEN", message: "只有管理员可以访问系统设置" });
  }
}
