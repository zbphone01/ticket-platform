import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";

const trpc = initTRPC.context<TrpcContext>().create({ transformer: superjson });

export const createRouter = trpc.router;
export const publicQuery = trpc.procedure;

export const authedQuery = trpc.procedure.use(({ ctx, next }) => {
  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "请先登录" });
  }
  return next({ ctx: { ...ctx, user: ctx.user } });
});
