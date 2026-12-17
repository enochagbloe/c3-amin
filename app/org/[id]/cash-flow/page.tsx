import { organizationAccess } from "@/lib/organizations/access";
import { notFound } from "next/navigation";
import CashWorkspace from "@/components/cash-flow/CashWorkspace";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const access = await organizationAccess((await params).id);
  if (!access.canManageCash) notFound();
  return <CashWorkspace />;
}
