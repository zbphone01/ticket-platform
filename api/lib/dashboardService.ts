import { LIST_PAGE_SIZE } from "../../src/lib/listPagination";
import type { RowDataPacket } from "mysql2";
import { createMysqlConnection } from "../queries/connection";
import {
  getShanghaiYearBounds,
  getShanghaiYearDateBounds,
  DASHBOARD_METRICS_SQL,
} from "./dashboardMetrics.ts";
import {
  BANK_DONATION_SUMMARY_SQL,
  BANK_DONATION_UNMAPPED_SQL,
} from "./dashboardBankDonations.ts";
import {
  PUBLIC_PLATFORM_SUMMARY_SQL,
  PUBLIC_PLATFORM_TOTAL_INVOICE_COUNT_SQL,
  PUBLIC_PLATFORM_UNMAPPED_INCOME_SQL,
} from "./dashboardPublicPlatforms.ts";
import { toCents } from "./invoiceAmounts.ts";

type InvoiceCountRow = RowDataPacket & {
  issuedCount: number | string;
  redFlushedCount: number | string;
  pendingReviewCount: number | string;
};

type PublicPlatformSummaryRow = RowDataPacket & {
  platformId: string;
  name: string;
  incomeAmount: number | string;
  resultCount: number | string;
  invoicedAmount: number | string;
  invoicedCount: number | string;
};

type PublicPlatformUnmappedRow = RowDataPacket & {
  resultCount: number | string;
  incomeAmount: number | string;
};

type PublicPlatformInvoiceCountRow = RowDataPacket & {
  invoicedCount: number | string;
};

type BankDonationSummaryRow = RowDataPacket & {
  bankName: string;
  incomeAmount: number | string;
  resultCount: number | string;
  invoicedAmount: number | string;
  invoicedCount: number | string;
};

type BankDonationUnmappedRow = RowDataPacket & {
  incomeResultCount: number | string;
  incomeAmount: number | string;
  invoicedAmount: number | string;
  invoicedCount: number | string;
};

export async function getDashboardMetrics(year: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.query("SET time_zone = '+08:00'");
    const { start, end } = getShanghaiYearBounds(year);
    const [rows] = await connection.query<InvoiceCountRow[]>(
      DASHBOARD_METRICS_SQL,
      [start, end, start, end],
    );
    return {
      year,
      issuedCount: Number(rows[0]?.issuedCount ?? 0),
      redFlushedCount: Number(rows[0]?.redFlushedCount ?? 0),
      pendingReviewCount: Number(rows[0]?.pendingReviewCount ?? 0),
    };
  } finally {
    await connection.end();
  }
}

export async function getPublicPlatformSummary(year: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.query("SET time_zone = '+08:00'");
    const { start, end } = getShanghaiYearBounds(year);
    const [rows, unmappedRows, totalInvoiceCountRows] = await Promise.all([
      connection.query<PublicPlatformSummaryRow[]>(
        PUBLIC_PLATFORM_SUMMARY_SQL,
        [start, end, start, end],
      ).then(([result]) => result),
      connection.query<PublicPlatformUnmappedRow[]>(
        PUBLIC_PLATFORM_UNMAPPED_INCOME_SQL,
        [start, end],
      ).then(([result]) => result),
      connection.query<PublicPlatformInvoiceCountRow[]>(
        PUBLIC_PLATFORM_TOTAL_INVOICE_COUNT_SQL,
        [start, end],
      ).then(([result]) => result),
    ]);
    const items = rows.map((row) => {
      const incomeCents = toCents(row.incomeAmount || 0);
      const invoicedCents = toCents(row.invoicedAmount || 0);
      return {
        platformId: row.platformId,
        name: row.name,
        incomeAmount: incomeCents / 100,
        invoicedAmount: invoicedCents / 100,
        invoicedCount: Number(row.invoicedCount || 0),
        availableAmount: (incomeCents - invoicedCents) / 100,
        resultCount: Number(row.resultCount || 0),
      };
    });
    const totalCents = items.reduce((result, item) => ({
      income: result.income + toCents(item.incomeAmount),
      invoiced: result.invoiced + toCents(item.invoicedAmount),
      available: result.available + toCents(item.availableAmount),
    }), { income: 0, invoiced: 0, available: 0 });
    return {
      year,
      items,
      totals: {
        incomeAmount: totalCents.income / 100,
        invoicedAmount: totalCents.invoiced / 100,
        availableAmount: totalCents.available / 100,
        invoicedCount: Number(totalInvoiceCountRows[0]?.invoicedCount || 0),
      },
      unmappedIncome: {
        resultCount: Number(unmappedRows[0]?.resultCount || 0),
        incomeAmount: Number(unmappedRows[0]?.incomeAmount || 0),
      },
    };
  } finally {
    await connection.end();
  }
}

type MeituanMerchantRow = RowDataPacket & {
  merchantId: string;
  merchantName: string | null;
  income: string;
  invoicedAmount: string;
};

