import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  cancelInvoiceRequest,
  confirmInvoiceCandidate,
  createInvoiceRequest,
  getInvoiceRequestDetail,
  InvoiceFlowConflictError,
  listInvoiceRequests,
  markInvoiceIssued,
  rejectInvoiceReview,
  retryInvoiceMatch,
} from "./lib/invoiceFlowService";
import { authedQuery, createRouter } from "./middleware";

function isCalendarDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() + 1 === month
    && date.getUTCDate() === day;
}

const createInput = z.object({
  idempotencyKey: z.string().uuid("提交标识无效"),
  lookupMethod: z.enum(["account_name_date", "bank_reference"]),
  arrivalDate: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "到账日期格式错误")
    .refine(isCalendarDate, "到账日期无效")
    .optional(),
  accountName: z.string().trim().max(200, "到账户名最长200字").optional(),
  bankName: z.string().trim().max(50, "银行名称最长50字").optional(),
  referenceNo: z.string().trim().max(100, "流水号最长100字").optional(),
  amountMode: z.enum(["specified", "full_available"]).default("specified"),
  requestedAmount: z.number().positive("申请开票金额必须大于0").max(9999999999999999).optional(),
  title: z.string().trim().min(1, "票据抬头不能为空").max(200),
  taxNo: z.string().trim().regex(/^[0-9A-Za-z]{18}$/, "统一社会信用代码必须为18位字母或数字"),
  applicantPhone: z.string().trim().regex(/^1[3-9][0-9]{9}$/, "请输入正确的11位手机号"),
  applicantEmail: z.string().trim().email("申请人邮箱格式错误").max(255).optional().or(z.literal("")),
  mailingAddress: z.string().trim().max(500, "邮寄地址最长500字").optional(),
  remarks: z.string().trim().max(1000, "备注最长1000字").optional(),
}).superRefine((input, context) => {
  if (input.amountMode === "specified" && input.requestedAmount === undefined) {
    context.addIssue({ code: "custom", path: ["requestedAmount"], message: "请输入申请开票金额" });
  }
  if (input.amountMode === "full_available" && input.requestedAmount !== undefined) {
    context.addIssue({ code: "custom", path: ["requestedAmount"], message: "到账全额模式无需填写申请金额" });
  }
  if (input.lookupMethod === "account_name_date") {
    if (!input.arrivalDate) {
      context.addIssue({ code: "custom", path: ["arrivalDate"], message: "请选择到账日期" });
    }
    if (!input.accountName) {
      context.addIssue({ code: "custom", path: ["accountName"], message: "请输入到账户名" });
    }
  } else {
    if (!input.bankName) {
      context.addIssue({ code: "custom", path: ["bankName"], message: "请选择银行" });
    }
    if (!input.referenceNo) {
      context.addIssue({ code: "custom", path: ["referenceNo"], message: "请输入流水号" });
    }
  }
});

function businessError(error: unknown): never {
  if (error instanceof InvoiceFlowConflictError) {
    throw new TRPCError({ code: "CONFLICT", message: error.message });
  }
  throw error;
}

export const invoiceRouter = createRouter({
  create: authedQuery
    .input(createInput)
    .mutation(async ({ input, ctx }) => {
      try {
        return await createInvoiceRequest({
          ...input,
          applicantId: Number(ctx.user.id),
          applicantName: ctx.user.name || ctx.user.username,
        });
      } catch (error) {
        businessError(error);
      }
    }),

  list: authedQuery.query(() => listInvoiceRequests()),

  detail: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const detail = await getInvoiceRequestDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "开票申请不存在" });
      return detail;
    }),

  confirmFlow: authedQuery
    .input(z.object({
      requestId: z.number().int().positive(),
      bankFlowId: z.number().int().positive(),
    }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await confirmInvoiceCandidate(input.requestId, input.bankFlowId, Number(ctx.user.id));
      } catch (error) {
        businessError(error);
      }
    }),

  retryMatch: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      try {
        await retryInvoiceMatch(input.requestId, Number(ctx.user.id));
        return { success: true };
      } catch (error) {
        businessError(error);
      }
    }),

  cancelRequest: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      try {
        return await cancelInvoiceRequest(input.requestId, Number(ctx.user.id));
      } catch (error) {
        businessError(error);
      }
    }),

  rejectReview: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "finance" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有财务人员或管理员可以驳回开票" });
      }
      try {
        return await rejectInvoiceReview(input.requestId, Number(ctx.user.id));
      } catch (error) {
        businessError(error);
      }
    }),

  markIssued: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "finance" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有财务人员或管理员可以确认开票" });
      }
      try {
        return await markInvoiceIssued(input.requestId, Number(ctx.user.id));
      } catch (error) {
        businessError(error);
      }
    }),
});
