import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { sessions, users } from "@db/schema";
import { getDb } from "../queries/connection";

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createSession(userId: number): Promise<string> {
  const token = generateToken();
  await getDb().insert(sessions).values({
    userId,
    token,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  });
  return token;
}

export async function deleteSession(token: string): Promise<void> {
  await getDb().delete(sessions).where(eq(sessions.token, token));
}

export async function getUserFromToken(token: string) {
  const session = await getDb().query.sessions.findFirst({
    where: eq(sessions.token, token),
  });
  if (!session || session.expiresAt < new Date()) return null;

  return getDb().query.users.findFirst({
    where: eq(users.id, session.userId),
  });
}
