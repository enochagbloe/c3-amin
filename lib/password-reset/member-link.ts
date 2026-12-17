import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { ForbiddenError, RequestError } from "@/lib/http.error";
import type { OrganizationAccess } from "@/lib/organizations/access";
import { notifyOrganization } from "@/lib/budget-requests/notifications";

export async function createMemberResetLink(
  context: OrganizationAccess,
  input: unknown,
) {
  if (!context.isOwner)
    throw new ForbiddenError(
      "Only the organization owner can create a member recovery link",
    );
  const { userId } = z
    .object({ userId: z.string().uuid() })
    .strict()
    .parse(input);
  const origin = process.env.AUTH_URL;
  if (!origin)
    throw new RequestError(503, "The application URL is not configured");
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const issued = new Date(),
    expiresAt = new Date(issued.getTime() + 1800000);
  await prisma.$transaction(
    async (tx) => {
      const owner = await tx.organizationMember.findUnique({
        where: {
          userId_organizationId: {
            userId: context.userId,
            organizationId: context.organizationId,
          },
        },
      });
      if (owner?.role !== "OWNER")
        throw new ForbiddenError("Organization owner access is required");
      const member = await tx.organizationMember.findUnique({
        where: {
          userId_organizationId: {
            userId,
            organizationId: context.organizationId,
          },
        },
      });
      if (!member) throw new RequestError(404, "Member not found");
      // Organization ownership must not become a route to taking over another owner account.
      if (
        userId !== context.userId &&
        (await tx.organizationMember.findFirst({
          where: { userId, role: "OWNER" },
          select: { id: true },
        }))
      )
        throw new ForbiddenError(
          "Other organization owners must recover their own accounts",
        );
      const account = await tx.account.findFirst({
        where: {
          userId,
          provider: "credentials",
          password: { not: null },
          user: { status: "active" },
        },
        select: { id: true },
      });
      if (!account)
        throw new RequestError(
          400,
          "This member has no active password sign-in to recover",
        );
      const previous = await tx.passwordResetToken.findUnique({
        where: { accountId: account.id },
      });
      if (previous && issued.getTime() - previous.createdAt.getTime() < 60000)
        throw new RequestError(
          429,
          "Wait one minute before creating another recovery link",
        );
      await tx.passwordResetToken.upsert({
        where: { accountId: account.id },
        create: { accountId: account.id, tokenHash, expiresAt },
        update: { tokenHash, expiresAt, createdAt: issued },
      });
      await notifyOrganization(tx, {
        organizationId: context.organizationId,
        actorId: context.userId,
        recipients: [context.userId, userId],
        title: "Password recovery link created",
        message:
          "The organization owner created a private recovery link. It expires in 30 minutes. Contact the owner if you did not request this.",
        href: `/org/${context.organizationId}/settings?tab=personal`,
      });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 30000,
    },
  );
  const url = new URL("/reset-password", origin);
  url.hash = `token=${token}`;
  return { url: url.toString(), expiresAt };
}
