"use client";
import { readBudgetItems } from "@/lib/budget-requests/items";
import Link from "next/link";
import { useState } from "react";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { budgetApi } from "@/lib/budget-requests/client";
import {
  budgetAmount,
  cashLabels,
  type CashStatus,
} from "@/lib/budget-requests/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
type Item = {
  id: string;
  recipientName: string;
  title: string;
  amount: string;
  currency: string;
  approvalEvidence: {
    stages: number;
    revision?: number;
    items?: unknown;
    approvals: { name: string; stage: string; date: string }[];
  };
  request: { cashStatus: CashStatus } | null;
  externalApplication: { cashStatus: CashStatus } | null;
};
type Sheet = {
  id: string;
  reference: string;
  organizationName: string;
  createdByName: string;
  createdAt: string;
  collectedAt: string | null;
  bankReference: string | null;
  items: Item[];
};
export default function PayoutSheet({ batchId }: { batchId: string }) {
  const access = useOrganizationAccess(),
    endpoint = `/api/organizations/${access.organizationId}/cash-flow/batches/${batchId}`;
  const { data, error, refresh } = useBudgetActivity<Sheet>(endpoint);
  const [reference, setReference] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState("");
  async function collect() {
    setBusy(true);
    setIssue("");
    try {
      await budgetApi(endpoint, {
        method: "POST",
        body: JSON.stringify({ reference }),
      });
      setConfirmed(false);
      void refresh();
    } catch (error) {
      setIssue((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!access.canManageCash)
    return (
      <p role="alert">
        Only the assigned cash officer can open this bank authorization.
      </p>
    );
  const totals = new Map<string, bigint>();
  for (const item of data?.items ?? []) {
    const [whole, fraction = ""] = item.amount.split(".");
    totals.set(
      item.currency,
      (totals.get(item.currency) ?? BigInt(0)) +
        BigInt(whole) * BigInt(100) +
        BigInt(fraction.padEnd(2, "0")),
    );
  }
  return (
    <main className="space-y-6">
      <div className="cash-print-hide flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/org/${access.organizationId}/cash-flow`}
          className="text-sm hover:underline"
        >
          ← Cash processing
        </Link>
        <Button
          variant="outline"
          disabled={!data}
          onClick={() => window.print()}
        >
          Print / save payout sheet
        </Button>
      </div>
      {(error || issue) && (
        <p role="alert" className="text-destructive">
          {error || issue}
        </p>
      )}
      {!data && !error ? (
        <p>Loading payout authorization…</p>
      ) : (
        data && (
          <>
            <article className="payout-ticket space-y-6">
              <header className="space-y-2">
                <p className="text-sm font-medium">{data.organizationName}</p>
                <h1 className="text-2xl font-semibold">
                  Approved budget payout authorization
                </h1>
                <p className="font-mono text-sm">{data.reference}</p>
                <p className="text-xs text-muted-foreground">
                  Prepared by {data.createdByName} ·{" "}
                  {new Date(data.createdAt).toLocaleString()}
                </p>
                <p className="text-sm">
                  {data.collectedAt
                    ? `Bank collection recorded: ${new Date(data.collectedAt).toLocaleString()}`
                    : "Approved for bank processing. Collection has not yet been recorded."}
                </p>
                {data.bankReference && (
                  <p className="text-sm">
                    Bank reference: {data.bankReference}
                  </p>
                )}
              </header>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="p-2">Recipient / budget</th>
                    <th className="p-2">Approved amount</th>
                    <th className="p-2">Approval evidence</th>
                    <th className="p-2">Receipt status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id} className="border-b align-top">
                      <td className="p-2">
                        <p className="font-medium">{item.recipientName}</p>
                        <p>{item.title}</p>
                        {readBudgetItems(item.approvalEvidence.items).length >
                          0 && (
                          <ul className="mt-2 space-y-1 text-xs">
                            {readBudgetItems(item.approvalEvidence.items).map(
                              (line, i) => (
                                <li key={line.id ?? i}>
                                  {line.title} ·{" "}
                                  {budgetAmount(line.amount, item.currency)} ·{" "}
                                  {line.description}
                                </li>
                              ),
                            )}
                          </ul>
                        )}
                      </td>
                      <td className="whitespace-nowrap p-2">
                        {budgetAmount(item.amount, item.currency)}
                      </td>
                      <td className="p-2">
                        {item.approvalEvidence.approvals.map((approval, i) => (
                          <p key={i} className="text-xs">
                            {item.approvalEvidence.stages === 1
                              ? "Master approval"
                              : i === 0
                                ? "First approval"
                                : "Final approval"}
                            : {approval.name} ·{" "}
                            {new Date(approval.date).toLocaleString()}
                          </p>
                        ))}
                      </td>
                      <td className="p-2 text-xs">
                        {
                          cashLabels[
                            item.request?.cashStatus ??
                              item.externalApplication?.cashStatus ??
                              "NOT_RELEASED"
                          ]
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <section className="space-y-2">
                <h2 className="font-semibold">Authorized totals by currency</h2>
                {[...totals].map(([currency, cents]) => (
                  <p key={currency} className="font-semibold">
                    {currency}{" "}
                    {new Intl.NumberFormat("en").format(cents / BigInt(100))}.
                    {(cents % BigInt(100)).toString().padStart(2, "0")}
                  </p>
                ))}
              </section>
              <p className="text-xs text-muted-foreground">
                This sheet records approval for processing. Actual collection,
                individual handover and recipient confirmation are recorded
                separately. An expense is created only when its recipient
                confirms receipt.
              </p>
            </article>
            {!data.collectedAt && (
              <section className="cash-print-hide space-y-4 bg-muted/30 p-5">
                <h2 className="text-lg font-semibold">
                  Record actual bank collection
                </h2>
                <Label htmlFor="bank-reference">
                  Bank withdrawal / collection reference
                </Label>
                <Input
                  id="bank-reference"
                  value={reference}
                  maxLength={150}
                  onChange={(event) => setReference(event.target.value)}
                  disabled={busy}
                />
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    disabled={busy}
                  />
                  <span>
                    I have actually collected the full amounts listed on this
                    payout sheet.
                  </span>
                </label>
                <Button
                  disabled={busy || !confirmed || reference.trim().length < 3}
                  onClick={() => void collect()}
                >
                  {busy ? "Recording…" : "Record bank collection"}
                </Button>
              </section>
            )}
          </>
        )
      )}
    </main>
  );
}
