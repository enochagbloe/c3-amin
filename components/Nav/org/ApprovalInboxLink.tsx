"use client";
import Link from "next/link";
import { CheckCheck } from "lucide-react";
import { SheetClose } from "@/components/ui/sheet";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { cn } from "@/lib/utils";
export default function ApprovalInboxLink({ collapsed, mobile, active }: { collapsed: boolean; mobile: boolean; active: boolean }) {
 const access = useOrganizationAccess();
 const { data } = useBudgetActivity<{approvalCount:number}>(`/api/organizations/${access.organizationId}/budget-requests/summary`);
 const count = data?.approvalCount ?? 0;
 const label = `Assigned approvals${count ? `, ${count} pending` : ""}`;
 const link = <Link href={`/org/${access.organizationId}/budget-requests?scope=inbox`} aria-label={label} aria-current={active ? "page" : undefined} title={collapsed ? label : undefined} className={cn("relative flex min-h-8 items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",active && "bg-accent text-foreground", collapsed && "justify-center")}><CheckCheck className="size-4 shrink-0"/>{!collapsed && <span className="min-w-0 flex-1 truncate">Assigned approvals</span>}{count > 0 && <span className={cn("flex min-w-5 items-center justify-center rounded-sm bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground",collapsed ? "absolute -right-0.5 -top-1 h-4 min-w-4" : "h-5")}>{count > 99 ? "99+" : count}</span>}</Link>;
 return mobile ? <SheetClose asChild>{link}</SheetClose> : link;
}
