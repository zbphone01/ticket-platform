import { listBytedanceRecognitionRules, listBytedanceUploads, uploadBytedanceFile } from "./lib/bytedanceUploads";
import { listGongyiBaobeiSellers, listGongyiBaobeiUploads } from "./lib/gongyiBaobeiUploads";
import { retryMeituanLookup, snapshotToken, processMeituanRequest, getMeituanLines, listMeituanUploads, uploadMeituanFile } from "./lib/meituanUploads";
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
  recheckInvoiceRecognition,
  rejectInvoiceReview,
  retryInvoiceMatch,
} from "./lib/invoiceFlowService";
import {
  cancelInvoiceOrderRequest,
  confirmInvoiceOrderCandidates,
  createInvoiceOrderRequest,
  getInvoiceOrderRequestDetail,
  getInvoiceRequestMethod,
  InvoiceOrderConflictError,
  markInvoiceOrderIssued,
  rejectInvoiceOrderReview,
  retryInvoiceOrderMatch,
  refreshBytedanceCandidates,
} from "./lib/invoiceOrderService";
import { wakeInvoiceMatchWorker } from "./lib/invoiceMatchQueue";
import { wakeInvoiceOrderLookupWorker } from "./lib/invoiceOrderLookupQueue";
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
  lookupMode: z.enum(["exact", "fuzzy"]).default("exact"),
  lookupMethod: z.enum(["account_name_date", "bank_reference", "account_name_month_keyword"]),
  arrivalDate: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "到账日期格式错误")
    .refine(isCalendarDate, "到账日期无效")
    .optional(),
  arrivalMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "到账月份格式错误").optional(),
  accountName: z.string().trim().max(200, "到账户名最长200字").optional(),
  bankName: z.string().trim().max(50, "银行名称最长50字").optional(),
  referenceNo: z.string().trim().max(100, "流水号最长100字").optional(),
  amountMode: z.enum(["specified", "full_available"]).optional(),
  requestedAmount: z.number().positive("申请开票金额必须大于0").max(9999999999999999).optional(),
  title: z.string().trim().min(1, "票据抬头不能为空").max(200).optional(),
  taxNo: z.string().trim().regex(/^[0-9A-Za-z]{18}$/, "统一社会信用代码必须为18位字母或数字").optional(),
  applicantPhone: z.string().trim().regex(/^1[3-9][0-9]{9}$/, "请输入正确的11位手机号").optional(),
  applicantEmail: z.string().trim().email("申请人邮箱格式错误").max(255).optional().or(z.literal("")),
  mailingAddress: z.string().trim().max(500, "邮寄地址最长500字").optional(),
  remarks: z.string().trim().max(1000, "备注最长1000字").optional(),
}).superRefine((input, context) => {
  if (input.lookupMode === "fuzzy") {
    if (input.lookupMethod !== "account_name_month_keyword") {
      context.addIssue({ code: "custom", path: ["lookupMethod"], message: "模糊查找方式无效" });
    }
    if (!input.arrivalMonth) {
      context.addIssue({ code: "custom", path: ["arrivalMonth"], message: "请选择到账月份" });
    }
    if (!input.accountName) {
      context.addIssue({ code: "custom", path: ["accountName"], message: "请输入到账户名关键字" });
    }
    return;
  }

  if (!input.amountMode) {
    context.addIssue({ code: "custom", path: ["amountMode"], message: "请选择申请金额模式" });
  }
  if (input.amountMode === "specified" && input.requestedAmount === undefined) {
    context.addIssue({ code: "custom", path: ["requestedAmount"], message: "请输入申请开票金额" });
  }
  if (input.amountMode === "full_available" && input.requestedAmount !== undefined) {
    context.addIssue({ code: "custom", path: ["requestedAmount"], message: "到账全额模式无需填写申请金额" });
  }
  if (!input.title) {
    context.addIssue({ code: "custom", path: ["title"], message: "票据抬头不能为空" });
  }
  if (!input.taxNo) {
    context.addIssue({ code: "custom", path: ["taxNo"], message: "请输入统一社会信用代码" });
  }
  if (!input.applicantPhone) {
    context.addIssue({ code: "custom", path: ["applicantPhone"], message: "请输入申请人手机号" });
  }
  if (input.lookupMethod === "account_name_date") {
    if (!input.arrivalDate) {
      context.addIssue({ code: "custom", path: ["arrivalDate"], message: "请选择到账日期" });
    }
    if (!input.accountName) {
      context.addIssue({ code: "custom", path: ["accountName"], message: "请输入到账户名" });
    }
  } else if (input.lookupMethod === "bank_reference") {
    if (!input.bankName) {
      context.addIssue({ code: "custom", path: ["bankName"], message: "请选择银行" });
    }
    if (!input.referenceNo) {
      context.addIssue({ code: "custom", path: ["referenceNo"], message: "请输入流水号" });
    }
  } else {
    context.addIssue({ code: "custom", path: ["lookupMethod"], message: "精确查找方式无效" });
  }
});

