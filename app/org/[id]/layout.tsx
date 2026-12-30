import { MemberProfileProvider } from "@/components/team/MemberProfileProvider";
import OrgSidebar from "@/components/Nav/org/OrgSidebar";
import OrgNavBar from "@/components/Nav/org/orgNavBar";
import { OrganizationAccessProvider } from "@/components/organizations/OrganizationAccessProvider";
import { organizationAccess } from "@/lib/organizations/access";
import { UnauthorizedError } from "@/lib/http.error";
import { notFound, redirect } from "next/navigation";
export default async function OrgLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  let access;
  try {
    access = await organizationAccess((await params).id);
  } catch (error) {
    if (error instanceof UnauthorizedError) redirect("/sign-in");
    notFound();
  }
  return (
    <OrganizationAccessProvider key={`${access.userId}:${access.organizationId}`} access={access}><MemberProfileProvider>
      <main className="relative flex h-svh overflow-hidden">
          <OrgSidebar orgName={access.organizationName} />
          <div className="flex h-svh min-w-0 flex-1 flex-col">
          <OrgNavBar userId={access.userId} name={access.name} orgName={access.organizationName} />
          <section className="app-content relative min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-8 [scrollbar-gutter:stable] sm:px-6 lg:px-8">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </section>
        </div>
      </main>
    </MemberProfileProvider></OrganizationAccessProvider>
  );
}
