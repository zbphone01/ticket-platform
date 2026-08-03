import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "@db/schema";
import { env } from "../lib/env";

let instance: ReturnType<typeof drizzle<typeof schema>>;

export function getDb() {
  if (!instance) {
    instance = drizzle(env.databaseUrl, {
      mode: "planetscale",
      schema,
    });
  }
  return instance;
}

export function createMysqlConnection() {
  if (!env.databaseUrl) throw new Error("DATABASE_URL 未配置");
  return mysql.createConnection({
    uri: env.databaseUrl.replace(/^mysql2:/, "mysql:"),
    dateStrings: true,
  });
}

export function createTicketProjectionConnection() {
  if (!env.ticketDatabaseUrl) throw new Error("TICKET_DATABASE_URL / DATABASE_URL 未配置");
  return mysql.createConnection({
    uri: env.ticketDatabaseUrl.replace(/^mysql2:/, "mysql:"),
    dateStrings: true,
  });
}
