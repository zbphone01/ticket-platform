import { z } from "zod";
import {
  getBankDonationSummary,
  getDashboardMetrics,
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
  bankDonationSummary: authedQuery
    .input(z.object({
      year: z.number().int().min(2000).max(2100),
    }))
    .query(({ input }) => getBankDonationSummary(input.year)),
});
