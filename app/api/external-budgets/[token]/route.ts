import { requestResponse } from "@/lib/budget-requests/http";
import { publicPortal,submitExternalBudget } from "@/lib/external-budgets/service";
import { RequestError,ForbiddenError } from "@/lib/http.error";
type Context={params:Promise<{token:string}>};
export async function GET(_request:Request,{params}:Context){return requestResponse(async()=>publicPortal((await params).token));}
export async function POST(request:Request,{params}:Context){return requestResponse(async()=>{
 const origin=process.env.AUTH_URL;if(!origin||request.headers.get("origin")!==new URL(origin).origin)throw new ForbiddenError("Submit this form from the budget portal");
 if(!request.headers.get("content-type")?.startsWith("application/json"))throw new RequestError(415,"Use the budget request form");
 if(Number(request.headers.get("content-length")??0)>64000)throw new RequestError(413,"This submission is too large");
 const body=await request.text();if(body.length>64000)throw new RequestError(413,"This submission is too large");
 return submitExternalBudget((await params).token,JSON.parse(body));
},201);}