const supplementInput = z.object({
  amountMode: z.enum(["specified", "full_available"]),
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
});

const createOrderInput = z.object({
  idempotencyKey: z.string().uuid("提交标识无效"),
  orderNos: z.array(z.string().trim().min(1).max(100, "订单号最长100字")).min(1).max(100),
  title: z.string().trim().min(1, "票据抬头不能为空").max(200),
  taxNo: z.string().trim().regex(/^[0-9A-Za-z]{18}$/, "统一社会信用代码必须为18位字母或数字"),
  applicantPhone: z.string().trim().regex(/^1[3-9][0-9]{9}$/, "请输入正确的11位手机号"),
  applicantEmail: z.string().trim().email("申请人邮箱格式错误").max(255).optional().or(z.literal("")),
  mailingAddress: z.string().trim().max(500, "邮寄地址最长500字").optional(),
  remarks: z.string().trim().max(1000, "备注最长1000字").optional(),
});

const confirmOrderInput = z.object({
  requestId: z.number().int().positive(),
  selections: z.array(z.object({
    inputOrderNo: z.string().trim().min(1).max(100),
    sourceType: z.enum(["recognition_order", "invoice_only"]),
    billDetailId: z.number().int().positive(),
  })).min(1).max(15_000),
});

function businessError(error: unknown): never {
  if (error instanceof InvoiceFlowConflictError || error instanceof InvoiceOrderConflictError) {
    throw new TRPCError({ code: "CONFLICT", message: error.message });
  }
  throw error;
}

