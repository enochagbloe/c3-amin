import { organizationAccess } from "@/lib/organizations/access";
import { requestResponse } from "@/lib/budget-requests/http";
type Context = { params: Promise<{ id: string }> };
import {
  reportSettings,
  updateReportSettings,
} from "@/lib/expense-reports/service";
export async function GET(_request: Request, { params }: Context) {
  return requestResponse(async () =>
    reportSettings(await organizationAccess((await params).id)),
  );
}
export async function PUT(request: Request, { params }: Context) {
  return requestResponse(async () =>
    updateReportSettings(
      await organizationAccess((await params).id),
      await request.json(),
    ),
  );
}
