import { randomUUID } from "node:crypto";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "./access";
import { requestSchema } from "./validation";
import { requestSnapshot } from "./revisions";
import { approvalRoute } from "./routing";
import { getRequest } from "./service";
import { NotFoundError, RequestError } from "@/lib/http.error";
import { notifyBudget, organizationOwners } from "./notifications";
import { notifyCashOfficer } from "@/lib/cash-flow/notifications";
export async function editRequest(
  context: RequestContext,
  id: string,
  input: unknown,
) {
  z.string().uuid().parse(id);
  const { revision, ...fields } = z
      .object({ revision: z.number().int().min(1) })
      .passthrough()
      .parse(input),
    data = requestSchema.parse(fields);
  await prisma.$transaction(
    async (tx) => {
      const request = await tx.budgetRequest.findFirst({
        where: {
          id,
          organizationId: context.organizationId,
          requesterId: context.userId,
        },
        include: {
          payoutItem: { select: { id: true } },
          expense: { select: { id: true } },
        },
      });
      if (!request) throw new NotFoundError("Your budget request");
      if (request.revision !== revision)
        throw new RequestError(
          409,
          "This request changed in another tab. Refresh before editing",
        );
      if (
        request.cashStatus !== "NOT_RELEASED" ||
        request.payoutItem ||
        request.expense
      )
        throw new RequestError(
          409,
          "This request is locked because it is on a payout sheet or payment processing has begun",
        );
      const route = await approvalRoute(tx, context);
      const changed = await tx.budgetRequest.updateMany({
        where: {
          id,
          revision,
          status: request.status,
          cashStatus: "NOT_RELEASED",
          payoutItem: null,
          expense: null,
        },
        data: {
          title: data.title,
          description: data.description,
          amount: new Prisma.Decimal(data.amount),
          currency: data.currency,
          neededBy: data.neededBy
            ? new Date(data.neededBy + "T00:00:00Z")
            : null,
          items: data.items
            ? data.items.map((item) => ({
                ...item,
                id: item.id ?? randomUUID(),
              }))
            : Prisma.DbNull,
          revision: { increment: 1 },
          status: "PENDING_MAIN",
          ...route,
        },
      });
      if (changed.count !== 1)
        throw new RequestError(
          409,
          "The request changed or was selected for payment. Refresh before editing",
        );
      await tx.budgetRequestRevision.createMany({
        data: [
          {
            requestId: id,
            revision,
            snapshot: requestSnapshot(request),
            actorId: context.userId,
            actorName: context.name,
          },
        ],
        skipDuplicates: true,
      });
      const updated = await tx.budgetRequest.findUniqueOrThrow({
        where: { id },
      });
      await tx.budgetRequestRevision.create({
        data: {
          requestId: id,
          revision: updated.revision,
          snapshot: requestSnapshot(updated),
          actorId: context.userId,
          actorName: context.name,
        },
      });
      await tx.budgetRequestEvent.create({
        data: {
          requestId: id,
          actorId: context.userId,
          revision: updated.revision,
          stage: "SUBMITTED",
          action: "EDITED",
          comment: `Requester saved revision ${updated.revision}. Total: ${request.currency} ${request.amount.toFixed(2)} → ${updated.currency} ${updated.amount.toFixed(2)}. Previous decisions remain in history; fresh approval is required.`,
        },
      });
      await notifyBudget(tx, {
        organizationId: context.organizationId,
        requestId: id,
        actorId: context.userId,
        recipients: [
          context.userId,
          route.mainApproverId,
          ...(await organizationOwners(tx, context.organizationId)),
        ],
        title: "Budget request edited · approval needed",
        message: updated.title,
      });
      if (request.status === "APPROVED")
        await notifyCashOfficer(
          tx,
          context.organizationId,
          context.userId,
          "Budget edited · previous approval withdrawn",
          `${request.title} must receive fresh approval before payment.`,
        );
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
  return getRequest(context, id);
}
