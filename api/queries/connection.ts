import { drizzle } from "drizzle-orm/mysql2";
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