export async function getMeituanMerchantSummary({ year, search, page, sort }: {
  year: number;
  search: string;
  page: number;
  sort?: { field: "income" | "invoicedAmount"; direction: "asc" | "desc" };
}) {
  const orderBy = sort
    ? `${sort.field === "income" ? "income" : "invoiced_amount"} ${sort.direction === "asc" ? "ASC" : "DESC"}, merchant_id`
    : "merchant_id";
  const connection = await createMysqlConnection();
  try {
    const filter = search
      ? "recognition_year = ? AND (LOCATE(?, merchant_id) > 0 OR LOCATE(?, merchant_name) > 0)"
      : "recognition_year = ?";
    const values = search ? [year, search, search] : [year];
    const [[count]] = await connection.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM meituan_invoice_summaries WHERE ${filter}`, values,
    );
    const [rows] = await connection.query<MeituanMerchantRow[]>(
      `SELECT merchant_id AS merchantId, merchant_name AS merchantName,
              income, invoiced_amount AS invoicedAmount
         FROM meituan_invoice_summaries
        WHERE ${filter}
        ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...values, LIST_PAGE_SIZE, (page - 1) * LIST_PAGE_SIZE],
    );
    const items = rows.map(({ merchantId, merchantName, income, invoicedAmount }) => ({
      merchantId, merchantName, income, invoicedAmount,
    }));
    return { items, total: Number(count.total) };
  } finally {
    await connection.end();
  }
}

export async function getBankDonationSummary(year: number) {
  const connection = await createMysqlConnection();
  try {
    await connection.query("SET time_zone = '+08:00'");
    const incomeBounds = getShanghaiYearDateBounds(year);
    const invoiceBounds = getShanghaiYearBounds(year);
    const parameters = [
      incomeBounds.start,
      incomeBounds.end,
      invoiceBounds.start,
      invoiceBounds.end,
    ];
    const [rows, unmappedRows] = await Promise.all([
      connection.query<BankDonationSummaryRow[]>(
        BANK_DONATION_SUMMARY_SQL,
        parameters,
      ).then(([result]) => result),
      connection.query<BankDonationUnmappedRow[]>(
        BANK_DONATION_UNMAPPED_SQL,
        parameters,
      ).then(([result]) => result),
    ]);
    const items = rows.map((row) => {
      const incomeCents = toCents(row.incomeAmount || 0);
      const invoicedCents = toCents(row.invoicedAmount || 0);
      return {
        bankName: row.bankName,
        incomeAmount: incomeCents / 100,
        invoicedAmount: invoicedCents / 100,
        invoicedCount: Number(row.invoicedCount || 0),
        availableAmount: (incomeCents - invoicedCents) / 100,
        resultCount: Number(row.resultCount || 0),
      };
    });
    const totalCents = items.reduce((result, item) => ({
      income: result.income + toCents(item.incomeAmount),
      invoiced: result.invoiced + toCents(item.invoicedAmount),
      available: result.available + toCents(item.availableAmount),
      invoicedCount: result.invoicedCount + item.invoicedCount,
    }), { income: 0, invoiced: 0, available: 0, invoicedCount: 0 });
    const unmapped = unmappedRows[0];
    return {
      year,
      items,
      totals: {
        incomeAmount: totalCents.income / 100,
        invoicedAmount: totalCents.invoiced / 100,
        availableAmount: totalCents.available / 100,
        invoicedCount: totalCents.invoicedCount,
      },
      unmapped: {
        incomeResultCount: Number(unmapped?.incomeResultCount || 0),
        incomeAmount: toCents(unmapped?.incomeAmount || 0) / 100,
        invoicedCount: Number(unmapped?.invoicedCount || 0),
        invoicedAmount: toCents(unmapped?.invoicedAmount || 0) / 100,
      },
    };
  } finally {
    await connection.end();
  }
}

type MerchantChange = RowDataPacket & {
  id: string;
  detailId: string;
  ncProjectName: string | null;
  bankArrivalDate: string | null;
  amount: string;
  kind: "recognize" | "reverse";
};

export async function getMeituanMerchantChanges(input: { year: number; merchantId: string; page: number }) {
  const connection = await createMysqlConnection();
  try {
    const filter = "c.recognition_year = ? AND c.merchant_id = ?";
    const values = [input.year, input.merchantId];
    const [[count]] = await connection.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM meituan_invoice_income_changes c WHERE ${filter}`, values,
    );
    const [rows] = await connection.query<MerchantChange[]>(
      `SELECT CAST(c.id AS CHAR) AS id, CAST(c.bill_detail_id AS CHAR) AS detailId,
              NULLIF(TRIM(m.entry_time), '') AS bankArrivalDate,
              NULLIF(TRIM(m.income_project), '') AS ncProjectName,
              c.income_delta AS amount, c.change_type AS kind
         FROM meituan_invoice_income_changes c
         LEFT JOIN match_results m ON m.id = c.match_result_id
        WHERE ${filter}
        ORDER BY c.id DESC LIMIT ? OFFSET ?`,
      [...values, LIST_PAGE_SIZE, (input.page - 1) * LIST_PAGE_SIZE],
    );
    return {
      total: Number(count.total),
      items: rows.map(({ id, bankArrivalDate, detailId, ncProjectName, amount, kind }) => ({
        id, bankArrivalDate, detailId, ncProjectName, amount, kind,
      })),
    };
  } finally {
    await connection.end();
  }
}
