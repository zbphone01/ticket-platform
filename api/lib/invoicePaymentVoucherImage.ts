import { createHash } from "node:crypto";
import sharp, { type Metadata } from "sharp";

export const PAYMENT_VOUCHER_MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const PAYMENT_VOUCHER_MAX_OUTPUT_BYTES = 600 * 1024;
export const PAYMENT_VOUCHER_MAX_EDGE = 1200;
const PAYMENT_VOUCHER_MAX_INPUT_PIXELS = 40_000_000;
const ACCEPTED_INPUT_FORMATS = new Set(["jpeg", "png", "webp"]);

sharp.cache({ files: 0, memory: 32, items: 8 });
sharp.concurrency(1);

export type ProcessedPaymentVoucher = {
  buffer: Buffer;
  contentSha256: string;
  storageKey: string;
  mimeType: "image/webp";
  sizeBytes: number;
  pixelWidth: number;
  pixelHeight: number;
};

export class PaymentVoucherError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 500;
  readonly code: string;

  constructor(
    message: string,
    status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 500,
    code: string,
  ) {
    super(message);
    this.name = "PaymentVoucherError";
    this.status = status;
    this.code = code;
  }
}

let processingQueue = Promise.resolve();

async function serializeImageProcessing<T>(work: () => Promise<T>): Promise<T> {
  const previous = processingQueue;
  let release!: () => void;
  processingQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await work();
  } finally {
    release();
  }
}

function createStorageKey(contentSha256: string) {
  return `${contentSha256.slice(0, 2)}/${contentSha256.slice(2, 4)}/${contentSha256}.webp`;
}

async function encodeWebp(input: Buffer, width: number, quality: number) {
  return sharp(input, {
    animated: false,
    failOn: "error",
    limitInputPixels: PAYMENT_VOUCHER_MAX_INPUT_PIXELS,
  })
    .rotate()
    .resize({
      width,
      height: width,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality, effort: 5, smartSubsample: true })
    .toBuffer({ resolveWithObject: true });
}

export async function processPaymentVoucher(input: Buffer): Promise<ProcessedPaymentVoucher> {
  if (input.length === 0) {
    throw new PaymentVoucherError("支付凭证图片为空", 422, "EMPTY_IMAGE");
  }
  if (input.length > PAYMENT_VOUCHER_MAX_INPUT_BYTES) {
    throw new PaymentVoucherError("支付凭证原图不能超过10MB", 413, "INPUT_TOO_LARGE");
  }

  return serializeImageProcessing(async () => {
    let metadata: Metadata;
    try {
      metadata = await sharp(input, {
        animated: false,
        failOn: "error",
        limitInputPixels: PAYMENT_VOUCHER_MAX_INPUT_PIXELS,
      }).metadata();
    } catch {
      throw new PaymentVoucherError("支付凭证不是可读取的图片", 422, "INVALID_IMAGE");
    }

    if (!metadata.format || !ACCEPTED_INPUT_FORMATS.has(metadata.format)) {
      throw new PaymentVoucherError("支付凭证仅支持JPG、PNG或WebP图片", 422, "UNSUPPORTED_IMAGE_FORMAT");
    }
    if ((metadata.pages ?? 1) > 1) {
      throw new PaymentVoucherError("支付凭证不支持动图", 422, "ANIMATED_IMAGE_NOT_ALLOWED");
    }

    const attempts = [
      { width: PAYMENT_VOUCHER_MAX_EDGE, quality: 78 },
      { width: PAYMENT_VOUCHER_MAX_EDGE, quality: 70 },
      { width: PAYMENT_VOUCHER_MAX_EDGE, quality: 62 },
      { width: PAYMENT_VOUCHER_MAX_EDGE, quality: 54 },
      { width: 1080, quality: 52 },
      { width: 960, quality: 50 },
      { width: 800, quality: 48 },
    ];

    for (const attempt of attempts) {
      const encoded = await encodeWebp(input, attempt.width, attempt.quality);
      if (encoded.data.length > PAYMENT_VOUCHER_MAX_OUTPUT_BYTES) continue;
      const contentSha256 = createHash("sha256").update(encoded.data).digest("hex");
      return {
        buffer: encoded.data,
        contentSha256,
        storageKey: createStorageKey(contentSha256),
        mimeType: "image/webp",
        sizeBytes: encoded.data.length,
        pixelWidth: encoded.info.width,
        pixelHeight: encoded.info.height,
      };
    }

    throw new PaymentVoucherError(
      "支付凭证内容过于复杂，压缩后仍超过600KB，请裁剪后重试",
      422,
      "OUTPUT_TOO_LARGE",
    );
  });
}
