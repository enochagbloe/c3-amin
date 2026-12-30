import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
import { RequestError } from "@/lib/http.error";
import { paymentReportSchema, allocationsMatch } from "./validation";
export async function savePaymentReport(
  tx: Prisma.TransactionClient,
  context: RequestContext,
  kind: "member" | "external",
  id: string,
  amount: string,
  input: unknown,
) {
  const data = paymentReportSchema.parse(input);
  if (!allocationsMatch(data, amount))
    throw new RequestError(
      400,
      "The payment split must equal the full approved amount",
    );
  const fields = {
    organizationId: context.organizationId,
    pcv: data.pcv,
    code: data.code,
    comments: data.comments,
    allocations: data.allocations,
    recordedById: context.userId,
    recordedByName: context.name,
  };
  return tx.cashReportDetails.upsert({
    where:
      kind === "member" ? { requestId: id } : { externalApplicationId: id },
    create: {
      ...fields,
      ...(kind === "member"
        ? { requestId: id }
        : { externalApplicationId: id }),
    },
    update: fields,
  });
}
