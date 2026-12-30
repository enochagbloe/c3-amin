import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { z } from "zod";
import { NotFoundError, RequestError } from "@/lib/http.error";
import type { RequestContext } from "@/lib/budget-requests/access";
import { assertCashOfficer } from "./access";
import { notifyCashOfficer } from "./notifications";
const options = {
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
  maxWait: 10000,
  timeout: 30000,
};
const inputSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            kind: z.enum(["member", "external"]),
            id: z.string().uuid(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export async function cashWorkspace(context: RequestContext) {
  return prisma.$transaction(async (tx) => {
    await assertCashOfficer(tx, context);
    const [requests, external, batches] = await Promise.all([
      tx.budgetRequest.findMany({
        where: { organizationId: context.organizationId, status: "APPROVED" },
        include: {
          requester: { select: { name: true } },
          payoutItem: { select: { batchId: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 200,
      }),
      tx.externalBudgetApplication.findMany({
        where: { organizationId: context.organizationId, status: "APPROVED" },
        include: { payoutItem: { select: { batchId: true } } },
        orderBy: { updatedAt: "desc" },
        take: 200,
      }),
      tx.payoutBatch.findMany({
        where: { organizationId: context.organizationId },
        select: {
          id: true,
          createdAt: true,
          createdByName: true,
          collectedAt: true,
          bankReference: true,
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    ]);
    return {
      requests: requests.map((r) => ({
        kind: "member",
        id: r.id,
        name: r.requester.name,
        title: r.title,
        amount: r.amount,
        currency: r.currency,
        cashStatus: r.cashStatus,
        batchId: r.payoutItem?.batchId ?? null,
      })),
      external: external.map((r) => ({
        kind: "external",
        id: r.id,
        name: r.name,
        title: r.department,
        amount: r.amount,
        currency: r.currency,
        cashStatus: r.cashStatus,
        receiptEmailStatus: r.receiptEmailStatus,
        batchId: r.payoutItem?.batchId ?? null,
      })),
      batches,
    };
  });
}
export async function createPayoutBatch(
  context: RequestContext,
  input: unknown,
) {
  const { items } = inputSchema.parse(input);
  if (new Set(items.map((r) => r.kind + ":" + r.id)).size !== items.length)
    throw new RequestError(400, "Choose each request only once");
  try {
    return await prisma.$transaction(async (tx) => {
      await assertCashOfficer(tx, context);
      const rows = [];
      for (const item of items) {
        if (item.kind === "member") {
          const r = await tx.budgetRequest.findFirst({
            where: {
              id: item.id,
              organizationId: context.organizationId,
              status: "APPROVED",
              cashStatus: "NOT_RELEASED",
              payoutItem: null,
            },
            include: {
              requester: { select: { name: true } },
              events: {
                where: { action: "APPROVED" },
                include: { actor: { select: { name: true } } },
                orderBy: { createdAt: "asc" },
              },
            },
          });
          const approvals =
            r?.events
              .filter(
                (e) =>
                  e.revision === r.revision &&
                  (e.stage === "MAIN" || e.stage === "SECOND"),
              )
              .slice(-r.approvalStages) ?? [];
          if (!r || approvals.length !== r.approvalStages)
            throw new RequestError(
              409,
              "Select fully approved requests that have not already been placed on a payout sheet",
            );
          rows.push({
            requestId: r.id,
            recipientName: r.requester.name,
            title: r.title,
            amount: r.amount,
            currency: r.currency,
            approvalEvidence: {
              sourceId: r.id,
              revision: r.revision,
              items: r.items,
              purpose: r.description,
              stages: r.approvalStages,
              approvals: approvals.map((e) => ({
                name: e.actor.name,
                actorId: e.actorId,
                stage: e.stage,
                date: e.createdAt.toISOString(),
              })),
            },
          });
        } else {
          const r = await tx.externalBudgetApplication.findFirst({
            where: {
              id: item.id,
              organizationId: context.organizationId,
              status: "APPROVED",
              cashStatus: "NOT_RELEASED",
              payoutItem: null,
            },
            include: {
              events: {
                where: { action: "APPROVED" },
                orderBy: { createdAt: "asc" },
              },
            },
          });
          if (!r || r.events.length < r.approvalStages)
            throw new RequestError(
              409,
              "Select fully approved external requests that are not already on a payout sheet",
            );
          rows.push({
            externalApplicationId: r.id,
            recipientName: r.name,
            title: r.department,
            amount: r.amount,
            currency: r.currency,
            approvalEvidence: {
              sourceId: r.id,
              stages: r.approvalStages,
              approvals: r.events.slice(-r.approvalStages).map((e) => ({
                name: e.actorName,
                actorId: e.actorId,
                stage: "APPROVAL",
                date: e.createdAt.toISOString(),
              })),
            },
          });
        }
      }
      const batch = await tx.payoutBatch.create({
        data: {
          organizationId: context.organizationId,
          createdById: context.userId,
          createdByName: context.name,
          items: { create: rows },
        },
        select: { id: true },
      });
      await notifyCashOfficer(
        tx,
        context.organizationId,
        context.userId,
        "Bank payout sheet created",
        `${rows.length} approved budget requests are listed on the payout authorization.`,
      );
      return batch;
    }, options);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    )
      throw new RequestError(
        409,
        "One of these requests is already on a payout sheet. Refresh and try again.",
      );
    throw error;
  }
}
export async function payoutBatch(context: RequestContext, id: string) {
  z.string().uuid().parse(id);
  return prisma.$transaction(async (tx) => {
    const org = await assertCashOfficer(tx, context);
    const batch = await tx.payoutBatch.findFirst({
      where: { id, organizationId: context.organizationId },
      include: {
        items: {
          include: {
            request: { select: { cashStatus: true } },
            externalApplication: { select: { cashStatus: true } },
          },
          orderBy: { id: "asc" },
        },
      },
    });
    if (!batch) throw new NotFoundError("Payout authorization");
    return {
      ...batch,
      organizationName: org.name,
      reference: `PAY-${batch.createdAt.toISOString().slice(0, 10).replaceAll("-", "")}-${batch.id.slice(0, 8).toUpperCase()}`,
    };
  });
}
export async function collectBatch(
  context: RequestContext,
  id: string,
  input: unknown,
) {
  z.string().uuid().parse(id);
  const { reference } = z
    .object({ reference: z.string().trim().min(3).max(150) })
    .strict()
    .parse(input);
  await prisma.$transaction(async (tx) => {
    await assertCashOfficer(tx, context);
    const batch = await tx.payoutBatch.findFirst({
      where: { id, organizationId: context.organizationId },
      include: { items: true },
    });
    if (!batch) throw new NotFoundError("Payout authorization");
    if (batch.collectedAt)
      throw new RequestError(409, "Bank collection has already been recorded");
    const now = new Date();
    for (const item of batch.items) {
      if (item.requestId) {
        const changed = await tx.budgetRequest.updateMany({
          where: {
            id: item.requestId,
            organizationId: context.organizationId,
            status: "APPROVED",
            cashStatus: "NOT_RELEASED",
            amount: item.amount,
            currency: item.currency,
          },
          data: {
            cashStatus: "WITH_REVIEWER",
            reviewerReceivedAt: now,
            paymentReference: reference,
          },
        });
        if (changed.count !== 1)
          throw new RequestError(
            409,
            "A request changed. Refresh before recording collection",
          );
        await tx.budgetRequestEvent.create({
          data: {
            requestId: item.requestId,
            actorId: context.userId,
            stage: "PAYMENT",
            action: "FUNDS_RECEIVED",
            comment: reference,
          },
        });
      } else if (item.externalApplicationId) {
        const changed = await tx.externalBudgetApplication.updateMany({
          where: {
            id: item.externalApplicationId,
            organizationId: context.organizationId,
            status: "APPROVED",
            cashStatus: "NOT_RELEASED",
            amount: item.amount,
            currency: item.currency,
          },
          data: {
            cashStatus: "WITH_REVIEWER",
            collectedAt: now,
            paymentReference: reference,
          },
        });
        if (changed.count !== 1)
          throw new RequestError(
            409,
            "An external request changed. Refresh before recording collection",
          );
        await tx.externalBudgetEvent.create({
          data: {
            applicationId: item.externalApplicationId,
            actorId: context.userId,
            actorName: context.name,
            action: "FUNDS_RECEIVED",
            comment: reference,
          },
        });
      } else
        throw new RequestError(
          409,
          "An approved source is no longer available. Do not process this payout sheet.",
        );
    }
    await tx.payoutBatch.update({
      where: { id },
      data: { collectedAt: now, bankReference: reference },
    });
    await notifyCashOfficer(
      tx,
      context.organizationId,
      context.userId,
      "Bank cash collection recorded",
      `${batch.items.length} approved payouts are ready for individual handover.`,
    );
  }, options);
  return payoutBatch(context, id);
}
