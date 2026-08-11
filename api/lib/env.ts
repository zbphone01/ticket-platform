import "dotenv/config";
import path from "node:path";

function required(name: string): string {
  const value = process.env[name];
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

export const env = {
  appSecret: required("APP_SECRET"),
  databaseUrl: required("DATABASE_URL"),
  invoicePaymentVoucherDir: process.env.INVOICE_PAYMENT_VOUCHER_DIR
    ? path.resolve(process.env.INVOICE_PAYMENT_VOUCHER_DIR)
    : path.resolve(process.cwd(), "uploads/payment-vouchers"),
  isProduction: process.env.NODE_ENV === "production",
};
