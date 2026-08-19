import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { wakeRefundLookupWorker } from "./lib/refundLookupQueue";
import {
  confirmRefundTask,
  createRefundTask,
  getRefundResultDetail,
  getRefundTaskDetail,
  listRefundTasks,
  markRefundResultRedFlushed,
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
      orderNos: z.array(z.string().trim().min(1).max(100)).min(1, "请至少填写一个订单号").max(100),
    }))
    .mutation(async ({ input, ctx }) => {
      try {
        const created = await createRefundTask({
          ...input,
          applicantId: Number(ctx.user.id),
          applicantAccount: ctx.user.username,
        });
        wakeRefundLookupWorker();
        return created;
      } catch (error) {
        businessError(error);
      }
    }),

  list: authedQuery.query(() => listRefundTasks()),

  taskDetail: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const detail = await getRefundTaskDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "退款任务不存在" });
      return detail;
    }),

  confirm: authedQuery
    .input(z.object({
      taskId: z.number().int().positive(),
      selections: z.array(z.object({
        inputOrderNo: z.string().trim().min(1).max(100),
        sourceType: z.string().trim().min(1).max(32),
        billDetailId: z.number().int().positive(),
      })).min(1, "请至少确认一条实际退款订单").max(100),
    }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await confirmRefundTask(
          input.taskId,
          input.selections,
          Number(ctx.user.id),
          ctx.user.username,
        );
      } catch (error) {
        businessError(error);
      }
    }),

  resultDetail: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const detail = await getRefundResultDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "退款红冲结果不存在" });
      return detail;
    }),

  approve: authedQuery
    .input(z.object({ resultId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "finance" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有财务人员或管理员可以审核退款红冲" });
      }
      try {
        return await markRefundResultRedFlushed(
          input.resultId,
          Number(ctx.user.id),
          ctx.user.username,
        );
      } catch (error) {
        businessError(error);
      }
    }),
});
