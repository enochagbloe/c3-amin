import { requestResponse } from "@/lib/budget-requests/http";
import { requireOrganizationOwner } from "@/lib/organizations/access";
import { createMemberResetLink } from "@/lib/password-reset/member-link";
import { ForbiddenError } from "@/lib/http.error";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return requestResponse(async () => {
    if (
      request.headers.get("origin") !==
      new URL(process.env.AUTH_URL || request.url).origin
    )
      throw new ForbiddenError("Open recovery from this application");
    return createMemberResetLink(
      await requireOrganizationOwner((await params).id),
      await request.json(),
    );
  }, 201);
}
