import { RequestError } from "@/lib/http.error";
import { publicPortal } from "@/lib/external-budgets/service";
import PublicBudgetForm from "@/components/external-budgets/PublicBudgetForm";
export const dynamic="force-dynamic";
export const metadata={title:"External budget request",robots:{index:false,follow:false},referrer:"no-referrer"};
export default async function Page({params}:{params:Promise<{token:string}>}){const {token}=await params;let portal;try{portal=await publicPortal(token);}catch(error){const closed=error instanceof RequestError&&error.statusCode===410;return <main className="mx-auto max-w-xl space-y-4 px-6 py-20"><h1 className="text-2xl font-semibold">{closed?"Budget portal closed":"Budget portal unavailable"}</h1><p className="text-sm text-muted-foreground">This link may be invalid, closed or expired. Request a new link from the organization’s budget reviewer.</p></main>;}return <PublicBudgetForm token={token} portal={{...portal,expiresAt:portal.expiresAt.toISOString()}}/>;}
