"use client";
import RecordPaymentDialog from "@/components/expense-reports/RecordPaymentDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { budgetApi } from "@/lib/budget-requests/client";
import {
  budgetAmount,
  cashLabels,
  type CashStatus,
} from "@/lib/budget-requests/types";
type Row = {
  kind: "member" | "external";
  id: string;
  name: string;
  title: string;
  amount: string;
  currency: string;
  cashStatus: CashStatus;
  batchId: string | null;
  receiptEmailStatus?: string | null;
};
type Data = {
  requests: Row[];
  external: Row[];
  batches: {
    id: string;
    createdAt: string;
    createdByName: string;
    collectedAt: string | null;
    _count: { items: number };
  }[];
};
export default function CashWorkspace() {
  const access = useOrganizationAccess(),
    router = useRouter(),
    base = `/org/${access.organizationId}`,
    endpoint = `/api/organizations/${access.organizationId}/cash-flow`;
  const { data, error, refresh } = useBudgetActivity<Data>(endpoint);
  const [selected, setSelected] = useState<string[]>([]),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState("");
  async function create() {
    setBusy(true);
    setIssue("");
    try {
      const batch = await budgetApi<{ id: string }>(endpoint, {
        method: "POST",
        body: JSON.stringify({
          items: selected.map((key) => {
            const [kind, id] = key.split(":");
            return { kind, id };
          }),
        }),
      });
      router.push(`${base}/cash-flow/batches/${batch.id}`);
    } catch (error) {
      setIssue((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function hand(row: Row) {
    setBusy(true);
    setIssue("");
    try {
      const result = await budgetApi<{ emailSent: boolean }>(
        `${endpoint}/external/${row.id}`,
        {
          method: "POST",
          body: JSON.stringify({ action: "SEND_CONFIRMATION" }),
        },
      );
      if (!result.emailSent)
        setIssue(
          "The confirmation email was not sent. Ask the owner to configure a working Resend sender, then retry.",
        );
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
        Only the assigned cash officer can access cash processing.
      </p>
    );
  const rows = data ? [...data.requests, ...data.external] : [];
  return (
    <main className="space-y-7">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold">Cash processing</h1>
        <p className="text-sm text-muted-foreground">
          Your private bank collection and payout workspace. Approval alone
          never records an expense.
        </p>
      </header>
      {(error || issue) && (
        <p role="alert" className="text-sm text-destructive">
          {error || issue}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={busy || !selected.length}
          onClick={() => void create()}
        >
          Create bank payout sheet ({selected.length})
        </Button>
        <Button variant="ghost" onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>
      {!data && !error ? (
        <p role="status">Loading approved payouts…</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">
              Approved individual budgets
            </h2>
            <p className="text-xs text-muted-foreground">
              Select uncollected budgets to create a bank authorization. After
              collection, record each handover separately. Recipients confirm
              their own receipts.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="p-3">Select</th>
                    <th className="p-3">Recipient / budget</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Cash status</th>
                    <th className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const key = row.kind + ":" + row.id;
                    return (
                      <tr key={key} className="border-t">
                        <td className="p-3">
                          {row.cashStatus === "NOT_RELEASED" &&
                            !row.batchId && (
                              <input
                                type="checkbox"
                                aria-label={`Select ${row.name}: ${row.title}`}
                                disabled={busy}
                                checked={selected.includes(key)}
                                onChange={(event) =>
                                  setSelected((current) =>
                                    event.target.checked
                                      ? [...current, key]
                                      : current.filter(
                                          (value) => value !== key,
                                        ),
                                  )
                                }
                              />
                            )}
                        </td>
                        <td className="p-3">
                          <p className="font-medium">{row.name}</p>
                          <p className="text-muted-foreground">
                            {row.title}
                            {row.kind === "external" ? " · External" : ""}
                          </p>
                        </td>
                        <td className="whitespace-nowrap p-3">
                          {budgetAmount(row.amount, row.currency)}
                        </td>
                        <td className="p-3">
                          {cashLabels[row.cashStatus]}
                          {row.receiptEmailStatus && (
                            <p className="mt-1 text-xs">
                              Confirmation email:{" "}
                              {row.receiptEmailStatus.toLowerCase()}
                            </p>
                          )}
                        </td>
                        <td className="space-y-2 p-3">
                          {row.batchId && (
                            <Link
                              className="block hover:underline"
                              href={`${base}/cash-flow/batches/${row.batchId}`}
                            >
                              Payout sheet
                            </Link>
                          )}
                          {row.cashStatus === "WITH_REVIEWER" && (
                            <RecordPaymentDialog
                              organizationId={access.organizationId}
                              id={row.id}
                              kind={row.kind}
                              name={row.name}
                              amount={row.amount}
                              currency={row.currency}
                              onComplete={() => void refresh()}
                            />
                          )}
                          {row.kind === "external" &&
                            row.cashStatus === "AWAITING_RECEIPT" && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => void hand(row)}
                              >
                                Resend confirmation email
                              </Button>
                            )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!rows.length && (
              <p className="text-sm text-muted-foreground">
                No fully approved budgets are ready yet.
              </p>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Payout sheets</h2>
            <ul className="divide-y">
              {data?.batches.map((batch) => (
                <li key={batch.id}>
                  <Link
                    className="flex flex-wrap items-center justify-between gap-3 py-4 hover:underline"
                    href={`${base}/cash-flow/batches/${batch.id}`}
                  >
                    <span>
                      PAY-{batch.id.slice(0, 8).toUpperCase()} ·{" "}
                      {batch._count.items} recipients
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {batch.collectedAt
                        ? "Bank collection recorded"
                        : "Awaiting bank collection"}{" "}
                      · {new Date(batch.createdAt).toLocaleDateString()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
