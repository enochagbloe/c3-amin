import { organizationAccess } from "@/lib/organizations/access";
import { notFound } from "next/navigation";
import PayoutSheet from "@/components/cash-flow/PayoutSheet";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string; batchId: string }>;
}) {
  const { id, batchId } = await params;
  const access = await organizationAccess(id);
  if (!access.canManageCash) notFound();
  return <PayoutSheet batchId={batchId} />;
}
