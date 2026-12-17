import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { ForbiddenError, RequestError } from "@/lib/http.error";
import type { RequestContext } from "./access";
import { approvalSettingsSchema } from "./validation";
import { rerouteExternalBudgets } from "@/lib/external-budgets/service";
import {
  notifyBudget,
  notifyOrganization,
  organizationOwners,
} from "./notifications";
export async function requestOptions(context: RequestContext) {
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    include: {
      members: {
        where: { role: "OWNER" },
        orderBy: { joinedAt: "asc" },
        take: 1,
      },
    },
  });
  const reviewerId = org.budgetReviewerId ?? org.members[0]?.userId;
  const people = await prisma.user.findMany({
    where: {
      id: {
        in: [reviewerId, org.budgetPastorId, org.budgetCashOfficerId].filter(
          (id): id is string => Boolean(id),
        ),
      },
    },
    select: { id: true, name: true },
  });
  const memberships = context.isOwner
    ? await prisma.organizationMember.findMany({
        where: { organizationId: context.organizationId },
        select: { userId: true },
      })
    : [];
  const pendingTwoStage = context.isOwner
    ? (await prisma.budgetRequest.count({
        where: {
          organizationId: context.organizationId,
          approvalStages: 2,
          status: { in: ["PENDING_MAIN", "PENDING_SECOND"] },
        },
      })) +
      (await prisma.externalBudgetApplication.count({
        where: {
          organizationId: context.organizationId,
          approvalStages: 2,
          status: { in: ["PENDING_MAIN", "PENDING_SECOND"] },
        },
      }))
    : 0;
  return {
    pendingTwoStage,
    userId: context.userId,
    isOwner: context.isOwner,
    approvalStages: org.approvalStages,
    reviewer: people.find((p) => p.id === reviewerId) ?? null,
    pastor: people.find((p) => p.id === org.budgetPastorId) ?? null,
    cashOfficer: people.find((p) => p.id === org.budgetCashOfficerId) ?? null,
    members: context.isOwner
      ? await prisma.user.findMany({
          where: {
            id: { in: memberships.map((m) => m.userId) },
            status: "active",
          },
          select: { id: true, name: true, email: true },
          orderBy: { name: "asc" },
        })
      : [],
  };
}
export async function updateApprovalSettings(
  context: RequestContext,
  input: unknown,
) {
  if (!context.isOwner)
    throw new ForbiddenError(
      "Only the owner can configure approval and cash assignments",
    );
  const data = approvalSettingsSchema.parse(input);
  await prisma.$transaction(
    async (tx) => {
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: context.organizationId },
      });
      const stages =
        data.twoStageApproval === undefined
          ? org.approvalStages
          : data.twoStageApproval
            ? 2
            : 1;
      const pastorId =
        data.pastorId === undefined ? org.budgetPastorId : data.pastorId;
      const cashOfficerId =
        data.cashOfficerId === undefined
          ? org.budgetCashOfficerId
          : data.cashOfficerId;
      if (stages === 2 && (!pastorId || pastorId === data.reviewerId))
        throw new RequestError(
          400,
          "Choose a different second approver for two-stage approval",
        );
      if (
        cashOfficerId &&
        (cashOfficerId === data.reviewerId ||
          (stages === 2 && cashOfficerId === pastorId))
      )
        throw new RequestError(
          400,
          "The cash officer must be different from the budget approvers",
        );
      const ids = [
        ...new Set(
          [data.reviewerId, pastorId, cashOfficerId].filter(
            (id): id is string => Boolean(id),
          ),
        ),
      ];
      if (
        (await tx.organizationMember.count({
          where: {
            organizationId: context.organizationId,
            userId: { in: ids },
          },
        })) !== ids.length ||
        (await tx.user.count({
          where: { id: { in: ids }, status: "active" },
        })) !== ids.length
      )
        throw new RequestError(400, "Select active organization members");
      const pending = await tx.budgetRequest.findMany({
        where: {
          organizationId: context.organizationId,
          status: { in: ["PENDING_MAIN", "PENDING_SECOND"] },
        },
      });
      if (
        pending.some(
          (r) => r.approvalStages === 2 && !pastorId && !r.secondApproverId,
        )
      )
        throw new RequestError(
          400,
          "Pending two-stage requests still need a second approver",
        );
      if (
        pending.some(
          (r) =>
            r.status === "PENDING_MAIN" &&
            r.approvalStages === 2 &&
            (pastorId ?? r.secondApproverId) === data.reviewerId,
        )
      )
        throw new RequestError(
          400,
          "Choose a different second approver for existing two-stage requests",
        );
      if (
        pending.some(
          (r) =>
            r.approvalStages === 2 &&
            cashOfficerId &&
            (pastorId ?? r.secondApproverId) === cashOfficerId,
        )
      )
        throw new RequestError(
          400,
          "The cash officer cannot be the remaining approver on a pending request",
        );
      if (
        pending.some(
          (r) => r.status === "PENDING_SECOND" && r.mainApproverId === pastorId,
        )
      )
        throw new RequestError(
          400,
          "A pending request needs a final approver who did not give its first approval",
        );
      if (
        cashOfficerId &&
        (await tx.externalBudgetApplication.findFirst({
          where: {
            organizationId: context.organizationId,
            approvalStages: 2,
            status: { in: ["PENDING_MAIN", "PENDING_SECOND"] },
            finalApproverId: pastorId ?? cashOfficerId,
          },
          select: { id: true },
        })) &&
        !pastorId
      )
        throw new RequestError(
          400,
          "Select a separate final approver for pending external requests before assigning this cash officer",
        );
      await rerouteExternalBudgets(tx, context, data.reviewerId, pastorId);
      await tx.organization.update({
        where: { id: context.organizationId },
        data: {
          approvalStages: stages,
          budgetReviewerId: data.reviewerId,
          budgetPastorId: pastorId,
          budgetCashOfficerId: cashOfficerId,
        },
      });
      for (const request of pending) {
        const main =
          request.status === "PENDING_MAIN"
            ? data.reviewerId
            : request.mainApproverId;
        const second =
          request.approvalStages === 2
            ? (pastorId ?? request.secondApproverId)
            : null;
        if (
          main === request.mainApproverId &&
          second === request.secondApproverId
        )
          continue;
        await tx.budgetRequest.update({
          where: { id: request.id },
          data: { mainApproverId: main, secondApproverId: second },
        });
        await tx.budgetRequestEvent.create({
          data: {
            requestId: request.id,
            actorId: context.userId,
            stage: request.status === "PENDING_MAIN" ? "MAIN" : "SECOND",
            action: "REASSIGNED",
            comment:
              "Owner updated the approval assignments; the request's required number of approval stages is unchanged.",
          },
        });
        await notifyBudget(tx, {
          organizationId: context.organizationId,
          requestId: request.id,
          actorId: context.userId,
          recipients: [
            request.requesterId,
            request.status === "PENDING_MAIN" ? main : second,
          ],
          title: "Budget approval route updated",
          message: request.title,
        });
      }
      await notifyOrganization(tx, {
        organizationId: context.organizationId,
        actorId: context.userId,
        recipients: [
          ...(await organizationOwners(tx, context.organizationId)),
          data.reviewerId,
          ...(stages === 2 ? [pastorId] : []),
        ],
        title: "Approval assignments changed",
        message: `New requests require ${stages} approval stage${stages === 2 ? "s" : ""}.`,
        href: `/org/${context.organizationId}/settings?tab=organization`,
      });
      if (cashOfficerId && cashOfficerId !== org.budgetCashOfficerId)
        await notifyOrganization(tx, {
          organizationId: context.organizationId,
          actorId: context.userId,
          recipients: [cashOfficerId],
          cashOnly: true,
          title: "You are the assigned cash officer",
          message: "Approved budgets are ready in your private cash workspace.",
          href: `/org/${context.organizationId}/cash-flow`,
        });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
  return requestOptions(context);
}
