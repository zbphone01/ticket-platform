import { z } from "zod";
import {
  getTicketInformationSettings,
  updateTicketInformationSettings,
} from "./lib/ticketSettings";
import { requireSystemSettingsAdmin } from "./lib/settingsAuthorization";
import { authedQuery, createRouter } from "./middleware";

const adminQuery = authedQuery.use(({ ctx, next }) => {
  requireSystemSettingsAdmin(ctx.user.role);
  return next({ ctx });
});

export const settingsRouter = createRouter({
  ticketInformation: adminQuery.query(() => getTicketInformationSettings()),

  updateTicketInformation: adminQuery
    .input(z.object({
      autoFillProjectInfo: z.boolean(),
      autoFillDonationDate: z.boolean(),
      ticketCode: z.string().trim().max(50, "票据代码不能超过50个字符"),
      reviewerMode: z.enum(["review_account", "custom"]),
      customReviewer: z.string().trim().max(100, "自定义复核人不能超过100个字符"),
      payee: z.string().trim().max(100, "收款人不能超过100个字符"),
    }).superRefine((settings, ctx) => {
      if (settings.reviewerMode === "custom" && !settings.customReviewer) {
        ctx.addIssue({
          code: "custom",
          path: ["customReviewer"],
          message: "选择自定义时必须填写复核人",
        });
      }
    }))
    .mutation(({ input, ctx }) => updateTicketInformationSettings(
      input,
      Number(ctx.user.id),
    )),
});
