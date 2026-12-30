import RequestEditor from "@/components/budget-requests/RequestEditor";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string; requestId: string }>;
}) {
  const { id, requestId } = await params;
  return <RequestEditor organizationId={id} requestId={requestId} />;
}
