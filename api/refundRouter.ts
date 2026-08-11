import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { wakeRefundLookupWorker } from "./lib/refundLookupQueue";
import {
  createRefundRequest,
  getRefundRequestDetail,
  listRefundRequests,
  markRefundRedFlushed,
  RefundConflictError,
} from "./lib/refundService";
import { authedQuery, createRouter } from "./middleware";

function businessError(error: unknown): never {
  if (error instanceof RefundConflictError) {
    throw new TRPCError({ code: "CONFLICT", message: error.message, cause: error });
  }
  throw error;
}

export const refundRouter = createRouter({
  create: authedQuery
    .input(z.object({
      idempotencyKey: z.string().uuid("提交标识无效"),
      lookupMethod: z.enum(["invoice_no", "order_no"]),
      lookupValue: z.string().trim().min(1, "请输入退款查找号码").max(100, "号码最长100个字符"),
    }))
    .mutation(async ({ input, ctx }) => {
      const created = await createRefundRequest({
        ...input,
        applicantId: Number(ctx.user.id),
        applicantAccount: ctx.user.username,
      });
      wakeRefundLookupWorker();
      return created;
    }),

  list: authedQuery.query(() => listRefundRequests()),

  detail: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const detail = await getRefundRequestDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "退款红冲申请不存在" });
      return detail;
    }),

  approve: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "finance" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有财务人员或管理员可以审核退款红冲" });
      }
      try {
        return await markRefundRedFlushed(
          input.requestId,
          Number(ctx.user.id),
          ctx.user.username,
        );
      } catch (error) {
        businessError(error);
      }
    }),
});
