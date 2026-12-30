"use client";
import { createContext, useContext, useLayoutEffect } from "react";
import { setPrivateCacheScope } from "@/lib/client/private-cache";
import type { OrganizationAccess } from "@/lib/organizations/access";
const Context = createContext<OrganizationAccess | null>(null);
export function OrganizationAccessProvider({
  access,
  children,
}: {
  access: OrganizationAccess;
  children: React.ReactNode;
}) {
  useLayoutEffect(() => { setPrivateCacheScope(`${access.userId}:${access.organizationId}:${access.role}:${access.canReviewBudgets}:${access.canManageCash}:${access.canExportPaidExpenses}`); }, [access.userId,access.organizationId,access.role,access.canReviewBudgets,access.canManageCash,access.canExportPaidExpenses]);
  return <Context.Provider value={access}>{children}</Context.Provider>;
}
export function useOptionalOrganizationAccess() { return useContext(Context); }
export function useOrganizationAccess() {
  const access = useContext(Context);
  if (!access) throw new Error("Organization access context is missing");
  return access;
}
