import { notifyOrganization } from "@/lib/budget-requests/notifications";
import type { Prisma } from "@/lib/generated/prisma";
export async function notifyCashOfficer(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  title: string,
  message: string,
) {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { budgetCashOfficerId: true },
  });
  if (org.budgetCashOfficerId)
    await notifyOrganization(tx, {
      organizationId,
      actorId,
      recipients: [org.budgetCashOfficerId],
      cashOnly: true,
      title,
      message,
      href: `/org/${organizationId}/cash-flow`,
    });
}
