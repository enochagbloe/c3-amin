"use client";
import { useState } from "react";
import Link from "next/link";
import { useBudgetActivity } from "@/components/budget-requests/useBudgetActivity";
import { Button } from "@/components/ui/button";
import {
  budgetAmount,
  statusLabels,
  cashLabels,
  type RequestStatus,
  type CashStatus,
} from "@/lib/budget-requests/types";
type Money = { currency: string; amount: string };
type Data = {
  counts: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    paid: number;
  };
  totals: Record<
    "requested" | "pending" | "approved" | "rejected" | "paid",
    Money[]
  >;
  approvedUnpaid: number;
  receiptPending: number;
  receiptConfirmed: number;
  ledgerEntries: number;
  rows: {
    id: string;
    kind: string;
    title: string;
    name: string;
    amount: string;
    currency: string;
    status: RequestStatus;
    cashStatus: CashStatus;
    updatedAt: string;
    href: string;
  }[];
  page: number;
  pageSize: number;
  total: number;
  asOf: string;
};
export default function OrganizationBudgetOverview({
  organizationId,
}: {
  organizationId: string;
}) {
  const [status, setStatus] = useState("ALL"),
    [page, setPage] = useState(1);
  const { data, error, refresh } = useBudgetActivity<Data>(
    `/api/organizations/${organizationId}/budget-overview?status=${status}&page=${page}`,
  );
  return (
    <section className="mb-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            Organization budget overview
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            All member and external budget requests in this organization.
            Approval authorizes spending; cashier handover records payment.
            These are separate from the receipt-confirmed expense ledger.
          </p>
        </div>
        <Button variant="outline" onClick={() => void refresh()}>
          Refresh budget overview
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                { key: "pending", label: "Pending requests" },
                { key: "approved", label: "Approved budgets" },
                { key: "rejected", label: "Rejected budgets" },
                { key: "paid", label: "Paid by cashier" },
              ] as const
            ).map((card) => (
              <div className="space-y-2 bg-muted/30 p-5" key={card.key}>
                <p className="text-sm text-muted-foreground">{card.label}</p>
                <p className="text-2xl font-semibold">
                  {data.counts[card.key]}
                </p>
                {data.totals[card.key].length ? (
                  data.totals[card.key].map((total) => (
                    <p className="text-sm" key={total.currency}>
                      {budgetAmount(total.amount, total.currency)}
                    </p>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No amounts recorded
                  </p>
                )}
              </div>
            ))}
          </div>
          <p className="text-sm">
            {data.counts.total} total requests · {data.approvedUnpaid} approved
            budgets await handover · {data.receiptPending} paid budgets await
            requester confirmation · {data.ledgerEntries} recorded expense
            entries.
          </p>
          <p className="text-xs text-muted-foreground">
            Paid budgets are a subset of approved budgets. Currencies are shown
            separately. Refreshes every 30 seconds and when you return to the
            app.
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { key: "ALL", label: "All requests" },
              { key: "PENDING", label: "Pending" },
              { key: "APPROVED", label: "Approved" },
              { key: "REJECTED", label: "Rejected" },
              { key: "PAID", label: "Paid" },
            ].map((tab) => (
              <Button
                key={tab.key}
                size="sm"
                variant={status === tab.key ? "default" : "outline"}
                aria-pressed={status === tab.key}
                onClick={() => {
                  setStatus(tab.key);
                  setPage(1);
                }}
              >
                {tab.label}
              </Button>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="p-3">Budget request</th>
                  <th className="p-3">Requested by</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Approval</th>
                  <th className="p-3">Payment</th>
                  <th className="p-3">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr className="border-t" key={row.kind + row.id}>
                    <td className="min-w-48 p-3">
                      <Link
                        className="font-medium hover:underline"
                        href={row.href}
                      >
                        {row.title}
                      </Link>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.kind === "external"
                          ? "External request"
                          : "Member request"}
                      </p>
                    </td>
                    <td className="p-3">{row.name}</td>
                    <td className="whitespace-nowrap p-3">
                      {budgetAmount(row.amount, row.currency)}
                    </td>
                    <td className="p-3">{statusLabels[row.status]}</td>
                    <td className="p-3">{cashLabels[row.cashStatus]}</td>
                    <td className="whitespace-nowrap p-3">
                      {new Date(row.updatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && (
              <p className="p-4 text-sm text-muted-foreground">
                No requests match this status.
              </p>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>
              {data.total} requests · Page {data.page} of{" "}
              {Math.max(1, Math.ceil(data.total / data.pageSize))}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * data.pageSize >= data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Last checked {new Date(data.asOf).toLocaleTimeString()}
          </p>
        </>
      ) : (
        !error && <p>Loading organization budgets…</p>
      )}
    </section>
  );
}
