import { clearPrivateCache, readPrivateCache } from "@/lib/client/private-cache";
export class BudgetApiError extends Error { constructor(message: string, public status: number) { super(message); this.name = "BudgetApiError"; } }
export async function budgetApi<T>(url: string, init?: RequestInit, options?: { fresh?: boolean }): Promise<T> {
 const read = !init?.method || init.method.toUpperCase() === "GET";
 const load = async () => {
   const response = await fetch(url, { ...init, signal: read ? AbortSignal.timeout(20000) : init?.signal, cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
   const result = await response.json().catch(() => null);
   if (!response.ok || !result?.success) throw new BudgetApiError(result?.error?.message || (response.status === 401 ? "Your session has expired. Please sign in again." : "Unable to load this page. Please try again."),response.status);
   return result.data as T;
 };
 const data = read && !url.includes("/cash-flow") && !url.includes("/paid-expenses") ? await readPrivateCache(url,load,options?.fresh) : await load();
 if(init?.signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
 if(!read && !url.endsWith("/recents")) { clearPrivateCache(); if(typeof window !== "undefined") window.dispatchEvent(new Event("budget-activity")); }
 return data;
}
export const budgetEndpoint = (organizationId: string) => `/api/organizations/${organizationId}/budget-requests`;
