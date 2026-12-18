import { startMeituanLookupWorker } from "./lib/meituanUploads";
import fs from "node:fs";
import path from "node:path";
import type { HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { Hono } from "hono";
import { createContext } from "./context";
import { env } from "./lib/env";
import { startInvoiceMatchWorker } from "./lib/invoiceMatchQueue";
import { startInvoiceOrderLookupWorker } from "./lib/invoiceOrderLookupQueue";
import { startRefundLookupWorker } from "./lib/refundLookupQueue";
import { registerPaymentVoucherRoutes } from "./paymentVoucherRoutes";
import { handleGongyiBaobeiUpload } from "./lib/gongyiBaobeiUploads";
import { appRouter } from "./router";

const app = new Hono<{ Bindings: HttpBindings }>();

if (env.databaseUrl) {
  startMeituanLookupWorker();
  startInvoiceMatchWorker();
  startInvoiceOrderLookupWorker();
  startRefundLookupWorker();
}

registerPaymentVoucherRoutes(app);
app.post("/api/invoices/gongyi-baobei/upload", context => handleGongyiBaobeiUpload(context.req.raw));

app.use("/api/trpc/*", async (context) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: context.req.raw,
    router: appRouter,
    createContext,
  });
});

app.all("/api/*", (context) => context.json({ error: "Not Found" }, 404));

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const distPath = path.resolve(import.meta.dirname, "public");

  app.use("*", serveStatic({ root: distPath }));
  app.notFound((context) => {
    const accept = context.req.header("accept") ?? "";
    if (!accept.includes("text/html")) return context.json({ error: "Not Found" }, 404);
    return context.html(fs.readFileSync(path.resolve(distPath, "index.html"), "utf8"));
  });

  const port = Number.parseInt(process.env.PORT || "3002", 10);
  serve({ fetch: app.fetch, port }, () => {
    console.log(`Ticket server running on http://localhost:${port}/`);
  });
}
