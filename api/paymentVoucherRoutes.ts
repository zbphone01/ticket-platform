import type { HttpBindings } from "@hono/node-server";
import { bodyLimit } from "hono/body-limit";
import type { Hono } from "hono";
import { createContext } from "./context";
import {
  PAYMENT_VOUCHER_MAX_INPUT_BYTES,
  PaymentVoucherError,
  readPaymentVoucher,
  savePaymentVoucher,
} from "./lib/invoicePaymentVoucherService";

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

function parseRequestId(value: string) {
  const requestId = Number(value);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) {
    throw new PaymentVoucherError("开票申请编号无效", 404, "INVALID_REQUEST_ID");
  }
  return requestId;
}

function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).origin !== new URL(request.url).origin) {
    throw new PaymentVoucherError("不允许跨站上传支付凭证", 403, "CROSS_SITE_UPLOAD");
  }
  if (request.headers.get("x-requested-with") !== "XMLHttpRequest") {
    throw new PaymentVoucherError("上传请求缺少安全标识", 403, "MISSING_REQUEST_MARKER");
  }
}

function errorResponse(error: unknown) {
  if (error instanceof PaymentVoucherError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.status },
    );
  }
  console.error("支付凭证接口失败", error);
  return Response.json({ error: "支付凭证处理失败", code: "INTERNAL_ERROR" }, { status: 500 });
}

export function registerPaymentVoucherRoutes(app: Hono<{ Bindings: HttpBindings }>) {
  app.post(
    "/api/invoices/:id/payment-voucher",
    bodyLimit({
      maxSize: PAYMENT_VOUCHER_MAX_INPUT_BYTES + MULTIPART_OVERHEAD_BYTES,
      onError: (context) => context.json(
        { error: "支付凭证原图不能超过10MB", code: "INPUT_TOO_LARGE" },
        413,
      ),
    }),
    async (context) => {
      try {
        assertSameOrigin(context.req.raw);
        const auth = await createContext({ req: context.req.raw, resHeaders: new Headers() });
        if (!auth.user) throw new PaymentVoucherError("请先登录", 401, "UNAUTHENTICATED");
        const requestId = parseRequestId(context.req.param("id"));
        const formData = await context.req.formData();
        const image = formData.get("file");
        if (!(image instanceof File)) {
          throw new PaymentVoucherError("请选择支付凭证图片", 422, "FILE_REQUIRED");
        }
        if (image.size > PAYMENT_VOUCHER_MAX_INPUT_BYTES) {
          throw new PaymentVoucherError("支付凭证原图不能超过10MB", 413, "INPUT_TOO_LARGE");
        }
        const result = await savePaymentVoucher({
          requestId,
          uploaderId: Number(auth.user.id),
          image: Buffer.from(await image.arrayBuffer()),
        });
        return context.json(result, 201);
      } catch (error) {
        return errorResponse(error);
      }
    },
  );

  app.get("/api/invoices/:id/payment-voucher", async (context) => {
    try {
      const auth = await createContext({ req: context.req.raw, resHeaders: new Headers() });
      if (!auth.user) throw new PaymentVoucherError("请先登录", 401, "UNAUTHENTICATED");
      const requestId = parseRequestId(context.req.param("id"));
      const result = await readPaymentVoucher({ requestId, user: auth.user });
      return new Response(new Uint8Array(result.buffer), {
        status: 200,
        headers: {
          "Cache-Control": "private, max-age=3600",
          "Content-Disposition": `inline; filename="payment-voucher-${requestId}.webp"`,
          "Content-Length": String(result.buffer.length),
          "Content-Type": "image/webp",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      return errorResponse(error);
    }
  });
}
