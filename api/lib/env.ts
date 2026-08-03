import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

const databaseUrl = required("DATABASE_URL");

export const env = {
  appSecret: required("APP_SECRET"),
  databaseUrl,
  // 未配置时窄表与票据业务继续落在共享库；配置后只把认账订单投影与扫描迁到票据库。
  ticketDatabaseUrl: process.env.TICKET_DATABASE_URL?.trim() || databaseUrl,
  isProduction: process.env.NODE_ENV === "production",
};
