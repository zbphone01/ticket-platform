import { authRouter } from "./authRouter";
import { invoiceRouter } from "./invoiceRouter";
import { createRouter, publicQuery } from "./middleware";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  invoice: invoiceRouter,
});

export type AppRouter = typeof appRouter;
