import { requestResponse } from "@/lib/budget-requests/http";
import { organizationMemberProfile } from "@/lib/organizations/member-profile";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; userId: string }> }) {
 return requestResponse(async () => { const { id, userId } = await params; return organizationMemberProfile(id,userId); });
}