export const invoiceRouter = createRouter({
  processMeituanRequest,
  listMeituanUploads,
  listBytedanceUploads,
  listBytedanceRecognitionRules,
  listGongyiBaobeiUploads,
  listGongyiBaobeiSellers,
  uploadBytedanceFile,
  uploadMeituanFile,
  create: authedQuery
    .input(createInput)
    .mutation(async ({ input, ctx }) => {
      try {
        const created = await createInvoiceRequest({
          ...input,
          applicantId: Number(ctx.user.id),
          applicantName: ctx.user.name || ctx.user.username,
        });
        wakeInvoiceMatchWorker();
        return created;
      } catch (error) {
        businessError(error);
      }
    }),

  createOrder: authedQuery
    .input(createOrderInput)
    .mutation(async ({ input, ctx }) => {
      try {
        const created = await createInvoiceOrderRequest({
          ...input,
          applicantId: Number(ctx.user.id),
          applicantName: ctx.user.name || ctx.user.username,
        });
        wakeInvoiceOrderLookupWorker();
        return created;
      } catch (error) {
        businessError(error);
      }
    }),

  list: authedQuery.input(z.object({ page: z.number().int().positive().max(2147483647) })).query(({ input }) => listInvoiceRequests(input.page)),

  detail: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input }) => {
      const method = await getInvoiceRequestMethod(input.id);
      const detail = method === "order" || method === "bytedance" || method === "gongyi_baobei"
        ? await getInvoiceOrderRequestDetail(input.id)
        : await getInvoiceRequestDetail(input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "开票申请不存在" });
      const lines = method === "meituan" ? await getMeituanLines(input.id, detail.status) : null;
      return { ...detail, meituanSnapshot: lines && detail.status === "pending_confirmation" ? snapshotToken(lines) : undefined, meituanLines: detail.status === "invoice_success" && lines
        ? lines.filter(line => !line.excluded && !line.reason) : lines };
    }),

  confirmFlow: authedQuery
    .input(z.object({
      requestId: z.number().int().positive(),
      bankFlowId: z.number().int().positive(),
      supplement: supplementInput.optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      try {
        if (await getInvoiceRequestMethod(input.requestId) !== "bank_flow") {
          throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不能确认银行流水");
        }
        const confirmed = await confirmInvoiceCandidate(
          input.requestId,
          input.bankFlowId,
          Number(ctx.user.id),
          input.supplement,
        );
        wakeInvoiceMatchWorker();
        return confirmed;
      } catch (error) {
        businessError(error);
      }
    }),

  submitBytedance: authedQuery.input(z.object({ requestId: z.number().int().positive(), snapshot: z.string().length(64) })).mutation(async ({ input, ctx }) => {
    const actor = Number(ctx.user.id);
    try {
      await refreshBytedanceCandidates(input.requestId, actor);
      await confirmInvoiceOrderCandidates(input.requestId, { bytedanceSnapshot: input.snapshot }, actor);
    } catch (error) {
      if (error instanceof InvoiceOrderConflictError && ["ORDER_ALREADY_CLAIMED", "ORDER_NOT_ELIGIBLE"].includes(error.code)) {
        await retryInvoiceOrderMatch(input.requestId, actor, "refreshBytedance");
        wakeInvoiceOrderLookupWorker();
        throw new TRPCError({ code: "CONFLICT", message: "订单状态已变化，正在重新查询，请核对更新后的明细再送审。" });
      }
      businessError(error);
    }
    return { success: true };
  }),

  confirmOrders: authedQuery
    .input(confirmOrderInput)
    .mutation(async ({ input, ctx }) => {
      try {
        if (await getInvoiceRequestMethod(input.requestId) !== "order") {
          throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "该申请不是订单开票申请");
        }
        return await confirmInvoiceOrderCandidates(
          input.requestId,
          input.selections,
          Number(ctx.user.id),
        );
      } catch (error) {
        businessError(error);
      }
    }),

  retryMatch: authedQuery
    .input(z.object({ requestId: z.number().int().positive(), restartBytedance: z.boolean().optional() }))
    .mutation(async ({ input, ctx }) => {
      try {
        if (input.restartBytedance) {
          await retryInvoiceOrderMatch(input.requestId, Number(ctx.user.id), "restartBytedance");
          wakeInvoiceOrderLookupWorker();
          return { success: true };
        }
        const method = await getInvoiceRequestMethod(input.requestId);
        if (method === "meituan") {
          await retryMeituanLookup(input.requestId, Number(ctx.user.id));
        } else if (method === "order" || method === "bytedance" || method === "gongyi_baobei") {
          await retryInvoiceOrderMatch(input.requestId, Number(ctx.user.id));
          wakeInvoiceOrderLookupWorker();
        } else {
          await retryInvoiceMatch(input.requestId, Number(ctx.user.id));
          wakeInvoiceMatchWorker();
        }
        return { success: true };
      } catch (error) {
        businessError(error);
      }
    }),

  recheckRecognition: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      try {
        if (await getInvoiceRequestMethod(input.requestId) !== "bank_flow") {
          throw new InvoiceOrderConflictError("REQUEST_STATE_CHANGED", "订单开票申请不使用认账复查");
        }
        await recheckInvoiceRecognition(input.requestId, Number(ctx.user.id));
        wakeInvoiceMatchWorker();
        return { success: true };
      } catch (error) {
        businessError(error);
      }
    }),

  cancelRequest: authedQuery
    .input(z.object({ requestId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      try {
        const method = await getInvoiceRequestMethod(input.requestId);
        if (method === "meituan") throw new TRPCError({ code: "CONFLICT", message: "请使用美团开票页面" });
        return method === "order" || method === "bytedance" || method === "gongyi_baobei"
          ? await cancelInvoiceOrderRequest(input.requestId, Number(ctx.user.id))
          : await cancelInvoiceRequest(input.requestId, Number(ctx.user.id));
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
        const method = await getInvoiceRequestMethod(input.requestId);
        if (method === "meituan") throw new TRPCError({ code: "CONFLICT", message: "请使用美团开票页面" });
        return method === "order" || method === "bytedance" || method === "gongyi_baobei"
          ? await rejectInvoiceOrderReview(input.requestId, Number(ctx.user.id))
          : await rejectInvoiceReview(input.requestId, Number(ctx.user.id));
      } catch (error) {
        businessError(error);
      }
    }),

  markIssued: authedQuery
    .input(z.object({
      requestId: z.number().int().positive(),
      platformAllocations: z.array(z.object({
        platformId: z.string().trim().min(1).max(20),
        amount: z.number().positive().max(9999999999999999),
      })).max(100).default([]),
    }))
    .mutation(async ({ input, ctx }) => {
      if (ctx.user.role !== "finance" && ctx.user.role !== "admin") {
        throw new TRPCError({ code: "FORBIDDEN", message: "只有财务人员或管理员可以确认开票" });
      }
      try {
        const method = await getInvoiceRequestMethod(input.requestId);
        if (method === "meituan") throw new TRPCError({ code: "CONFLICT", message: "请使用美团开票页面" });
        return method === "order" || method === "bytedance" || method === "gongyi_baobei"
          ? await markInvoiceOrderIssued(
            input.requestId,
            Number(ctx.user.id),
            ctx.user.username,
            input.platformAllocations,
          )
          : await markInvoiceIssued(
            input.requestId,
            Number(ctx.user.id),
            ctx.user.username,
            input.platformAllocations,
          );
      } catch (error) {
        businessError(error);
      }
    }),
});
