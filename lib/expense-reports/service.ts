import { budgetPurpose } from "@/lib/budget-requests/items";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
import { z } from "zod";
import { ForbiddenError, NotFoundError, RequestError } from "@/lib/http.error";
import { reportQuerySchema } from "./validation";
import { reportAccess } from "./access";
import { savePaymentReport } from "./payment-details";
import { assertCashOfficer } from "@/lib/cash-flow/access";
import {
  notifyOrganization,
  organizationOwners,
} from "@/lib/budget-requests/notifications";
export async function paidExpenseReport(
  context: RequestContext,
  input: unknown,
) {
  const query = reportQuerySchema.parse(input),
    from = new Date(query.from + "T00:00:00Z"),
    until = new Date(Date.parse(query.to) + 86400000);
  return prisma.$transaction(
    async (tx) => {
      const org = await reportAccess(tx, context);
      const where = {
        organizationId: context.organizationId,
        status: "APPROVED" as const,
        cashStatus: {
          in: ["AWAITING_RECEIPT", "RECEIVED"] as (
            | "AWAITING_RECEIPT"
            | "RECEIVED"
          )[],
        },
        handedOverAt: { gte: from, lt: until },
        currency: query.currency,
      };
      const [members, external, memberCount, externalCount] = await Promise.all(
        [
          tx.budgetRequest.findMany({
            where,
            select: {
              id: true,
              title: true,
              description: true,
              items: true,
              amount: true,
              currency: true,
              handedOverAt: true,
              cashStatus: true,
              requester: { select: { name: true } },
              payoutItem: { select: { recipientName: true } },
              reportDetails: true,
            },
            orderBy: [{ handedOverAt: "asc" }, { id: "asc" }],
            take: 10000,
          }),
          tx.externalBudgetApplication.findMany({
            where,
            select: {
              id: true,
              name: true,
              department: true,
              items: true,
              amount: true,
              currency: true,
              handedOverAt: true,
              cashStatus: true,
              reportDetails: true,
            },
            orderBy: [{ handedOverAt: "asc" }, { id: "asc" }],
            take: 10000,
          }),
          tx.budgetRequest.count({ where }),
          tx.externalBudgetApplication.count({ where }),
        ],
      );
      if (memberCount + externalCount > 10000)
        throw new RequestError(
          400,
          "Select a smaller date range; a report can contain up to 10,000 payments",
        );
      const details = (r: {
        reportDetails: {
          pcv: string;
          code: string;
          comments: string;
          allocations: Prisma.JsonValue;
          recordedByName: string;
          updatedAt: Date;
        } | null;
      }) =>
        r.reportDetails
          ? {
              pcv: r.reportDetails.pcv,
              code: r.reportDetails.code,
              comments: r.reportDetails.comments,
              allocations: r.reportDetails.allocations,
              recordedByName: r.reportDetails.recordedByName,
              updatedAt: r.reportDetails.updatedAt,
            }
          : null;
      const rows = [
        ...members.map((r) => ({
          kind: "member" as const,
          id: r.id,
          name: r.payoutItem?.recipientName ?? r.requester.name,
          purpose: budgetPurpose(r.description, r.items, r.currency),
          title: r.title,
          amount: r.amount.toFixed(2),
          currency: r.currency,
          paidAt: r.handedOverAt!,
          receiptConfirmed: r.cashStatus === "RECEIVED",
          details: details(r),
        })),
        ...external.map((r) => ({
          kind: "external" as const,
          id: r.id,
          name: r.name,
          purpose: Array.isArray(r.items)
            ? r.items
                .map((item) =>
                  item && typeof item === "object" && "reason" in item
                    ? String(item.reason)
                    : "",
                )
                .filter(Boolean)
                .join("; ")
            : "",
          title: r.department,
          amount: r.amount.toFixed(2),
          currency: r.currency,
          paidAt: r.handedOverAt!,
          receiptConfirmed: r.cashStatus === "RECEIVED",
          details: details(r),
        })),
      ].sort(
        (a, b) =>
          a.paidAt.getTime() - b.paidAt.getTime() || a.id.localeCompare(b.id),
      );
      return {
        organizationName: org.name,
        ...query,
        status: "PAID" as const,
        rows,
        missingDetails: rows.filter((r) => !r.details).length,
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 10000,
      timeout: 30000,
    },
  );
}
export async function updateReportDetails(
  context: RequestContext,
  input: unknown,
) {
  const data = z
    .object({
      kind: z.enum(["member", "external"]),
      id: z.string().uuid(),
      report: z.unknown(),
    })
    .strict()
    .parse(input);
  return prisma.$transaction(
    async (tx) => {
      await reportAccess(tx, context);
      await assertCashOfficer(tx, context);
      const where = {
        id: data.id,
        organizationId: context.organizationId,
        status: "APPROVED" as const,
        cashStatus: {
          in: ["AWAITING_RECEIPT", "RECEIVED"] as (
            | "AWAITING_RECEIPT"
            | "RECEIVED"
          )[],
        },
        handedOverAt: { not: null },
      };
      const source =
        data.kind === "member"
          ? await tx.budgetRequest.findFirst({
              where,
              select: { amount: true },
            })
          : await tx.externalBudgetApplication.findFirst({
              where,
              select: { amount: true },
            });
      if (!source) throw new NotFoundError("Paid budget");
      await savePaymentReport(
        tx,
        context,
        data.kind,
        data.id,
        source.amount.toFixed(2),
        data.report,
      );
      await notifyOrganization(tx, {
        organizationId: context.organizationId,
        actorId: context.userId,
        recipients: [
          context.userId,
          ...(await organizationOwners(tx, context.organizationId)),
        ],
        title: "Paid report details saved",
        message:
          "Cashier updated the voucher, allocation or comments. The paid amount and original budget purpose were unchanged.",
        href: `/org/${context.organizationId}/expenses`,
      });
      return { saved: true };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
}
export async function reportSettings(context: RequestContext) {
  if (!context.isOwner)
    throw new ForbiddenError("Only the owner can configure report access");
  return prisma.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    select: { reportMasterAccess: true, reportCashierAccess: true },
  });
}
export async function updateReportSettings(
  context: RequestContext,
  input: unknown,
) {
  if (!context.isOwner)
    throw new ForbiddenError("Only the owner can configure report access");
  const data = z
    .object({
      reportMasterAccess: z.boolean(),
      reportCashierAccess: z.boolean(),
    })
    .strict()
    .parse(input);
  await prisma.$transaction(async (tx) => {
    const owner = await tx.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: context.userId,
          organizationId: context.organizationId,
        },
      },
    });
    if (owner?.role !== "OWNER") throw new ForbiddenError();
    await tx.organization.update({
      where: { id: context.organizationId },
      data,
    });
    await notifyOrganization(tx, {
      organizationId: context.organizationId,
      actorId: context.userId,
      recipients: await organizationOwners(tx, context.organizationId),
      ownerOnly: true,
      title: "Paid report access changed",
      message:
        "Owner updated master approver and cashier access to paid Excel reports.",
      href: `/org/${context.organizationId}/settings?tab=organization`,
    });
  });
  return data;
}
