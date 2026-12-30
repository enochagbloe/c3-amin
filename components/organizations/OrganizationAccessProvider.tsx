"use client";
import { createContext, Fragment, useContext, useLayoutEffect } from "react";
import { getPrivateCacheScope, setPrivateCacheScope } from "@/lib/client/private-cache";
import type { OrganizationAccess } from "@/lib/organizations/access";
const Context = createContext<OrganizationAccess | null>(null);
export function OrganizationAccessProvider({
  access,
  children,
}: {
  access: OrganizationAccess;
  children: React.ReactNode;
}) {
  const scope = `${access.userId}:${access.organizationId}:${access.role}:${access.canReviewBudgets}:${access.canManageCash}:${access.canExportPaidExpenses}`;
  useLayoutEffect(() => {
    setPrivateCacheScope(scope);
    return () => {
      if (getPrivateCacheScope() === scope) setPrivateCacheScope("");
    };
  }, [scope]);
  // A different workspace must never inherit drafts, panels or loaded rows.
  // Keep ordinary navigation within the same workspace mounted.
  return <Context.Provider value={access}><Fragment key={scope}>{children}</Fragment></Context.Provider>;
}
export function useOptionalOrganizationAccess() { return useContext(Context); }
export function useOrganizationAccess() {
  const access = useContext(Context);
  if (!access) throw new Error("Organization access context is missing");
  return access;
}
