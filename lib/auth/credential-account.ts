import prisma from "@/lib/prisma";

// Legacy records can differ only by email capitalization. Resolve the same
// account for sign-in and recovery; an orphan must not shadow a member.
export async function credentialAccount(email: string) {
  const accounts = await prisma.account.findMany({
    where: { provider: "credentials", password: { not: null }, user: { email: { equals: email.trim(), mode: "insensitive" } } },
    include: { user: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
  const active = accounts.filter(account => account.user.status === "active");
  const memberships = active.length ? await prisma.organizationMember.findMany({
    where: { userId: { in: active.map(account => account.userId) } },
    select: { userId: true },
  }) : [];
  const members = new Set(memberships.map(member => member.userId));
  return active.find(account => members.has(account.userId)) ?? active[0] ?? accounts[0] ?? null;
}
