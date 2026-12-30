import type { Prisma } from "@/lib/generated/prisma";
export function requestSnapshot(request: {
  title: string;
  description: string;
  amount: { toFixed: (n: number) => string };
  currency: string;
  neededBy: Date | null;
  items: Prisma.JsonValue | null;
  status: string;
  approvalStages: number;
  mainApproverId: string;
  secondApproverId: string | null;
}) {
  return {
    title: request.title,
    description: request.description,
    amount: request.amount.toFixed(2),
    currency: request.currency,
    neededBy: request.neededBy?.toISOString() ?? null,
    items: request.items,
    status: request.status,
    approvalStages: request.approvalStages,
    mainApproverId: request.mainApproverId,
    secondApproverId: request.secondApproverId,
  };
}
