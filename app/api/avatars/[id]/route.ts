import { auth } from "@/auth";
import prisma from "@/lib/prisma";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!session?.user?.id) return new Response(null, { status: 401, headers });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 404, headers });
  if (id !== session.user.id) {
    const shared = await prisma.organizationMember.findFirst({ where: { userId: id, organizationId: { in: (await prisma.organizationMember.findMany({ where: { userId: session.user.id }, select: { organizationId: true } })).map(row => row.organizationId) } }, select: { id: true } });
    if (!shared) return new Response(null, { status: 404, headers });
  }
  const user = await prisma.user.findUnique({ where: { id }, select: { image: true } });
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(user?.image ?? "");
  if (!match) return new Response(null, { status: 404, headers });
  return new Response(Buffer.from(match[2], "base64"), { headers: { ...headers, "Content-Type": `image/${match[1]}` } });
}
