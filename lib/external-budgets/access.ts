import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
export function externalVisibility(context:RequestContext):Prisma.ExternalBudgetApplicationWhereInput {return {organizationId:context.organizationId,...(context.isOwner?{}:{OR:[{reviewerId:context.userId},{finalApproverId:context.userId},...(context.canManageCash?[{status:"APPROVED" as const}]:[])]})};}
export function externalApprovals(userId:string,email:string):Prisma.ExternalBudgetApplicationWhereInput {return {OR:[{reviewerId:userId,status:"PENDING_MAIN",OR:[{approvalStages:2},{email:{not:email.toLowerCase()}}]},{finalApproverId:userId,status:"PENDING_SECOND",email:{not:email.toLowerCase()}}]};}
