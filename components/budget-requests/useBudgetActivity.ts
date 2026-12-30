"use client";
import { useCallback, useEffect, useState } from "react";
import { peekPrivateCache } from "@/lib/client/private-cache";
import { useOptionalOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { budgetApi, BudgetApiError } from "@/lib/budget-requests/client";
export function useBudgetActivity<T>(endpoint: string) {
  const access = useOptionalOrganizationAccess();
  const cacheScope = access ? `${access.userId}:${access.organizationId}:${access.role}:${access.canReviewBudgets}:${access.canManageCash}:${access.canExportPaidExpenses}` : "";
  const key = `${cacheScope}:${endpoint}`;
  const [state,setState] = useState<{ key: string; data: T | null; error: string }>(() => ({key,data:peekPrivateCache<T>(endpoint,cacheScope),error:""}));
  const refresh = useCallback(async (signal?: AbortSignal, fresh = true) => {
    try { const data = await budgetApi<T>(endpoint,{signal},{fresh}); if(!signal?.aborted) setState({key,data,error:""}); }
    catch(error) {if((error as Error).name !== "AbortError" && !signal?.aborted) setState(previous => ({key,data:error instanceof BudgetApiError && [401,403,404].includes(error.status) ? null : previous.key === key ? previous.data : null,error:(error as Error).message}));}
  },[endpoint,key]);
  useEffect(() => {
    const controller = new AbortController(); setState(previous => ({key,data:peekPrivateCache<T>(endpoint,cacheScope) ?? (previous.key === key ? previous.data : null),error:""}));
    const update = () => { if(document.visibilityState !== "hidden") void refresh(controller.signal); };
    void refresh(controller.signal,false); const interval=window.setInterval(update,30000);
    window.addEventListener("focus",update);window.addEventListener("budget-activity",update);
    return () => {controller.abort();window.clearInterval(interval);window.removeEventListener("focus",update);window.removeEventListener("budget-activity",update);};
  },[endpoint,key,cacheScope,refresh]);
  return {data:state.key===key ? state.data : null,error:state.key===key ? state.error : "",refresh};
}
