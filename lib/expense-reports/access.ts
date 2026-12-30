import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
import { ForbiddenError } from "@/lib/http.error";
export async function reportAccess(
  tx: Prisma.TransactionClient,
  context: RequestContext,
) {
  const [org, member, user] = await Promise.all([
    tx.organization.findUniqueOrThrow({
      where: { id: context.organizationId },
      select: {
        name: true,
        budgetReviewerId: true,
        budgetCashOfficerId: true,
        reportMasterAccess: true,
        reportCashierAccess: true,
      },
    }),
    tx.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: context.userId,
          organizationId: context.organizationId,
        },
      },
    }),
    tx.user.findUnique({
      where: { id: context.userId },
      select: { status: true },
    }),
  ]);
  if (
    !member ||
    user?.status !== "active" ||
    !(
      member.role === "OWNER" ||
      (org.reportMasterAccess && org.budgetReviewerId === context.userId) ||
      (org.reportCashierAccess && org.budgetCashOfficerId === context.userId)
    )
  )
    throw new ForbiddenError(
      "Paid reports are restricted to the owner and enabled master approver or cashier",
    );
  return org;
}
