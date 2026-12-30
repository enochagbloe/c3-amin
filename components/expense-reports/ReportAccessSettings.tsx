"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { budgetApi } from "@/lib/budget-requests/client";
import { Button } from "@/components/ui/button";
type Settings = { reportMasterAccess: boolean; reportCashierAccess: boolean };
export default function ReportAccessSettings({
  organizationId,
}: {
  organizationId: string;
}) {
  const endpoint = `/api/organizations/${organizationId}/paid-report-settings`,
    router = useRouter(),
    { data, error, refresh } = useBudgetActivity<Settings>(endpoint);
  const [draft, setDraft] = useState<Settings | null>(null),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState("");
  const values = draft ?? data;
  async function save() {
    if (!values) return;
    setBusy(true);
    setIssue("");
    try {
      await budgetApi(endpoint, {
        method: "PUT",
        body: JSON.stringify(values),
      });
      setDraft(null);
      await refresh();
      router.refresh();
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-6 space-y-4 bg-muted/20 p-6">
      <div>
        <h3 className="font-semibold">Paid expense reports</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Choose who can view and export paid Excel reports from Expenses. The
          owner always has access. This does not grant income, analytics or
          private bank-workspace access.
        </p>
      </div>
      {values && (
        <>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked disabled />
            Organization owner
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={values.reportMasterAccess}
              disabled={busy}
              onChange={(e) =>
                setDraft({ ...values, reportMasterAccess: e.target.checked })
              }
            />
            Assigned master approver
          </label>
          <label className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={values.reportCashierAccess}
              disabled={busy}
              onChange={(e) =>
                setDraft({ ...values, reportCashierAccess: e.target.checked })
              }
            />
            Assigned cashier / cash officer
          </label>
          <Button onClick={() => void save()} disabled={busy || !draft}>
            {busy ? "Saving…" : "Save report access"}
          </Button>
        </>
      )}
      {(error || issue) && (
        <p role="alert" className="text-sm text-destructive">
          {error || issue}
        </p>
      )}
    </section>
  );
}
