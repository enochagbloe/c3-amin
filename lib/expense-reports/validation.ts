import { z } from "zod";
export const allocationColumns = [
  { key: "CHURCH_GENERAL", label: "CHURCH GENERAL" },
  { key: "DREAM_OFFERING", label: "DREAM OFFERING" },
  { key: "OFFERING_BEFORE_BANK", label: "TAKEN FROM OFFERING B4 BANK" },
  { key: "BANK_CHEQUE_DEPOSIT", label: "BANK CHEQUE / DEPOSIT" },
  { key: "MOMO_EXPRESSPAY", label: "MOMO PAYMENT (GHC) / EXPRESSPAY" },
] as const;
export type Allocations = Record<
  (typeof allocationColumns)[number]["key"],
  string
>;
const money = z
  .string()
  .trim()
  .max(16)
  .regex(
    /^\d{1,12}(?:\.\d{1,2})?$/,
    "Enter an amount with up to two decimal places",
  );
export const paymentReportSchema = z
  .object({
    pcv: z.string().trim().max(100).default(""),
    code: z.string().trim().max(100).default(""),
    comments: z.string().trim().max(2000).default(""),
    allocations: z
      .object({
        CHURCH_GENERAL: money,
        DREAM_OFFERING: money,
        OFFERING_BEFORE_BANK: money,
        BANK_CHEQUE_DEPOSIT: money,
        MOMO_EXPRESSPAY: money,
      })
      .strict(),
  })
  .strict();
export type PaymentReportInput = z.infer<typeof paymentReportSchema>;
export function cents(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
}
export function allocationsMatch(input: PaymentReportInput, amount: string) {
  return (
    allocationColumns.reduce(
      (sum, c) => sum + cents(input.allocations[c.key]),
      BigInt(0),
    ) === cents(amount)
  );
}
export function emptyPaymentReport(): PaymentReportInput {
  return {
    pcv: "",
    code: "",
    comments: "",
    allocations: {
      CHURCH_GENERAL: "0",
      DREAM_OFFERING: "0",
      OFFERING_BEFORE_BANK: "0",
      BANK_CHEQUE_DEPOSIT: "0",
      MOMO_EXPRESSPAY: "0",
    },
  };
}
export const dateValue = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "Enter a valid date",
  );
export const reportQuerySchema = z
  .object({
    from: dateValue,
    to: dateValue,
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .default("GHS"),
  })
  .strict()
  .refine(
    (v) =>
      v.to >= v.from && Date.parse(v.to) - Date.parse(v.from) <= 366 * 86400000,
    "Choose a valid date range of up to one year",
  );
