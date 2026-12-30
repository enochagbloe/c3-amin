import { organizationAccess } from "@/lib/organizations/access";
import { requestResponse } from "@/lib/budget-requests/http";
type Context = { params: Promise<{ id: string }> };
import { paidExpenseReport } from "@/lib/expense-reports/service";
export async function GET(request: Request, { params }: Context) {
  return requestResponse(async () =>
    paidExpenseReport(
      await organizationAccess((await params).id),
      Object.fromEntries(new URL(request.url).searchParams),
    ),
  );
}
