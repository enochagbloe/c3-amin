import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { payoutBatch, collectBatch } from "@/lib/cash-flow/batches";
type Context = { params: Promise<{ id: string; batchId: string }> };
export async function GET(_request: Request, { params }: Context) {
  return requestResponse(async () => {
    const { id, batchId } = await params;
    return payoutBatch(await organizationAccess(id), batchId);
  });
}
export async function POST(request: Request, { params }: Context) {
  return requestResponse(async () => {
    const { id, batchId } = await params;
    return collectBatch(
      await organizationAccess(id),
      batchId,
      await request.json(),
    );
  });
}
