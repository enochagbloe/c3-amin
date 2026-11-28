import prisma from "@/lib/prisma";
import { organizationAccess } from "./access";
import { NotFoundError } from "@/lib/http.error";
import { z } from "zod";
export async function organizationMemberProfile(organizationId: string, userId: string) {
  const access = await organizationAccess(organizationId);
  z.string().uuid().parse(userId);
  const membership = await prisma.organizationMember.findUnique({ where: { userId_organizationId: { userId, organizationId } }, select: { role: true, joinedAt: true } });
  if (!membership) throw new NotFoundError("Member");
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, bio: true, email: true, phone: true, status: true } });
  if (!user || user.status !== "active") throw new NotFoundError("Member");
  const route = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { budgetReviewerId: true, budgetPastorId: true } });
  const canContact = access.isOwner || access.userId === userId;
  return { id: user.id, name: user.name, bio: user.bio, email: canContact ? user.email : null, phone: canContact ? user.phone : null, role: membership.role, joinedAt: membership.joinedAt, isReviewer: route.budgetReviewerId === userId, isFinalApprover: route.budgetPastorId === userId, isSelf: access.userId === userId };
}
