import { notifyCashOfficer } from "@/lib/cash-flow/notifications";
import { createHash, randomBytes } from "node:crypto";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { z } from "zod";
import { ForbiddenError, NotFoundError, RequestError } from "@/lib/http.error";
import type { RequestContext } from "@/lib/budget-requests/access";
import { decisionSchema } from "@/lib/budget-requests/validation";
import {
  notifyOrganization,
  organizationOwners,
} from "@/lib/budget-requests/notifications";
import { applicationSchema, linkSchema } from "./validation";
import { externalVisibility, externalApprovals } from "./access";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const tokenValue = (value: string) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]{43}$/)
    .parse(value);
const transaction = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 10000,
  timeout: 30000,
};
async function route(tx: Prisma.TransactionClient, organizationId: string) {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: {
      name: true,
      approvalStages: true,
      budgetReviewerId: true,
      budgetPastorId: true,
      members: {
        where: { role: "OWNER" },
        orderBy: { joinedAt: "asc" },
        take: 1,
        select: { userId: true },
      },
    },
  });
  const reviewerId = org.budgetReviewerId ?? org.members[0]?.userId,
    finalApproverId = org.approvalStages === 2 ? org.budgetPastorId : null;
  if (
    !reviewerId ||
    (org.approvalStages === 2 && !finalApproverId) ||
    reviewerId === finalApproverId
  )
    throw new RequestError(
      409,
      "The owner must assign a reviewer and a different final approver first",
    );
  const ids = [reviewerId, finalApproverId].filter((id): id is string =>
    Boolean(id),
  );
  if (
    (await tx.organizationMember.count({
      where: { organizationId, userId: { in: ids } },
    })) !== ids.length ||
    (await tx.user.count({ where: { id: { in: ids }, status: "active" } })) !==
      ids.length
  )
    throw new RequestError(
      409,
      "Both approvers must be active organization members",
    );
  return { ...org, reviewerId, finalApproverId };
}
async function notice(
  tx: Prisma.TransactionClient,
  input: {
    externalApplicationId?: string;
    organizationId: string;
    actorId: string | null;
    actorName?: string;
    title: string;
    message: string;
    href: string;
  },
  people: string[],
) {
  const owners = await organizationOwners(tx, input.organizationId);
  await notifyOrganization(tx, {
    ...input,
    recipients: owners,
    ownerOnly: true,
  });
  await notifyOrganization(tx, {
    ...input,
    recipients: people.filter((id) => !owners.includes(id)),
  });
}
export async function manageExternalBudgets(
  context: RequestContext,
  input?: unknown,
) {
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .default(1)
    .parse(input);
  const org = await prisma.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    select: {
      budgetReviewerId: true,
      members: {
        where: { role: "OWNER" },
        orderBy: { joinedAt: "asc" },
        take: 1,
        select: { userId: true },
      },
    },
  });
  const canCreate =
    (org.budgetReviewerId ?? org.members[0]?.userId) === context.userId;
  const [applications, links, pending, total] = await prisma.$transaction([
    prisma.externalBudgetApplication.findMany({
      where: externalVisibility(context),
      select: {
        id: true,
        name: true,
        department: true,
        amount: true,
        currency: true,
        status: true,
        neededBy: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      skip: (page - 1) * 20,
    }),
    prisma.externalBudgetLink.findMany({
      where: {
        organizationId: context.organizationId,
        ...(context.isOwner ? {} : { createdById: context.userId }),
      },
      select: {
        id: true,
        createdById: true,
        currency: true,
        expiresAt: true,
        revokedAt: true,
        submissionCount: true,
        createdAt: true,
      },
      orderBy: [
        { revokedAt: { sort: "asc", nulls: "first" } },
        { expiresAt: "desc" },
      ],
      take: 50,
    }),
    prisma.externalBudgetApplication.count({
      where: {
        AND: [
          externalVisibility(context),
          externalApprovals(context.userId, context.email),
        ],
      },
    }),
    prisma.externalBudgetApplication.count({
      where: externalVisibility(context),
    }),
  ]);
  return {
    page,
    total,
    canCreate,
    applications,
    links:
      context.isOwner || canCreate
        ? links.map((link) => ({
            ...link,
            active:
              !link.revokedAt &&
              link.expiresAt.getTime() > Date.now() &&
              link.submissionCount < 200 &&
              link.createdById ===
                (org.budgetReviewerId ?? org.members[0]?.userId),
          }))
        : [],
    pending,
  };
}
export async function createExternalLink(
  context: RequestContext,
  input: unknown,
) {
  const { currency } = linkSchema.parse(input);
  const token = randomBytes(32).toString("base64url");
  const origin = process.env.AUTH_URL;
  if (!origin)
    throw new RequestError(503, "The application URL is not configured");
  return prisma.$transaction(async (tx) => {
    const assigned = await route(tx, context.organizationId);
    if (assigned.reviewerId !== context.userId)
      throw new ForbiddenError(
        "Only the current first budget reviewer can create external request links",
      );
    if (
      (await tx.externalBudgetLink.count({
        where: {
          organizationId: context.organizationId,
          createdById: context.userId,
          expiresAt: { gt: new Date() },
          revokedAt: null,
        },
      })) >= 5
    )
      throw new RequestError(
        409,
        "Close an active link before creating another (maximum five)",
      );
    const link = await tx.externalBudgetLink.create({
      data: {
        organizationId: context.organizationId,
        createdById: context.userId,
        currency,
        tokenHash: hash(token),
        expiresAt: new Date(Date.now() + 7 * 86400000),
      },
      select: { id: true, expiresAt: true, currency: true },
    });
    await notice(
      tx,
      {
        organizationId: context.organizationId,
        actorId: context.userId,
        title: "External budget link created",
        message: "A public budget request form is open for seven days.",
        href: `/org/${context.organizationId}/external-budgets`,
      },
      [context.userId],
    );
    return {
      ...link,
      url: new URL(`/external-budgets/${token}`, origin).toString(),
    };
  }, transaction);
}
export async function closeExternalLink(context: RequestContext, id: string) {
  z.string().uuid().parse(id);
  return prisma.$transaction(async (tx) => {
    const link = await tx.externalBudgetLink.findFirst({
      where: { id, organizationId: context.organizationId },
    });
    if (!link) throw new NotFoundError("Link");
    const assigned = await route(tx, context.organizationId).catch(() => null);
    if (
      !context.isOwner &&
      !(
        assigned?.reviewerId === context.userId &&
        link.createdById === context.userId
      )
    )
      throw new ForbiddenError();
    const changed = await tx.externalBudgetLink.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (changed.count)
      await notice(
        tx,
        {
          organizationId: context.organizationId,
          actorId: context.userId,
          title: "External budget link closed",
          message: "New submissions are no longer accepted through this link.",
          href: `/org/${context.organizationId}/external-budgets`,
        },
        [link.createdById],
      );
    return { closed: true };
  }, transaction);
}
async function activePortal(tx: Prisma.TransactionClient, token: string) {
  const link = await tx.externalBudgetLink.findUnique({
    where: { tokenHash: hash(tokenValue(token)) },
  });
  if (!link) throw new NotFoundError("Budget portal");
  if (
    link.revokedAt ||
    link.expiresAt.getTime() <= Date.now() ||
    link.submissionCount >= 200
  )
    throw new RequestError(
      410,
      "This budget portal is closed. Ask the organization for a new link.",
    );
  const assigned = await route(tx, link.organizationId);
  if (assigned.reviewerId !== link.createdById)
    throw new RequestError(
      410,
      "This portal is closed because its reviewer changed. Ask for a new link.",
    );
  return { link, assigned };
}
export async function publicPortal(token: string) {
  return prisma.$transaction(async (tx) => {
    const { link, assigned } = await activePortal(tx, token);
    return {
      organizationName: assigned.name,
      currency: link.currency,
      expiresAt: link.expiresAt,
      today: new Date().toISOString().slice(0, 10),
    };
  });
}
export async function submitExternalBudget(token: string, input: unknown) {
  const data = applicationSchema.parse(input);
  const total = data.items.reduce(
    (sum, item) => sum.add(item.amount),
    new Prisma.Decimal(0),
  );
  if (total.greaterThan("999999999999.99"))
    throw new RequestError(400, "The total requested is too large");
  return prisma.$transaction(async (tx) => {
    const { link, assigned } = await activePortal(tx, token);
    const existing = await tx.externalBudgetApplication.findUnique({
      where: {
        linkId_submissionKey: {
          linkId: link.id,
          submissionKey: data.submissionKey,
        },
      },
      select: { id: true },
    });
    if (existing) return { submitted: true };
    if (
      (await tx.externalBudgetApplication.count({
        where: {
          linkId: link.id,
          email: data.email,
          createdAt: { gt: new Date(Date.now() - 3600000) },
        },
      })) >= 3
    )
      throw new RequestError(
        429,
        "Too many submissions for this email. Please try again in one hour.",
      );
    const reserved = await tx.externalBudgetLink.updateMany({
      where: {
        id: link.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        submissionCount: { lt: 200 },
      },
      data: { submissionCount: { increment: 1 } },
    });
    if (!reserved.count)
      throw new RequestError(410, "This budget portal is closed");
    const externalName = `External applicant: ${data.name} (unverified)`;
    const created = await tx.externalBudgetApplication.create({
      data: {
        organizationId: link.organizationId,
        linkId: link.id,
        submissionKey: data.submissionKey,
        name: data.name,
        email: data.email,
        department: data.department,
        neededBy: new Date(data.neededBy + "T00:00:00Z"),
        items: data.items,
        amount: total,
        currency: link.currency,
        approvalStages: assigned.approvalStages,
        reviewerId: assigned.reviewerId,
        finalApproverId: assigned.finalApproverId,
        events: { create: { actorName: externalName, action: "SUBMITTED" } },
      },
    });
    await notice(
      tx,
      {
        organizationId: link.organizationId,
        externalApplicationId: created.id,
        actorId: null,
        actorName: externalName,
        title: "External budget request submitted",
        message: `${data.name} · ${data.department}`,
        href: `/org/${link.organizationId}/external-budgets/${created.id}`,
      },
      [assigned.reviewerId],
    );
    return { submitted: true };
  }, transaction);
}
export async function externalDetail(context: RequestContext, id: string) {
  z.string().uuid().parse(id);
  const application = await prisma.externalBudgetApplication.findFirst({
    where: { AND: [externalVisibility(context), { id }] },
    include: { events: { orderBy: { createdAt: "asc" } } },
  });
  if (!application) throw new NotFoundError("External budget request");
  const people = await prisma.user.findMany({
    where: {
      id: {
        in: [application.reviewerId, application.finalApproverId].filter(
          (id): id is string => Boolean(id),
        ),
      },
    },
    select: { id: true, name: true },
  });
  return {
    ...application,
    receiptTokenHash: undefined,
    receiptLastSentAt: undefined,
    receiptEmailStatus: context.canManageCash
      ? application.receiptEmailStatus
      : undefined,
    paymentReference: context.canManageCash
      ? application.paymentReference
      : null,
    events: application.events.map((e) =>
      !context.canManageCash && e.action === "FUNDS_RECEIVED"
        ? { ...e, comment: null }
        : e,
    ),
    finalSelf:
      (application.approvalStages === 1
        ? application.reviewerId
        : application.finalApproverId) === context.userId &&
      application.email === context.email.toLowerCase(),
    reviewer: people.find((p) => p.id === application.reviewerId),
    finalApprover: people.find((p) => p.id === application.finalApproverId),
  };
}
export async function decideExternalBudget(
  context: RequestContext,
  id: string,
  input: unknown,
) {
  if (context.canManageCash)
    throw new ForbiddenError("The cash officer cannot approve budgets");
  z.string().uuid().parse(id);
  const decision = decisionSchema.parse(input);
  await prisma.$transaction(async (tx) => {
    const application = await tx.externalBudgetApplication.findFirst({
      where: { AND: [externalVisibility(context), { id }] },
    });
    if (!application) throw new NotFoundError("External budget request");
    const stage =
      application.status === "PENDING_MAIN"
        ? "MAIN"
        : application.status === "PENDING_SECOND"
          ? "SECOND"
          : null;
    if (!stage)
      throw new RequestError(409, "This request has already been decided");
    if (
      context.userId !==
      (stage === "MAIN" ? application.reviewerId : application.finalApproverId)
    )
      throw new ForbiddenError(
        "Only the assigned approver for this stage can decide",
      );
    if (
      (stage === "SECOND" || application.approvalStages === 1) &&
      application.email === context.email.toLowerCase()
    )
      throw new ForbiddenError(
        "You cannot give final approval to a request using your email. The owner must assign a different final approver.",
      );
    if (stage === "SECOND" && context.userId === application.reviewerId)
      throw new ForbiddenError("Final approval needs a different person");
    const status =
      decision.decision === "REJECTED"
        ? "REJECTED"
        : stage === "MAIN" && application.approvalStages === 2
          ? "PENDING_SECOND"
          : "APPROVED";
    if (
      !(
        await tx.externalBudgetApplication.updateMany({
          where: { id, status: application.status },
          data: { status },
        })
      ).count
    )
      throw new RequestError(
        409,
        "Another decision was recorded. Refresh this request",
      );
    await tx.externalBudgetEvent.create({
      data: {
        applicationId: id,
        actorId: context.userId,
        actorName: context.name,
        action: decision.decision,
        comment: decision.comment || null,
      },
    });
    if (status === "APPROVED")
      await notifyCashOfficer(
        tx,
        context.organizationId,
        context.userId,
        "Approved external budget ready for cash processing",
        `${application.name} · ${application.department}`,
      );
    await notice(
      tx,
      {
        organizationId: context.organizationId,
        externalApplicationId: id,
        actorId: context.userId,
        title:
          status === "APPROVED"
            ? "External budget approved"
            : status === "REJECTED"
              ? "External budget rejected"
              : "External budget awaiting final approval",
        message: `${application.name} · ${application.department}`,
        href: `/org/${context.organizationId}/external-budgets/${id}`,
      },
      status === "PENDING_SECOND"
        ? [application.finalApproverId!]
        : [application.reviewerId],
    );
  }, transaction);
  return externalDetail(context, id);
}

