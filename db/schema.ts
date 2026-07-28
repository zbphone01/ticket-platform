import {
  bigint,
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  serial,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 100 }).notNull().unique(),
  passwordHash: varchar("password_hash", { length: 255 }).notNull(),
  name: varchar("name", { length: 100 }),
  role: mysqlEnum("role", ["admin", "operator", "finance"]).default("operator").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  loginFailedAttempts: int("login_failed_attempts").default(0).notNull(),
  lockedAt: timestamp("locked_at"),
  twoFactorSecret: varchar("two_factor_secret", { length: 512 }),
  twoFactorEnabled: boolean("two_factor_enabled").default(false).notNull(),
  twoFactorEnabledAt: timestamp("two_factor_enabled_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const sessions = mysqlTable("sessions", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  tokenIdx: index("sess_token_idx").on(table.token),
  userIdx: index("sess_user_idx").on(table.userId),
}));

export type User = typeof users.$inferSelect;
