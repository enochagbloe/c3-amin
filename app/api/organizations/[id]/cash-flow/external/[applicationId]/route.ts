import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { externalCashAction } from "@/lib/cash-flow/external-receipts";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string; applicationId: string }> },
) {
  return requestResponse(async () => {
    const { id, applicationId } = await params;
    return externalCashAction(
      await organizationAccess(id),
      applicationId,
      await request.json(),
    );
  });
}