export async function rerouteExternalBudgets(
  tx: Prisma.TransactionClient,
  context: RequestContext,
  reviewerId: string,
  pastorId: string | null,
  stages: number,
) {
  const pending = await tx.externalBudgetApplication.findMany({
    where: {
      organizationId: context.organizationId,
      status: { in: ["PENDING_MAIN", "PENDING_SECOND"] },
    },
  });
  if (
    stages === 2 &&
    pending.some(
      (item) =>
        item.approvalStages === 2 &&
        item.status === "PENDING_SECOND" &&
        item.reviewerId === pastorId,
    )
  )
    throw new RequestError(
      400,
      "Choose a final approver who did not already review pending external requests",
    );
  for (const item of pending) {
    const modeChanged = item.approvalStages !== stages;
    const status = modeChanged ? "PENDING_MAIN" : item.status;
    const nextFinal = stages === 2 ? pastorId : null;
    const nextReviewer =
      status === "PENDING_MAIN" ? reviewerId : item.reviewerId;
    if (
      !modeChanged &&
      nextReviewer === item.reviewerId &&
      item.finalApproverId === nextFinal
    )
      continue;
    await tx.externalBudgetApplication.update({
      where: { id: item.id },
      data: {
        status,
        approvalStages: stages,
        reviewerId: nextReviewer,
        finalApproverId: nextFinal,
      },
    });
    await tx.externalBudgetEvent.create({
      data: {
        applicationId: item.id,
        actorId: context.userId,
        actorName: context.name,
        action: "REASSIGNED",
        comment: modeChanged
          ? `Owner changed the approval mode to ${stages} stage(s). Pending request returned for a fresh decision; prior decisions remain in history.`
          : "Owner updated the assigned approval route.",
      },
    });
    await notice(
      tx,
      {
        organizationId: context.organizationId,
        externalApplicationId: item.id,
        actorId: context.userId,
        title: "External budget approval route updated",
        message: `${item.name} · ${item.department}`,
        href: `/org/${context.organizationId}/external-budgets/${item.id}`,
      },
      [status === "PENDING_MAIN" ? reviewerId : nextFinal!],
    );
  }
}
