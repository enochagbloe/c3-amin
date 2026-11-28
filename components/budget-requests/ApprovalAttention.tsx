"use client";
import Link from "next/link";
import { CheckCheck, ArrowRight } from "lucide-react";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "./useBudgetActivity";
export default function ApprovalAttention({ compact = false, collapsed = false }: { compact?: boolean; collapsed?: boolean }) {
 const access = useOrganizationAccess();
 const { data } = useBudgetActivity<{ approvalCount: number }>(`/api/organizations/${access.organizationId}/budget-requests/summary`);
 if (!data?.approvalCount) return null;
 const label = `${data.approvalCount} budget ${data.approvalCount === 1 ? "request needs" : "requests need"} your approval`;
 return <Link href={`/org/${access.organizationId}/budget-requests?scope=inbox`} aria-label={label} className={compact ? "flex items-center gap-2 rounded-sm bg-primary px-3 py-2 text-sm font-medium text-primary-foreground" : "flex flex-wrap items-center justify-between gap-4 bg-primary/10 p-4 text-foreground"}><span className="flex items-center gap-3"><CheckCheck className="size-5 shrink-0" /><span>{compact ? <span className="flex items-center gap-2">{!collapsed && <span>Needs approval</span>}<span className="tabular-nums">{data.approvalCount}</span><span className="sr-only"> pending approvals</span></span> : <><strong className="block">{label}</strong><span className="mt-1 block text-sm text-muted-foreground">Open your approval inbox to review and record a decision.</span></>}</span></span>{!compact && <span className="flex items-center gap-2 text-sm font-semibold">Review requests<ArrowRight className="size-4" /></span>}</Link>;
}
