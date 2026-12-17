import CashShortcut from "@/components/cash-flow/CashShortcut";
import ExternalBudgetShortcut from "@/components/external-budgets/ExternalBudgetShortcut";
import ApprovalAttention from '@/components/budget-requests/ApprovalAttention';
import {organizationAccess} from '@/lib/organizations/access';
import FinanceDashboard from '@/components/organizations/FinanceDashboard';
import MemberDashboard from '@/components/organizations/MemberDashboard';
export default async function Page({params}:{params:Promise<{id:string}>}) {
 const {id}=await params; const access=await organizationAccess(id);
 return <div className="space-y-6"><CashShortcut/><ApprovalAttention/><ExternalBudgetShortcut/>{access.canFinance ? <FinanceDashboard/> : <MemberDashboard organizationId={id} canReview={access.canReviewBudgets}/>}</div>;
}
