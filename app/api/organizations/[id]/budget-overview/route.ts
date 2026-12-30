import { organizationAccess } from "@/lib/organizations/access";
import { organizationBudgetOverview } from "@/lib/organizations/budget-overview";
import { requestResponse } from "@/lib/budget-requests/http";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return requestResponse(async () =>
    organizationBudgetOverview(
      await organizationAccess((await params).id),
      Object.fromEntries(new URL(request.url).searchParams),
    ),
  );
}
