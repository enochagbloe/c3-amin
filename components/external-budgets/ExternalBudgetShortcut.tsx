"use client";
import Link from "next/link";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
export default function ExternalBudgetShortcut(){const access=useOrganizationAccess();const {data}=useBudgetActivity<{externalApprovalCount:number}>(`/api/organizations/${access.organizationId}/budget-requests/summary`);if(!access.canReviewBudgets)return null;return <Link href={`/org/${access.organizationId}/external-budgets`} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"><span className="font-medium">External budget requests{data?.externalApprovalCount?` · ${data.externalApprovalCount} need your approval`:""}</span><span className="text-muted-foreground">Open requests and seven-day links →</span></Link>;}
