import { requestResponse } from "@/lib/budget-requests/http";
import {
  receiptView,
  confirmExternalReceipt,
} from "@/lib/cash-flow/external-receipts";
import { ForbiddenError, RequestError } from "@/lib/http.error";
type Context = { params: Promise<{ token: string }> };
export async function GET(_request: Request, { params }: Context) {
  return requestResponse(async () => receiptView((await params).token));
}
export async function POST(request: Request, { params }: Context) {
  return requestResponse(async () => {
    if (
      !process.env.AUTH_URL ||
      request.headers.get("origin") !== new URL(process.env.AUTH_URL).origin
    )
      throw new ForbiddenError();
    const body = await request.text();
    if (body.length > 1000) throw new RequestError(413, "Request too large");
    return confirmExternalReceipt((await params).token, JSON.parse(body));
  });
}
