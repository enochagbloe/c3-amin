"use client";
import { toast } from "sonner";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import PaymentReportFields from "./PaymentReportFields";
import {
  emptyPaymentReport,
  paymentReportSchema,
  allocationsMatch,
} from "@/lib/expense-reports/validation";
import { budgetApi } from "@/lib/budget-requests/client";
import { budgetAmount } from "@/lib/budget-requests/types";
export default function RecordPaymentDialog({
  organizationId,
  id,
  kind,
  name,
  amount,
  currency,
  onComplete,
}: {
  organizationId: string;
  id: string;
  kind: "member" | "external";
  name: string;
  amount: string;
  currency: string;
  onComplete: () => void;
}) {
  const [open, setOpen] = useState(false),
    [value, setValue] = useState(emptyPaymentReport),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save() {
    setError("");
    const parsed = paymentReportSchema.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    if (!allocationsMatch(parsed.data, amount)) {
      setError("The split must equal the full approved amount.");
      return;
    }
    setBusy(true);
    try {
      const url =
        kind === "member"
          ? `/api/organizations/${organizationId}/budget-requests/${id}/cash`
          : `/api/organizations/${organizationId}/cash-flow/external/${id}`;
      const result = await budgetApi<{ emailSent?: boolean }>(url, {
        method: "POST",
        body: JSON.stringify({ action: "HAND_OVER", report: parsed.data }),
      });
      setOpen(false);
      setConfirmed(false);
      onComplete();
      if (result.emailSent === false)
        toast.warning(
          "Payment was recorded. The external recipient confirmation email could not be sent; resend it after the email sender is configured.",
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true);
          setError("");
        }}
      >
        Record handover
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Record payment to {name}</DialogTitle>
          </DialogHeader>
          <p className="font-medium">{budgetAmount(amount, currency)}</p>
          <PaymentReportFields
            value={value}
            onChange={setValue}
            disabled={busy}
            prefix={id}
          />
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            <span>
              I have actually handed the full approved amount to {name}. This
              confirms payment for the paid Excel report.
            </span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button disabled={busy || !confirmed} onClick={() => void save()}>
            {busy ? "Recording…" : "Confirm payment and save details"}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
