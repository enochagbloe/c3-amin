import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { z } from "zod";
import type { OrganizationAccess } from "./access";
import { ForbiddenError } from "@/lib/http.error";
const querySchema = z
  .object({
    status: z
      .enum(["ALL", "PENDING", "APPROVED", "REJECTED", "PAID"])
      .default("ALL"),
    page: z.coerce.number().int().min(1).max(10000).default(1),
  })
  .strict();
type OverviewRow = {
  id: string;
  title: string;
  name: string;
  amount: string;
  currency: string;
  status: string;
  cashStatus: string;
  createdAt: Date;
  updatedAt: Date;
  handedOverAt: Date | null;
  receiptConfirmedAt: Date | null;
  kind: "member" | "external";
};
export async function organizationBudgetOverview(
  context: OrganizationAccess,
  input: unknown,
) {
  if (!context.isOwner)
    throw new ForbiddenError(
      "Only the organization owner can view the complete budget overview",
    );
  const query = querySchema.parse(input);
  return prisma.$transaction(
    async (tx) => {
      const membership = await tx.organizationMember.findUnique({
        where: {
          userId_organizationId: {
            userId: context.userId,
            organizationId: context.organizationId,
          },
        },
      });
      if (membership?.role !== "OWNER")
        throw new ForbiddenError("Organization owner access is required");
      const paid = {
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
      const [members, external, paidMembers, paidExternal, ledgerEntries] =
        await Promise.all([
          tx.budgetRequest.groupBy({
            by: ["status", "currency"],
            where: { organizationId: context.organizationId },
            _sum: { amount: true },
            _count: true,
          }),
          tx.externalBudgetApplication.groupBy({
            by: ["status", "currency"],
            where: { organizationId: context.organizationId },
            _sum: { amount: true },
            _count: true,
          }),
          tx.budgetRequest.groupBy({
            by: ["cashStatus", "currency"],
            where: paid,
            _sum: { amount: true },
            _count: true,
          }),
          tx.externalBudgetApplication.groupBy({
            by: ["cashStatus", "currency"],
            where: paid,
            _sum: { amount: true },
            _count: true,
          }),
          tx.expenseTracker.count({
            where: { organizationId: context.organizationId },
          }),
        ]);
      const counts = {
        total: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        paid: 0,
      };
      const totals = {
        requested: new Map<string, Prisma.Decimal>(),
        pending: new Map<string, Prisma.Decimal>(),
        approved: new Map<string, Prisma.Decimal>(),
        rejected: new Map<string, Prisma.Decimal>(),
        paid: new Map<string, Prisma.Decimal>(),
      };
      function add(
        key: keyof typeof totals,
        currency: string,
        amount: Prisma.Decimal | null,
      ) {
        totals[key].set(
          currency,
          (totals[key].get(currency) ?? new Prisma.Decimal(0)).add(amount ?? 0),
        );
      }
      for (const group of [...members, ...external]) {
        counts.total += group._count;
        add("requested", group.currency, group._sum.amount);
        const key =
          group.status === "APPROVED"
            ? "approved"
            : group.status === "REJECTED"
              ? "rejected"
              : "pending";
        counts[key] += group._count;
        add(key, group.currency, group._sum.amount);
      }
      let receiptPending = 0,
        receiptConfirmed = 0;
      for (const group of [...paidMembers, ...paidExternal]) {
        counts.paid += group._count;
        add("paid", group.currency, group._sum.amount);
        if (group.cashStatus === "AWAITING_RECEIPT")
          receiptPending += group._count;
        else receiptConfirmed += group._count;
      }
      const filter =
        query.status === "ALL"
          ? Prisma.empty
          : query.status === "PENDING"
            ? Prisma.sql`WHERE records.status IN ('PENDING_MAIN','PENDING_SECOND')`
            : query.status === "PAID"
              ? Prisma.sql`WHERE records.status='APPROVED' AND records."cashStatus" IN ('AWAITING_RECEIPT','RECEIVED') AND records."handedOverAt" IS NOT NULL`
              : Prisma.sql`WHERE records.status=${query.status}`;
      const rows = await tx.$queryRaw<OverviewRow[]>(Prisma.sql`SELECT * FROM (
 SELECT b.id,b.title,u.name,b.amount::text,b.currency,b.status::text,b."cashStatus"::text,b."createdAt",b."updatedAt",b."handedOverAt",b."receiptConfirmedAt",'member'::text AS kind FROM "BudgetRequest" b JOIN "User" u ON u.id=b."requesterId" WHERE b."organizationId"=${context.organizationId}
 UNION ALL SELECT e.id,e.department AS title,e.name,e.amount::text,e.currency,e.status::text,e."cashStatus"::text,e."createdAt",e."updatedAt",e."handedOverAt",e."receiptConfirmedAt",'external'::text AS kind FROM "ExternalBudgetApplication" e WHERE e."organizationId"=${context.organizationId}
 ) AS records ${filter} ORDER BY records."updatedAt" DESC,records.id DESC,records.kind DESC LIMIT 20 OFFSET ${(query.page - 1) * 20}`);
      const total =
        query.status === "ALL"
          ? counts.total
          : query.status === "PENDING"
            ? counts.pending
            : query.status === "PAID"
              ? counts.paid
              : query.status === "APPROVED"
                ? counts.approved
                : counts.rejected;
      return {
        counts,
        totals: Object.fromEntries(
          Object.entries(totals).map(([key, map]) => [
            key,
            [...map]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([currency, amount]) => ({
                currency,
                amount: amount.toFixed(2),
              })),
          ]),
        ),
        approvedUnpaid: counts.approved - counts.paid,
        receiptPending,
        receiptConfirmed,
        ledgerEntries,
        rows: rows.map((row) => ({
          ...row,
          href: `/org/${context.organizationId}/${row.kind === "member" ? "budget-requests" : "external-budgets"}/${row.id}`,
        })),
        page: query.page,
        pageSize: 20,
        total,
        asOf: new Date(),
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 10000,
      timeout: 30000,
    },
  );
}
