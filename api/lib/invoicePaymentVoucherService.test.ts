import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import {
  PAYMENT_VOUCHER_MAX_INPUT_BYTES,
  PAYMENT_VOUCHER_MAX_OUTPUT_BYTES,
  PaymentVoucherError,
  processPaymentVoucher,
} from "./invoicePaymentVoucherImage.ts";

test("支付凭证压缩为最长边1200且不超过600KB的WebP", async () => {
  const width = 1200;
  const height = 1200;
  const source = await sharp(randomBytes(width * height * 3), {
    raw: { width, height, channels: 3 },
  }).png().toBuffer();

  const result = await processPaymentVoucher(source);
  const metadata = await sharp(result.buffer).metadata();

  assert.equal(result.mimeType, "image/webp");
  assert.equal(metadata.format, "webp");
  assert.ok(Math.max(result.pixelWidth, result.pixelHeight) <= 1200);
  assert.ok(result.sizeBytes <= PAYMENT_VOUCHER_MAX_OUTPUT_BYTES);
  assert.match(result.contentSha256, /^[a-f0-9]{64}$/);
  assert.match(result.storageKey, /^[a-f0-9]{2}\/[a-f0-9]{2}\/[a-f0-9]{64}\.webp$/);
});

test("支付凭证拒绝SVG和不可读取内容", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
  await assert.rejects(
    () => processPaymentVoucher(svg),
    (error: unknown) => error instanceof PaymentVoucherError
      && error.code === "UNSUPPORTED_IMAGE_FORMAT",
  );
  await assert.rejects(
    () => processPaymentVoucher(Buffer.from("not-an-image")),
    (error: unknown) => error instanceof PaymentVoucherError
      && error.code === "INVALID_IMAGE",
  );
});

test("支付凭证在解码前拒绝超过10MB的输入", async () => {
  await assert.rejects(
    () => processPaymentVoucher(Buffer.alloc(PAYMENT_VOUCHER_MAX_INPUT_BYTES + 1)),
    (error: unknown) => error instanceof PaymentVoucherError
      && error.code === "INPUT_TOO_LARGE",
  );
});
