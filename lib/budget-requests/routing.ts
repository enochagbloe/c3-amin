import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "./access";
import { RequestError } from "@/lib/http.error";
export async function approvalRoute(
  tx: Prisma.TransactionClient,
  context: RequestContext,
) {
  const org = await tx.organization.findUniqueOrThrow({
    where: { id: context.organizationId },
    include: {
      members: { where: { role: "OWNER" }, orderBy: { joinedAt: "asc" } },
    },
  });
  const mainApproverId = org.budgetReviewerId ?? org.members[0]?.userId,
    secondApproverId = org.approvalStages === 2 ? org.budgetPastorId : null;
  if (
    !mainApproverId ||
    (org.approvalStages === 2 && !secondApproverId) ||
    mainApproverId === secondApproverId
  )
    throw new RequestError(
      400,
      "The owner must configure the approval route in organization settings",
    );
  const ids = [mainApproverId, secondApproverId].filter((id): id is string =>
    Boolean(id),
  );
  if (ids.includes(org.budgetCashOfficerId ?? ""))
    throw new RequestError(
      400,
      "The cash officer must be separate from the approvers",
    );
  const [members, users] = await Promise.all([
    tx.organizationMember.count({
      where: { organizationId: context.organizationId, userId: { in: ids } },
    }),
    tx.user.count({ where: { id: { in: ids }, status: "active" } }),
  ]);
  if (members !== ids.length || users !== ids.length)
    throw new RequestError(
      400,
      "Assigned approvers must be active organization members",
    );
  return {
    mainApproverId,
    secondApproverId,
    approvalStages: org.approvalStages,
  };
}
