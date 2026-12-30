"use client";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { budgetApi } from "@/lib/budget-requests/client";
import { budgetAmount } from "@/lib/budget-requests/types";
import {
  emptyPaymentReport,
  paymentReportSchema,
  allocationsMatch,
  cents,
  type PaymentReportInput,
} from "@/lib/expense-reports/validation";
import PaymentReportFields from "./PaymentReportFields";
type Row = {
  kind: "member" | "external";
  id: string;
  name: string;
  purpose: string;
  title: string;
  amount: string;
  currency: string;
  paidAt: string;
  receiptConfirmed: boolean;
  details:
    | (PaymentReportInput & { recordedByName: string; updatedAt: string })
    | null;
};
type Report = {
  organizationName: string;
  from: string;
  to: string;
  currency: string;
  status: "PAID";
  rows: Row[];
  missingDetails: number;
};
function week(day: string) {
  const date = new Date(day + "T00:00:00Z");
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  const from = date.toISOString().slice(0, 10);
  date.setUTCDate(date.getUTCDate() + 6);
  return { from, to: date.toISOString().slice(0, 10) };
}
export default function PaidExpenseReport({
  organizationId,
}: {
  organizationId: string;
}) {
  const access = useOrganizationAccess(),
    today = new Date().toISOString().slice(0, 10),
    initial = week(today)!;
  const [from, setFrom] = useState(initial.from),
    [to, setTo] = useState(initial.to),
    [mode, setMode] = useState("week"),
    [currency, setCurrency] = useState("GHS"),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState("");
  const endpoint = `/api/organizations/${organizationId}/paid-expenses?${new URLSearchParams({ from, to, currency })}`;
  const { data, error, refresh } = useBudgetActivity<Report>(endpoint);
  const [editing, setEditing] = useState<Row | null>(null),
    [draft, setDraft] = useState<PaymentReportInput>(emptyPaymentReport);
  async function download() {
    setBusy(true);
    setIssue("");
    try {
      const url = endpoint.replace("/paid-expenses?", "/paid-expenses/export?");
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) {
        const e = await r.json();
        throw new Error(e.error?.message || "Unable to export this period");
      }
      const objectUrl = URL.createObjectURL(await r.blob()),
        link = document.createElement("a");
      link.href = objectUrl;
      link.download = `paid-expenses-${from}-${to}-${currency}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!editing) return;
    const parsed = paymentReportSchema.safeParse(draft);
    if (!parsed.success) {
      setIssue(parsed.error.issues[0].message);
      return;
    }
    if (!allocationsMatch(parsed.data, editing.amount)) {
      setIssue("The split must equal the full approved amount.");
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      await budgetApi(
        `/api/organizations/${organizationId}/paid-expenses/details`,
        {
          method: "PUT",
          body: JSON.stringify({
            kind: editing.kind,
            id: editing.id,
            report: parsed.data,
          }),
        },
      );
      setEditing(null);
      void refresh();
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!access.canExportPaidExpenses) return null;
  const total =
    data?.rows.reduce((sum, r) => sum + cents(r.amount), BigInt(0)) ??
    BigInt(0);
  const totalText = `${currency} ${new Intl.NumberFormat("en").format(total / BigInt(100))}.${(total % BigInt(100)).toString().padStart(2, "0")}`;
  return (
    <section className="mb-8 space-y-5 bg-muted/20 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Paid expense report</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
            Only budgets the cashier has confirmed handing over are included.
            Approval or bank collection alone is excluded. Requester receipt
            confirmation is tracked separately.
          </p>
        </div>
        <Button
          disabled={busy || !data?.rows.length || Boolean(data?.missingDetails)}
          onClick={() => void download()}
        >
          {busy ? "Working…" : "Export paid Excel"}
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <Label htmlFor="paid-period">Period</Label>
          <select
            id="paid-period"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value);
              setPage(1);
              if (e.target.value === "week") {
                const range = week(from);
                if (range) {
                  setFrom(range.from);
                  setTo(range.to);
                }
              }
            }}
            className="mt-1 block h-10 border bg-background px-3 text-sm"
          >
            <option value="week">Weekly · Sunday–Saturday</option>
            <option value="dates">Date range</option>
          </select>
        </div>
        {mode === "week" ? (
          <div>
            <Label htmlFor="paid-week">A date in the week</Label>
            <Input
              id="paid-week"
              type="date"
              value={from}
              onChange={(e) => {
                const range = week(e.target.value);
                if (range) {
                  setFrom(range.from);
                  setTo(range.to);
                  setPage(1);
                }
              }}
            />
          </div>
        ) : (
          <>
            <div>
              <Label htmlFor="paid-from">From</Label>
              <Input
                id="paid-from"
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div>
              <Label htmlFor="paid-to">To</Label>
              <Input
                id="paid-to"
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>
          </>
        )}
        <div>
          <Label htmlFor="paid-currency">Currency</Label>
          <Input
            id="paid-currency"
            value={currency}
            maxLength={3}
            className="w-24"
            onChange={(e) => {
              setCurrency(e.target.value.toUpperCase());
              setPage(1);
            }}
          />
        </div>
        <Button variant="ghost" onClick={() => void refresh()}>
          Refresh report
        </Button>
      </div>
      <p className="text-sm">
        {from} to {to} · <strong>PAID</strong> · {data?.rows.length ?? 0}{" "}
        payments · <strong>{totalText}</strong>
      </p>
      {data?.missingDetails ? (
        <p className="text-sm text-destructive">
          {data.missingDetails} paid payments need allocation details. The
          cashier must complete them before Excel export; amounts are never
          guessed.
        </p>
      ) : null}
      {!editing && (error || issue) && (
        <p role="alert" className="text-sm text-destructive">
          {error || issue}
        </p>
      )}
      {!data && !error ? (
        <p>Loading paid payments…</p>
      ) : data?.rows.length ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-2">Paid date</th>
                  <th className="p-2">Name</th>
                  <th className="p-2">Amount</th>
                  <th className="p-2">Purpose</th>
                  <th className="p-2">Receipt</th>
                  <th className="p-2">Report details</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.slice((page - 1) * 50, page * 50).map((row) => (
                  <tr key={row.kind + row.id} className="border-t">
                    <td className="whitespace-nowrap p-2">
                      {row.paidAt.slice(0, 10)}
                    </td>
                    <td className="p-2">{row.name}</td>
                    <td className="whitespace-nowrap p-2">
                      {budgetAmount(row.amount, row.currency)}
                    </td>
                    <td className="min-w-52 p-2">{row.purpose}</td>
                    <td className="p-2">
                      {row.receiptConfirmed
                        ? "Confirmed"
                        : "Awaiting requester"}
                    </td>
                    <td className="p-2">
                      {row.details ? (
                        <span className="text-xs">
                          Saved by {row.details.recordedByName}
                        </span>
                      ) : (
                        <span className="text-xs">Missing allocation</span>
                      )}
                      {access.canManageCash && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mt-2 block"
                          onClick={() => {
                            setEditing(row);
                            setDraft(
                              row.details
                                ? {
                                    pcv: row.details.pcv,
                                    code: row.details.code,
                                    comments: row.details.comments,
                                    allocations: row.details.allocations,
                                  }
                                : emptyPaymentReport(),
                            );
                            setIssue("");
                          }}
                        >
                          {row.details
                            ? "Edit payment details"
                            : "Add payment details"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.rows.length > 50 && (
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="text-sm">
                Page {page} of {Math.ceil(data.rows.length / 50)}
              </span>
              <Button
                variant="outline"
                disabled={page * 50 >= data.rows.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          No cashier-confirmed payments in this period and currency. Approved
          budgets appear here after bank collection and recorded handover.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        This paid report follows cashier handover. The expense ledger records
        budgets only after requester receipt confirmation.
      </p>
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setEditing(null);
            setIssue("");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Payment details · {editing?.name}</DialogTitle>
          </DialogHeader>
          <p>
            {editing && budgetAmount(editing.amount, editing.currency)} · The
            original purpose and amount cannot be edited here.
          </p>
          <PaymentReportFields
            value={draft}
            onChange={setDraft}
            disabled={busy}
            prefix="edit-payment"
          />
          {issue && (
            <p role="alert" className="text-sm text-destructive">
              {issue}
            </p>
          )}
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save payment details"}
          </Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
