import { z } from "zod";
import {
  getBankDonationSummary,
  getDashboardMetrics,
  getMeituanMerchantSummary,
  getMeituanMerchantChanges,
  getPublicPlatformSummary,
} from "./lib/dashboardService";
import { authedQuery, createRouter } from "./middleware";

export const dashboardRouter = createRouter({
  summaryMetrics: authedQuery
    .input(z.object({
      year: z.number().int().min(2000).max(2100),
    }))
    .query(({ input }) => getDashboardMetrics(input.year)),
  publicPlatformSummary: authedQuery
    .input(z.object({
      year: z.number().int().min(2000).max(2100),
    }))
    .query(({ input }) => getPublicPlatformSummary(input.year)),
  meituanMerchantChanges: authedQuery
    .input(z.object({
      year: z.number().int().min(2000).max(2100),
      merchantId: z.string().min(1).max(255),
      page: z.number().int().positive().max(2147483647),
    }))
    .query(({ input }) => getMeituanMerchantChanges(input)),
  meituanMerchantSummary: authedQuery
    .input(z.object({ year: z.number().int().min(2000).max(2100), search: z.string().trim().max(255), page: z.number().int().positive().max(2147483647),
      sort: z.object({ field: z.enum(["income", "invoicedAmount"]), direction: z.enum(["asc", "desc"]) }).optional(),
    }))
    .query(({ input }) => getMeituanMerchantSummary(input)),
  bankDonationSummary: authedQuery
    .input(z.object({
      year: z.number().int().min(2000).max(2100),
    }))
    .query(({ input }) => getBankDonationSummary(input.year)),
});
