import { requestResponse } from "@/lib/budget-requests/http";
import { organizationAccess } from "@/lib/organizations/access";
import { closeExternalLink } from "@/lib/external-budgets/service";
export async function DELETE(_request:Request,{params}:{params:Promise<{id:string;linkId:string}>}){return requestResponse(async()=>{const {id,linkId}=await params;return closeExternalLink(await organizationAccess(id),linkId);});}
