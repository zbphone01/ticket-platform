import crypto from "node:crypto";
import { verify } from "otplib";
import { env } from "./env";

function getEncryptionKey() {
  const secret = env.appSecret || "dev-two-factor-secret";
  return crypto.createHash("sha256").update(secret).digest();
}

export function decryptTwoFactorSecret(payload: string) {
  const [ivText, tagText, encryptedText] = payload.split(".");
  if (!ivText || !tagText || !encryptedText) {
    throw new Error("二次验证密钥格式异常");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivText, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedText, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

export async function verifyTwoFactorCode(secret: string, code: string) {
  const result = await verify({ secret, token: code.replace(/\s+/g, "") });
  return result.valid;
}
