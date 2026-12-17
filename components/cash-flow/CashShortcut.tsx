"use client";
import Link from "next/link";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
export default function CashShortcut() {
  const access = useOrganizationAccess();
  return access.canManageCash ? (
    <Link
      className="block bg-muted/30 p-4 text-sm font-semibold hover:underline"
      href={`/org/${access.organizationId}/cash-flow`}
    >
      Open your private cash processing workspace →
    </Link>
  ) : null;
}
