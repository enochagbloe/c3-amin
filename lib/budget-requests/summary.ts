import { externalBudgetSummary } from "@/lib/external-budgets/summary";
import prisma from "@/lib/prisma";
import { Prisma } from "@/lib/generated/prisma";
import { visibility, type RequestContext } from "./access";
export async function budgetSummary(context: RequestContext) {
  const visible = visibility(context);
  const approvals: Prisma.BudgetRequestWhereInput = { OR: [{ mainApproverId: context.userId, status: "PENDING_MAIN",OR:[{approvalStages:2},{requesterId:{not:context.userId}}] }, { secondApproverId: context.userId, requesterId: { not: context.userId }, status: "PENDING_SECOND" }] };
  const cash: Prisma.BudgetRequestWhereInput = { ...(context.canManageCash?{}:{id:"no-cash-permission"}), status: "APPROVED", cashStatus: { in: ["NOT_RELEASED", "WITH_REVIEWER"] } };
  const receipts: Prisma.BudgetRequestWhereInput = { requesterId: context.userId, status: "APPROVED", cashStatus: "AWAITING_RECEIPT" };
  const select = { id: true, title: true, amount: true, currency: true, status: true, cashStatus: true, updatedAt: true } as const;
  const [approvalCount, cashCount, receiptCount, pending, tasks, recent] = await prisma.$transaction([
    prisma.budgetRequest.count({ where: { AND: [visible, approvals] } }),
    prisma.budgetRequest.count({ where: { AND: [visible, cash] } }),
    prisma.budgetRequest.count({ where: { AND: [visible, receipts] } }),
    prisma.budgetRequest.groupBy({ by: ["currency"], orderBy: { currency: "asc" }, where: { AND: [visible, { status: { in: ["PENDING_MAIN", "PENDING_SECOND"] } }] }, _sum: { amount: true } }),
    prisma.budgetRequest.findMany({ where: { AND: [visible, { OR: [approvals, cash, receipts] }] }, select, orderBy: { updatedAt: "asc" }, take: 10 }),
    prisma.budgetRequest.findMany({ where: { AND: [visible, { status: { in: ["APPROVED", "REJECTED"] } }] }, select, orderBy: { updatedAt: "desc" }, take: 5 }),
  ]);
  const external=await externalBudgetSummary(context);
  const totals=new Map(pending.map(group=>[group.currency,group._sum?.amount??new Prisma.Decimal(0)]));
  for(const group of external.pending)totals.set(group.currency,(totals.get(group.currency)??new Prisma.Decimal(0)).add(group._sum?.amount??0));
  return { externalApprovalCount:external.count, approvalCount:approvalCount+external.count, cashCount, receiptCount, pending:[...totals].map(([currency,amount])=>({currency,amount:String(amount)})), tasks:[...tasks,...external.tasks].sort((a,b)=>a.updatedAt.getTime()-b.updatedAt.getTime()).slice(0,10), recent:[...recent,...external.recent].sort((a,b)=>b.updatedAt.getTime()-a.updatedAt.getTime()).slice(0,5) };
}
