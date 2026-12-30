import { organizationAccess } from "@/lib/organizations/access";
import { UnauthorizedError } from "@/lib/http.error";
import { redirect } from "next/navigation";
export default async function Layout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let access;
  try {
    access = await organizationAccess(id);
  } catch (error) {
    if (error instanceof UnauthorizedError) redirect("/sign-in");
    redirect(`/org/${id}/budget-requests`);
  }
  if (!access.canFinance && !access.canExportPaidExpenses)
    redirect(`/org/${id}/budget-requests`);
  return children;
}
