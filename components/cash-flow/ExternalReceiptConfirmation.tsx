"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
export default function ExternalReceiptConfirmation({
  token,
  details,
}: {
  token: string;
  details: {
    organizationName: string;
    name: string;
    amount: string;
    currency: string;
    received: boolean;
  };
}) {
  const [confirmed, setConfirmed] = useState(false),
    [done, setDone] = useState(details.received),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/cash-receipts/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      const result = await response.json();
      if (!response.ok || !result.success)
        throw new Error(result.error?.message || "Could not record receipt");
      setDone(true);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-xl space-y-6 px-6 py-16">
      <p className="text-sm text-muted-foreground">
        {details.organizationName}
      </p>
      <h1 className="text-3xl font-semibold">Confirm cash receipt</h1>
      <p>
        {details.name} ·{" "}
        {new Intl.NumberFormat("en", {
          style: "currency",
          currency: details.currency,
        }).format(Number(details.amount))}
      </p>
      {done ? (
        <p role="status">
          Receipt confirmed. The organization has recorded your confirmation.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Confirm only after you have actually received the full approved
            amount. This records the expense for the organization.
          </p>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>I have actually received the full amount shown above.</span>
          </label>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button disabled={!confirmed || busy} onClick={() => void submit()}>
            {busy ? "Recording…" : "Confirm money received"}
          </Button>
        </>
      )}
    </main>
  );
}
