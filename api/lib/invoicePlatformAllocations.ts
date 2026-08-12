import type { RowDataPacket } from "mysql2";
import type { Connection } from "mysql2/promise";
import { formatCents, toCents } from "./invoiceAmounts.ts";

export type InvoicePlatformOption = {
  platformId: string;
  name: string;
};

export type InvoicePlatformAllocationInput = {
  platformId: string;
  amount: number;
};

export type NormalizedInvoicePlatformAllocation = InvoicePlatformOption & {
  amount: string;
};

type PlatformProjectRow = RowDataPacket & {
  projectCode: string;
  platformId: string;
  platformName: string;
};

export class InvoicePlatformAllocationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvoicePlatformAllocationValidationError";
  }
}

export function extractPlatformProjectCode(value: string | null | undefined) {
  const text = String(value || "").trim();
  if (!text) return null;
  const projectPart = text.split(/\s+\/\s+/).at(-1) || text;
  return projectPart.match(/^(PP\d{7})(?:[_-]|$)/i)?.[1]?.toUpperCase() || null;
}

export async function resolveFundraisingPlatformOptions(
  connection: Connection,
  displayValues: Array<string | null | undefined>,
) {
  const projectCodes = Array.from(new Set(
    displayValues
      .map(extractPlatformProjectCode)
      .filter((value): value is string => Boolean(value)),
  ));
  if (projectCodes.length === 0) return [];

  const placeholders = projectCodes.map(() => "?").join(", ");
  const [rows] = await connection.query<PlatformProjectRow[]>(
    `SELECT
       project.code AS projectCode,
       platform.platform_id AS platformId,
       platform.name AS platformName
     FROM projects project
     INNER JOIN fundraising_platforms platform
       ON platform.platform_id = project.platform_id
     WHERE project.level = 3
       AND project.code IN (${placeholders})
     ORDER BY platform.platform_id, project.code`,
    projectCodes,
  );

  const platformsByProjectCode = new Map<string, Map<string, InvoicePlatformOption>>();
  for (const row of rows) {
    const projectCode = String(row.projectCode || "").toUpperCase();
    const options = platformsByProjectCode.get(projectCode) || new Map<string, InvoicePlatformOption>();
    options.set(row.platformId, { platformId: row.platformId, name: row.platformName });
    platformsByProjectCode.set(projectCode, options);
  }

  const options = new Map<string, InvoicePlatformOption>();
  for (const projectCode of projectCodes) {
    const projectPlatforms = platformsByProjectCode.get(projectCode);
    if (!projectPlatforms || projectPlatforms.size !== 1) continue;
    const option = Array.from(projectPlatforms.values())[0];
    options.set(option.platformId, option);
  }
  return Array.from(options.values()).sort((left, right) => left.platformId.localeCompare(right.platformId));
}

export function normalizeInvoicePlatformAllocations(
  options: InvoicePlatformOption[],
  submitted: InvoicePlatformAllocationInput[],
  invoiceAmount: string | number,
): NormalizedInvoicePlatformAllocation[] {
  const invoiceCents = toCents(invoiceAmount);
  if (invoiceCents <= 0) {
    throw new InvoicePlatformAllocationValidationError("开票金额必须大于0");
  }

  if (options.length === 0) {
    if (submitted.length > 0) {
      throw new InvoicePlatformAllocationValidationError("本次开票没有可归属的公益平台");
    }
    return [];
  }

  if (options.length === 1 && submitted.length === 0) {
    return [{ ...options[0], amount: formatCents(invoiceCents) }];
  }

  if (submitted.length === 0) {
    throw new InvoicePlatformAllocationValidationError("请选择公益平台并填写归属金额");
  }

  const optionById = new Map(options.map((option) => [option.platformId, option] as const));
  const seen = new Set<string>();
  const normalized: NormalizedInvoicePlatformAllocation[] = [];
  let totalCents = 0;
  for (const allocation of submitted) {
    const option = optionById.get(allocation.platformId);
    if (!option) {
      throw new InvoicePlatformAllocationValidationError(`公益平台 ${allocation.platformId} 不属于本次开票`);
    }
    if (seen.has(allocation.platformId)) {
      throw new InvoicePlatformAllocationValidationError(`公益平台 ${option.name} 重复提交`);
    }
    const amountCents = toCents(allocation.amount);
    if (amountCents <= 0) {
      throw new InvoicePlatformAllocationValidationError(`公益平台 ${option.name} 的归属金额必须大于0`);
    }
    seen.add(allocation.platformId);
    totalCents += amountCents;
    normalized.push({ ...option, amount: formatCents(amountCents) });
  }

  if (totalCents !== invoiceCents) {
    throw new InvoicePlatformAllocationValidationError(
      `公益平台归属金额合计必须等于本次开票金额 ¥${formatCents(invoiceCents)}`,
    );
  }
  return normalized;
}

export async function saveInvoicePlatformAllocations(
  connection: Connection,
  requestId: number,
  allocations: NormalizedInvoicePlatformAllocation[],
) {
  if (allocations.length === 0) return;
  const placeholders = allocations.map(() => "(?, ?, ?, ?)").join(", ");
  const values = allocations.flatMap((allocation) => [
    requestId,
    allocation.platformId,
    allocation.name,
    allocation.amount,
  ]);
  await connection.execute(
    `INSERT INTO invoice_platform_allocations
       (request_id, platform_id, platform_name_snapshot, invoiced_amount)
     VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE
       platform_name_snapshot = VALUES(platform_name_snapshot),
       invoiced_amount = VALUES(invoiced_amount)`,
    values,
  );
}
