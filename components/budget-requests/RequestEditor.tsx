"use client";
import Link from "next/link";
import { useBudgetActivity } from "./useBudgetActivity";
import type { BudgetRequest } from "@/lib/budget-requests/types";
import RequestForm from "./RequestForm";
export default function RequestEditor({
  organizationId,
  requestId,
}: {
  organizationId: string;
  requestId: string;
}) {
  const { data, error } = useBudgetActivity<BudgetRequest>(
    `/api/organizations/${organizationId}/budget-requests/${requestId}`,
  );
  return (
    <main className="p-3 sm:p-6">
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>Loading request…</p>
      ) : data.canEdit ? (
        <RequestForm
          key={`${data.id}:${data.revision}`}
          organizationId={organizationId}
          initialRequest={data}
        />
      ) : (
        <div className="space-y-3">
          <p>
            This request cannot be edited. Only its requester can edit it before
            it is on a payout sheet or cash processing begins.
          </p>
          <Link
            className="underline"
            href={`/org/${organizationId}/budget-requests/${requestId}`}
          >
            Back to request
          </Link>
        </div>
      )}
    </main>
  );
}
