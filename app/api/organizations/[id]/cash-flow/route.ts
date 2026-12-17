import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { cashWorkspace, createPayoutBatch } from "@/lib/cash-flow/batches";
type Context = { params: Promise<{ id: string }> };
export async function GET(_request: Request, { params }: Context) {
  return requestResponse(async () =>
    cashWorkspace(await organizationAccess((await params).id)),
  );
}
export async function POST(request: Request, { params }: Context) {
  return requestResponse(
    async () =>
      createPayoutBatch(
        await organizationAccess((await params).id),
        await request.json(),
      ),
    201,
  );
}
