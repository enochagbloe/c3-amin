import { redirect } from "next/navigation";
export default async function Page({ params }: { params: Promise<{ id: string; userId: string }> }) { const {id,userId}=await params; redirect(`/org/${id}/dashboard?member=${encodeURIComponent(userId)}`); }
