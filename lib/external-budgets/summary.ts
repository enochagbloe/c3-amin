import prisma from "@/lib/prisma";
import type { RequestContext } from "@/lib/budget-requests/access";
import { externalVisibility,externalApprovals } from "./access";
export async function externalBudgetSummary(context:RequestContext){const visible=externalVisibility(context);const [count,tasks,pending,recent]=await prisma.$transaction([
 prisma.externalBudgetApplication.count({where:{AND:[visible,externalApprovals(context.userId,context.email)]}}),
 prisma.externalBudgetApplication.findMany({where:{AND:[visible,externalApprovals(context.userId,context.email)]},select:{id:true,name:true,department:true,amount:true,currency:true,status:true,updatedAt:true},orderBy:{updatedAt:"asc"},take:10}),
 prisma.externalBudgetApplication.groupBy({by:["currency"],orderBy:{currency:"asc"},where:{AND:[visible,{status:{in:["PENDING_MAIN","PENDING_SECOND"]}}]},_sum:{amount:true}}),
 prisma.externalBudgetApplication.findMany({where:{AND:[visible,{status:{in:["APPROVED","REJECTED"]}}]},select:{id:true,name:true,department:true,amount:true,currency:true,status:true,updatedAt:true},orderBy:{updatedAt:"desc"},take:5}),
 ]);const map=(item:typeof tasks[number])=>({...item,title:`External: ${item.name} · ${item.department}`,external:true,href:`/org/${context.organizationId}/external-budgets/${item.id}`});return {count,tasks:tasks.map(map),pending,recent:recent.map(map)};}
