import { paymentReportSchema } from "@/lib/expense-reports/validation";
import { savePaymentReport } from "@/lib/expense-reports/payment-details";
import { createHash, randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { z } from "zod";
import type { RequestContext } from "@/lib/budget-requests/access";
import { RequestError, NotFoundError } from "@/lib/http.error";
import { emailConfiguration } from "@/lib/invitations/email-settings";
import { assertCashOfficer } from "./access";
import { notifyCashOfficer } from "./notifications";
import {
  notifyOrganization,
  organizationOwners,
} from "@/lib/budget-requests/notifications";
const options = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 10000,
  timeout: 30000,
};
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function sendReceiptConfirmation(
  context: RequestContext,
  id: string,
) {
  const token = randomBytes(32).toString("base64url"),
    tokenHash = hash(token);
  const application = await prisma.$transaction(async (tx) => {
    const org = await assertCashOfficer(tx, context);
    const r = await tx.externalBudgetApplication.findFirst({
      where: {
        id,
        organizationId: context.organizationId,
        status: "APPROVED",
        cashStatus: "AWAITING_RECEIPT",
      },
    });
    if (!r)
      throw new RequestError(
        409,
        "Cash must be handed over before requesting receipt confirmation",
      );
    if (
      r.receiptLastSentAt &&
      Date.now() - r.receiptLastSentAt.getTime() < 60000
    )
      throw new RequestError(
        429,
        "Wait one minute before sending another confirmation email",
      );
    await tx.externalBudgetApplication.update({
      where: { id },
      data: {
        receiptTokenHash: tokenHash,
        receiptExpiresAt: new Date(Date.now() + 30 * 86400000),
        receiptLastSentAt: new Date(),
        receiptEmailStatus: "SENDING",
      },
    });
    return { ...r, organizationName: org.name };
  }, options);
  let sent = false;
  try {
    const config = await emailConfiguration();
    if (!config || !process.env.AUTH_URL) throw new Error("Email unavailable");
    const url = new URL(
      `/cash-receipts/${token}`,
      process.env.AUTH_URL,
    ).toString();
    const amount = `${application.currency} ${application.amount.toFixed(2)}`;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `cash-receipt-${tokenHash}`,
      },
      body: JSON.stringify({
        from: `C3 Church <${config.fromEmail}>`,
        to: [application.email],
        subject: `Confirm your budget cash receipt — ${application.organizationName}`,
        text: `Hello ${application.name}, the cash officer recorded handing over ${amount}. Confirm only if you have actually received this money: ${url}
This private link expires in 30 days.`,
        html: `<p>Hello ${escape(application.name)},</p><p>The cash officer at ${escape(application.organizationName)} recorded handing over <strong>${escape(amount)}</strong>.</p><p>Confirm only if you have actually received this money.</p><p><a href="${escape(url)}">Confirm cash receipt</a></p><p>This private link expires in 30 days. Do not forward it.</p>`,
      }),
    });
    sent = response.ok && Boolean((await response.json()).id);
  } catch {
    sent = false;
  }
  await prisma.externalBudgetApplication.updateMany({
    where: { id, receiptTokenHash: tokenHash },
    data: { receiptEmailStatus: sent ? "SENT" : "FAILED" },
  });
  return { emailSent: sent };
}
export async function externalCashAction(
  context: RequestContext,
  id: string,
  input: unknown,
) {
  z.string().uuid().parse(id);
  const { action, report } = z
    .object({
      action: z.enum(["HAND_OVER", "SEND_CONFIRMATION"]),
      report: paymentReportSchema.optional(),
    })
    .strict()
    .parse(input);
  if (action === "HAND_OVER")
    await prisma.$transaction(async (tx) => {
      await assertCashOfficer(tx, context);
      if (report) {
        const source = await tx.externalBudgetApplication.findFirst({
          where: {
            id,
            organizationId: context.organizationId,
            status: "APPROVED",
            cashStatus: "WITH_REVIEWER",
          },
          select: { amount: true },
        });
        if (!source)
          throw new RequestError(409, "Record bank collection before handover");
        await savePaymentReport(
          tx,
          context,
          "external",
          id,
          source.amount.toFixed(2),
          report,
        );
      }

      const changed = await tx.externalBudgetApplication.updateMany({
        where: {
          id,
          organizationId: context.organizationId,
          status: "APPROVED",
          cashStatus: "WITH_REVIEWER",
        },
        data: { cashStatus: "AWAITING_RECEIPT", handedOverAt: new Date() },
      });
      if (changed.count !== 1)
        throw new RequestError(
          409,
          "Record bank collection first; handover can only be recorded once",
        );
      await tx.externalBudgetEvent.create({
        data: {
          applicationId: id,
          actorId: context.userId,
          actorName: context.name,
          action: "CASH_HANDED_OVER",
          comment:
            "Cash officer recorded handing the approved amount to the external recipient.",
        },
      });
      await notifyCashOfficer(
        tx,
        context.organizationId,
        context.userId,
        "External cash handover recorded",
        "The recipient must confirm actual receipt before an expense is recorded.",
      );
    }, options);
  return sendReceiptConfirmation(context, id);
}
async function recipient(tx: Prisma.TransactionClient, token: string) {
  z.string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .parse(token);
  const r = await tx.externalBudgetApplication.findUnique({
    where: { receiptTokenHash: hash(token) },
  });
  if (!r) throw new NotFoundError("Cash receipt link");
  if (!r.receiptExpiresAt || r.receiptExpiresAt.getTime() <= Date.now())
    throw new RequestError(
      410,
      "This confirmation link has expired. Ask the cash officer to resend it.",
    );
  if (
    r.status !== "APPROVED" ||
    !["AWAITING_RECEIPT", "RECEIVED"].includes(r.cashStatus)
  )
    throw new RequestError(409, "Cash receipt confirmation is not available");
  return r;
}
export async function receiptView(token: string) {
  return prisma.$transaction(async (tx) => {
    const r = await recipient(tx, token);
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: r.organizationId },
      select: { name: true },
    });
    return {
      organizationName: org.name,
      name: r.name,
      amount: r.amount,
      currency: r.currency,
      received: r.cashStatus === "RECEIVED",
    };
  });
}
export async function confirmExternalReceipt(token: string, input: unknown) {
  z.object({ confirmed: z.literal(true) })
    .strict()
    .parse(input);
  return prisma.$transaction(async (tx) => {
    const r = await recipient(tx, token);
    if (r.cashStatus === "RECEIVED") return { received: true };
    const changed = await tx.externalBudgetApplication.updateMany({
      where: {
        id: r.id,
        cashStatus: "AWAITING_RECEIPT",
        receiptTokenHash: hash(token),
      },
      data: { cashStatus: "RECEIVED", receiptConfirmedAt: new Date() },
    });
    if (!changed.count)
      throw new RequestError(
        409,
        "Receipt was already changed. Refresh this page",
      );
    const owner = await tx.organizationMember.findFirst({
      where: { organizationId: r.organizationId, role: "OWNER" },
      orderBy: { joinedAt: "asc" },
    });
    if (!owner)
      throw new RequestError(
        409,
        "Contact the organization owner before confirming receipt",
      );
    await tx.expenseTracker.create({
      data: {
        externalApplicationId: r.id,
        organizationId: r.organizationId,
        author: owner.userId,
        name: `${r.name} — ${r.department}`,
        amount: Number(r.amount),
        currency: r.currency,
        date: new Date(),
        status: "approved",
        description:
          "External recipient confirmed receiving the approved cash through their private emailed confirmation link.",
      },
    });
    await tx.externalBudgetEvent.create({
      data: {
        applicationId: r.id,
        actorName: `External recipient: ${r.name}`,
        action: "RECEIPT_CONFIRMED",
        comment:
          "Recipient confirmed receipt through the private link sent to their submitted email address.",
      },
    });
    await notifyOrganization(tx, {
      organizationId: r.organizationId,
      externalApplicationId: r.id,
      actorId: null,
      actorName: `External recipient: ${r.name}`,
      recipients: await organizationOwners(tx, r.organizationId),
      ownerOnly: true,
      title: "External cash receipt confirmed · expense recorded",
      message: r.name,
      href: `/org/${r.organizationId}/external-budgets/${r.id}`,
    });
    const org = await tx.organization.findUniqueOrThrow({
      where: { id: r.organizationId },
      select: { budgetCashOfficerId: true },
    });
    await notifyOrganization(tx, {
      organizationId: r.organizationId,
      actorId: null,
      actorName: `External recipient: ${r.name}`,
      recipients: [org.budgetCashOfficerId],
      cashOnly: true,
      title: "External recipient confirmed receipt",
      message: r.name,
      href: `/org/${r.organizationId}/cash-flow`,
    });
    return { received: true };
  }, options);
}
