import ExternalBudgetDetail from "@/components/external-budgets/ExternalBudgetDetail";
export default async function Page({params}:{params:Promise<{applicationId:string}>}){return <ExternalBudgetDetail applicationId={(await params).applicationId}/>;}
