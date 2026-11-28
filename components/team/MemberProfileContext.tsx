"use client";
import { createContext, useContext } from "react";
export const MemberProfileContext = createContext<((id: string) => void) | null>(null);
export function useMemberProfile() { return useContext(MemberProfileContext); }
export function MemberProfileLink({ userId, children, className, onOpen }: { userId: string; children: React.ReactNode; className?: string; onOpen?: () => void }) {
 const open = useMemberProfile();
 return <button type="button" className={className} aria-haspopup="dialog" onClick={() => {onOpen?.();open?.(userId);}}>{children}</button>;
}
