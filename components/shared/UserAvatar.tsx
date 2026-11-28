"use client";
import { MemberProfileLink } from "@/components/team/MemberProfileContext";
import { useOptionalOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useEffect, useState } from "react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
export default function UserAvatar({ name, userId, image, className, linked = true, onNavigate }: { linked?: boolean; onNavigate?: () => void; name?: string | null; userId?: string | null; image?: string | null; className?: string }) {
  const access = useOptionalOrganizationAccess();
  const [revision, setRevision] = useState(0);
  useEffect(() => { const update = () => setRevision(value => value + 1); window.addEventListener("profile-avatar", update); return () => window.removeEventListener("profile-avatar", update); }, []);
  const initials = (name?.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word => Array.from(word)[0]).join("") || "?").toUpperCase();
  const src = image !== undefined ? image || undefined : userId ? `/api/avatars/${userId}?v=${revision}` : undefined;
  const avatar = <Avatar className={cn("size-8 text-xs", className)} aria-label={`${name || "Member"} avatar`}><AvatarImage src={src} alt="" className="object-cover" /><AvatarFallback>{initials}</AvatarFallback></Avatar>;
  return linked && userId && access ? <MemberProfileLink userId={userId} onOpen={onNavigate} className="shrink-0 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"><span className="sr-only">View {name || "member"} profile</span>{avatar}</MemberProfileLink> : avatar;
}
