import { z } from "zod";

import {
  budgetItemSchema,
  budgetMoneySchema,
  itemTotal,
  amountCents,
  budgetPurpose,
} from "./items";
const requestFields = {
  title: z.string().trim().min(3).max(150),
  description: z.string().trim().min(10).max(5000),
  currency: z.enum(["USD", "GHS", "GBP", "EUR"]),
  neededBy: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine(
      (value) =>
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value,
      "Enter a valid date",
    )
    .optional(),
};
const requestItems = z
  .array(budgetItemSchema)
  .min(1, "Add at least one budget item")
  .max(50, "A request can contain up to 50 items")
  .refine((items) => {
    const ids = items.flatMap((item) => (item.id ? [item.id] : []));
    return new Set(ids).size === ids.length;
  }, "Each item must have a unique ID");
export const requestSchema = z
  .object({
    ...requestFields,
    items: requestItems.optional(),
    amount: budgetMoneySchema.optional(),
  })
  .strip()
  .superRefine((data, ctx) => {
    if (!data.items) {
      if (!data.amount)
        ctx.addIssue({
          code: "custom",
          path: ["amount"],
          message: "Enter an amount or add budget items",
        });
      return;
    }
    const total = itemTotal(data.items);
    if (
      budgetPurpose(data.description, data.items, data.currency).length > 30000
    )
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message:
          "Shorten the combined item purposes so the list fits in the Excel report",
      });
    if (amountCents(total) > BigInt("99999999999999"))
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "The total exceeds the maximum budget amount",
      });
    if (data.amount && amountCents(data.amount) !== amountCents(total))
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "The requested total must equal the sum of its items",
      });
  })
  .transform((data) => ({
    ...data,
    amount: data.items ? itemTotal(data.items) : data.amount!,
  }));

export const approvalSettingsSchema = z
  .object({
    reviewerId: z.string().uuid(),
    pastorId: z.string().uuid().nullable().optional(),
    twoStageApproval: z.boolean().optional(),
    cashOfficerId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const decisionSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    revision: z.number().int().min(1).optional(),
    comment: z.string().trim().max(2000).default(""),
  })
  .refine((data) => data.decision !== "REJECTED" || data.comment.length > 0, {
    message: "Please explain why this request is being rejected",
    path: ["comment"],
  });

export const listSchema = z.object({
  scope: z.enum(["mine", "inbox", "all", "payments"]).default("mine"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
