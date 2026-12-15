import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { manageExternalBudgets,createExternalLink } from "@/lib/external-budgets/service";
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,{params}:Context){return requestResponse(async()=>manageExternalBudgets(await organizationAccess((await params).id),new URL(request.url).searchParams.get("page")??undefined));}
export async function POST(request:Request,{params}:Context){return requestResponse(async()=>createExternalLink(await organizationAccess((await params).id),await request.json()),201);}
