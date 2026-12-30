import { z } from "zod";
export const budgetMoneySchema = z
  .string()
  .regex(
    /^\d{1,12}(?:\.\d{1,2})?$/,
    "Enter a positive amount with up to two decimal places",
  )
  .refine((v) => Number(v) > 0, "Amount must be greater than zero");
export const budgetItemSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().trim().min(3).max(150),
    description: z.string().trim().min(3).max(2000),
    amount: budgetMoneySchema,
  })
  .strict();
export type BudgetItem = z.infer<typeof budgetItemSchema>;
export function amountCents(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}
export function itemTotal(items: BudgetItem[]) {
  const total = items.reduce(
    (sum, item) => sum + amountCents(item.amount),
    BigInt(0),
  );
  return `${total / BigInt(100)}.${(total % BigInt(100)).toString().padStart(2, "0")}`;
}
export function readBudgetItems(value: unknown): BudgetItem[] {
  const parsed = z.array(budgetItemSchema).min(1).max(50).safeParse(value);
  return parsed.success ? parsed.data : [];
}
export function budgetPurpose(
  description: string,
  items: unknown,
  currency: string,
) {
  const rows = readBudgetItems(items);
  return rows.length
    ? `${description}\n${rows.map((item) => `${item.title}: ${item.description} (${currency} ${item.amount})`).join("\n")}`
    : description;
}
