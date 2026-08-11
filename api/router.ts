import { authRouter } from "./authRouter";
import { invoiceRouter } from "./invoiceRouter";
import { createRouter, publicQuery } from "./middleware";
import { refundRouter } from "./refundRouter";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  invoice: invoiceRouter,
  refund: refundRouter,
});

export type AppRouter = typeof appRouter;
