import { organizationAccess } from "@/lib/organizations/access";
import { requestResponse } from "@/lib/budget-requests/http";
type Context = { params: Promise<{ id: string }> };
import { updateReportDetails } from "@/lib/expense-reports/service";
export async function PUT(request: Request, { params }: Context) {
  return requestResponse(async () =>
    updateReportDetails(
      await organizationAccess((await params).id),
      await request.json(),
    ),
  );
}
