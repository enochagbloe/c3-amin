import { randomUUID } from "node:crypto";
import { approvalRoute } from "./routing";
import { requestSnapshot } from "./revisions";
import { redactCash } from "@/lib/cash-flow/redact";
import { notifyCashOfficer } from "@/lib/cash-flow/notifications";
import { notifyBudget, organizationOwners } from "./notifications";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { ForbiddenError, NotFoundError, RequestError } from "@/lib/http.error";
import { visibility, type RequestContext } from "./access";
import { requestSchema, decisionSchema, listSchema } from "./validation";
import { z } from "zod";

const person = { id: true, name: true };
export const requestInclude = {
  requester: { select: person },
  mainApprover: { select: person },
  secondApprover: { select: person },
  events: {
    orderBy: { createdAt: "asc" as const },
    include: { actor: { select: person } },
  },
};

export async function listRequests(context: RequestContext, input: unknown) {
  const { scope, page } = listSchema.parse(input);
  if (scope === "payments" && !context.canManageCash)
    throw new ForbiddenError(
      "Cash tracking is restricted to the assigned cash officer",
    );
  const filter: Prisma.BudgetRequestWhereInput =
    scope === "mine"
      ? { requesterId: context.userId }
      : scope === "inbox"
        ? {
            OR: [
              {
                mainApproverId: context.userId,
                status: "PENDING_MAIN",
                OR: [
                  { approvalStages: 2 },
                  { requesterId: { not: context.userId } },
                ],
              },
              {
                secondApproverId: context.userId,
                status: "PENDING_SECOND",
                requesterId: { not: context.userId },
              },
            ],
          }
        : scope === "payments"
          ? { status: "APPROVED" }
          : {};
  const where = { AND: [visibility(context), filter] };
  const [requests, total] = await prisma.$transaction([
    prisma.budgetRequest.findMany({
      where,
      include: requestInclude,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * 20,
      take: 20,
    }),
    prisma.budgetRequest.count({ where }),
  ]);
  return {
    requests: requests.map((r) => redactCash(r, context)),
    total,
    page,
    pageSize: 20,
  };
}

export async function getRequest(context: RequestContext, requestId: string) {
  z.string().uuid().parse(requestId);
  const request = await prisma.budgetRequest.findFirst({
    where: { AND: [visibility(context), { id: requestId }] },
    include: {
      ...requestInclude,
      payoutItem: { select: { id: true } },
      expense: { select: { id: true } },
    },
  });
  if (!request) throw new NotFoundError("Budget request");
  const { payoutItem, expense, ...safe } = request;
  return {
    ...redactCash(safe, context),
    canEdit:
      request.requesterId === context.userId &&
      request.cashStatus === "NOT_RELEASED" &&
      !payoutItem &&
      !expense,
  };
}

export async function createRequest(context: RequestContext, input: unknown) {
  const data = requestSchema.parse(input);
  return prisma.$transaction(
    async (tx) => {
      const { mainApproverId, secondApproverId, approvalStages } =
        await approvalRoute(tx, context);
      const created = await tx.budgetRequest.create({
        data: {
          ...data,
          amount: new Prisma.Decimal(data.amount),
          items: data.items
            ? data.items.map((item) => ({
                ...item,
                id: item.id ?? randomUUID(),
              }))
            : Prisma.DbNull,
          neededBy: data.neededBy
            ? new Date(`${data.neededBy}T00:00:00Z`)
            : null,
          organizationId: context.organizationId,
          requesterId: context.userId,
          approvalStages,
          mainApproverId,
          secondApproverId,
          events: {
            create: {
              actorId: context.userId,
              action: "SUBMITTED",
              stage: "SUBMITTED",
            },
          },
        },
        include: requestInclude,
      });
      await tx.budgetRequestRevision.create({
        data: {
          requestId: created.id,
          revision: created.revision,
          snapshot: requestSnapshot(created),
          actorId: context.userId,
          actorName: context.name,
        },
      });
      await notifyBudget(tx, {
        organizationId: context.organizationId,
        requestId: created.id,
        actorId: context.userId,
        recipients: [
          mainApproverId,
          ...(await organizationOwners(tx, context.organizationId)),
        ],
        title: "New budget request submitted",
        message: created.title,
      });
      return created;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
}

export async function decideRequest(
  context: RequestContext,
  requestId: string,
  input: unknown,
) {
  if (context.canManageCash)
    throw new ForbiddenError(
      "The cash officer processes payouts and cannot act as a budget approver",
    );
  const data = decisionSchema.parse(input);
  z.string().uuid().parse(requestId);
  return prisma.$transaction(
    async (tx) => {
      const request = await tx.budgetRequest.findFirst({
        where: { AND: [visibility(context), { id: requestId }] },
      });
      if (!request) throw new NotFoundError("Budget request");
      if (
        (data.revision === undefined && request.revision > 1) ||
        (data.revision !== undefined && data.revision !== request.revision)
      )
        throw new RequestError(
          409,
          "This request was edited. Refresh and review its latest version before deciding",
        );
      const stage =
        request.status === "PENDING_MAIN"
          ? "MAIN"
          : request.status === "PENDING_SECOND"
            ? "SECOND"
            : null;
      if (!stage)
        throw new RequestError(409, "This request has already been completed");
      const approverId =
        stage === "MAIN" ? request.mainApproverId : request.secondApproverId;
      if (
        ((stage === "SECOND" || request.approvalStages === 1) &&
          context.userId === request.requesterId) ||
        context.userId !== approverId
      ) {
        throw new ForbiddenError(
          "Only the assigned approver for the current stage can decide this request",
        );
      }
      if (stage === "SECOND" && request.mainApproverId === context.userId)
        throw new ForbiddenError(
          "The final approval must be given by a different person",
        );
      const status =
        data.decision === "REJECTED"
          ? "REJECTED"
          : stage === "MAIN" && request.approvalStages === 2
            ? "PENDING_SECOND"
            : "APPROVED";
      // Compare-and-set prevents double decisions and duplicate audit events under concurrent requests.
      const result = await tx.budgetRequest.updateMany({
        where: {
          id: requestId,
          status: request.status,
          revision: request.revision,
        },
        data: { status },
      });
      if (result.count !== 1)
        throw new RequestError(
          409,
          "Another decision was recorded. Refresh this request",
        );
      await tx.budgetRequestEvent.create({
        data: {
          requestId,
          actorId: context.userId,
          stage,
          action: data.decision,
          revision: request.revision,
          comment: data.comment || null,
        },
      });
      if (status === "APPROVED")
        await notifyCashOfficer(
          tx,
          context.organizationId,
          context.userId,
          "Approved budget ready for cash processing",
          request.title,
        );
      await notifyBudget(tx, {
        organizationId: context.organizationId,
        requestId,
        actorId: context.userId,
        recipients: [
          ...(await organizationOwners(tx, context.organizationId)),
          request.requesterId,
          ...(status === "PENDING_SECOND"
            ? [request.secondApproverId]
            : status === "APPROVED"
              ? [request.mainApproverId]
              : []),
        ],
        title:
          status === "REJECTED"
            ? "Budget request rejected"
            : status === "APPROVED"
              ? "Budget approved · cash collection pending"
              : "First approval recorded · awaiting final approval",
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
