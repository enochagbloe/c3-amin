import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
import { ForbiddenError } from "@/lib/http.error";
export async function assertCashOfficer(
  tx: Prisma.TransactionClient,
  context: RequestContext,
) {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    select: { budgetCashOfficerId: true, name: true },
  });
  if (
    org.budgetCashOfficerId !== context.userId ||
    !(await tx.organizationMember.findUnique({
      where: {
        userId_organizationId: {
          userId: context.userId,
          organizationId: context.organizationId,
        },
      },
    })) ||
    !(await tx.user.findFirst({
      where: { id: context.userId, status: "active" },
      select: { id: true },
    }))
  )
    throw new ForbiddenError(
      "Only the organization's assigned cash officer can access cash processing",
    );
  return org;
}
