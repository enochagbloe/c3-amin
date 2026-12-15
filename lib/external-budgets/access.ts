import type { Prisma } from "@/lib/generated/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
export function externalVisibility(context:RequestContext):Prisma.ExternalBudgetApplicationWhereInput {return {organizationId:context.organizationId,...(context.isOwner?{}:{OR:[{reviewerId:context.userId},{finalApproverId:context.userId}]})};}
export function externalApprovals(userId:string,email:string):Prisma.ExternalBudgetApplicationWhereInput {return {OR:[{reviewerId:userId,status:"PENDING_MAIN"},{finalApproverId:userId,status:"PENDING_SECOND",email:{not:email.toLowerCase()}}]};}
