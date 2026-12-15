import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { externalDetail,decideExternalBudget } from "@/lib/external-budgets/service";
type Context={params:Promise<{id:string;applicationId:string}>};
export async function GET(_request:Request,{params}:Context){return requestResponse(async()=>{const {id,applicationId}=await params;return externalDetail(await organizationAccess(id),applicationId);});}
export async function POST(request:Request,{params}:Context){return requestResponse(async()=>{const {id,applicationId}=await params;return decideExternalBudget(await organizationAccess(id),applicationId,await request.json());});}
