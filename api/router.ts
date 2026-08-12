import { authRouter } from "./authRouter";
import { dashboardRouter } from "./dashboardRouter";
import { invoiceRouter } from "./invoiceRouter";
import { createRouter, publicQuery } from "./middleware";
import { refundRouter } from "./refundRouter";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  dashboard: dashboardRouter,
  invoice: invoiceRouter,
  refund: refundRouter,
});

export type AppRouter = typeof appRouter;
