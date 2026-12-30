import { paymentReportSchema } from "@/lib/expense-reports/validation";
import { savePaymentReport } from "@/lib/expense-reports/payment-details";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { z } from "zod";
import { ForbiddenError, NotFoundError, RequestError } from "@/lib/http.error";
import { visibility, type RequestContext } from "./access";
import { requestInclude } from "./service";
import { notifyBudget, organizationOwners } from "./notifications";
import { assertCashOfficer } from "@/lib/cash-flow/access";
import { redactCash } from "@/lib/cash-flow/redact";
export async function recordCash(
  context: RequestContext,
  requestId: string,
  input: unknown,
) {
  z.string().uuid().parse(requestId);
  const { action, report } = z
    .object({
      action: z.enum(["HAND_OVER", "CONFIRM_RECEIPT"]),
      report: paymentReportSchema.optional(),
    })
    .strict()
    .parse(input);
  return prisma.$transaction(
    async (tx) => {
      const request = await tx.budgetRequest.findFirst({
        where: { AND: [visibility(context), { id: requestId }] },
      });
      if (!request) throw new NotFoundError("Budget request");
      if (request.status !== "APPROVED")
        throw new RequestError(
          409,
          "Final approval is required before recording cash",
        );
      const confirming = action === "CONFIRM_RECEIPT";
      if (confirming) {
        if (context.userId !== request.requesterId)
          throw new ForbiddenError(
            "Only the requester can confirm actually receiving this money",
          );
      } else await assertCashOfficer(tx, context);
      if (confirming && request.cashStatus === "RECEIVED")
        return redactCash(
          await tx.budgetRequest.findUniqueOrThrow({
            where: { id: requestId },
            include: requestInclude,
          }),
          context,
        );
      const expected = confirming ? "AWAITING_RECEIPT" : "WITH_REVIEWER";
      if (request.cashStatus !== expected)
        throw new RequestError(
          409,
          "This cash step is not available. Refresh the request",
        );
      const now = new Date();
      if (!confirming && report)
        await savePaymentReport(
          tx,
          context,
          "member",
          requestId,
          request.amount.toFixed(2),
          report,
        );

      if (
        (
          await tx.budgetRequest.updateMany({
            where: { id: requestId, status: "APPROVED", cashStatus: expected },
            data: confirming
              ? { cashStatus: "RECEIVED", receiptConfirmedAt: now }
              : { cashStatus: "AWAITING_RECEIPT", handedOverAt: now },
          })
        ).count !== 1
      )
        throw new RequestError(
          409,
          "Another cash action was recorded. Refresh this request",
        );
      if (confirming) {
        const owner = await tx.organizationMember.findFirst({
          where: { organizationId: context.organizationId, role: "OWNER" },
          orderBy: { joinedAt: "asc" },
        });
        if (!owner)
          throw new RequestError(
            409,
            "An organization owner is required before recording an expense",
          );
        await tx.expenseTracker.create({
          data: {
            budgetRequestId: requestId,
            organizationId: context.organizationId,
            author: owner.userId,
            name: request.title,
            amount: Number(request.amount),
            currency: request.currency,
            date: now,
            status: "approved",
            description:
              "The requester confirmed actual receipt of the approved funds.",
          },
        });
      }
      await tx.budgetRequestEvent.create({
        data: {
          requestId,
          revision: request.revision,
          actorId: context.userId,
          stage: "PAYMENT",
          action: confirming ? "RECEIPT_CONFIRMED" : "CASH_HANDED_OVER",
        },
      });
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: context.organizationId },
        select: { budgetCashOfficerId: true },
      });
      await notifyBudget(tx, {
        organizationId: context.organizationId,
        requestId,
        actorId: context.userId,
        recipients: confirming
          ? [
              ...(await organizationOwners(tx, context.organizationId)),
              org.budgetCashOfficerId,
            ]
          : [request.requesterId],
        title: confirming
          ? "Cash receipt confirmed · expense recorded"
          : "Confirm your cash receipt",
        message: request.title,
      });
      return redactCash(
        await tx.budgetRequest.findUniqueOrThrow({
          where: { id: requestId },
          include: requestInclude,
        }),
        context,
      );
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
}
