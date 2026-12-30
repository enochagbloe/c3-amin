"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { budgetApi, budgetEndpoint } from "@/lib/budget-requests/client";
import {
  budgetAmount,
  type ApprovalOptions,
  type BudgetRequest,
} from "@/lib/budget-requests/types";
import { requestSchema } from "@/lib/budget-requests/validation";
import {
  readBudgetItems,
  itemTotal,
  budgetItemSchema,
  type BudgetItem,
} from "@/lib/budget-requests/items";
import RequestItemsEditor from "./RequestItemsEditor";
export default function RequestForm({
  organizationId,
  initialRequest,
}: {
  organizationId: string;
  initialRequest?: BudgetRequest;
}) {
  const router = useRouter(),
    [options, setOptions] = useState<ApprovalOptions | null>(null),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(initialRequest?.title ?? ""),
    [description, setDescription] = useState(initialRequest?.description ?? ""),
    [currency, setCurrency] = useState(initialRequest?.currency ?? "GHS"),
    [neededBy, setNeededBy] = useState(
      initialRequest?.neededBy?.slice(0, 10) ?? "",
    );
  const [items, setItems] = useState<BudgetItem[]>(() => {
    const existing = readBudgetItems(initialRequest?.items);
    return existing.length
      ? existing
      : [
          {
            id: crypto.randomUUID(),
            title: initialRequest?.title ?? "",
            description:
              initialRequest?.description &&
              initialRequest.description.length <= 2000
                ? initialRequest.description
                : (initialRequest?.title ?? ""),
            amount: initialRequest?.amount ?? "",
          },
        ];
  });
  useEffect(() => {
    const controller = new AbortController();
    budgetApi<ApprovalOptions>(
      `${budgetEndpoint(organizationId)}/options`,
      { signal: controller.signal },
      { fresh: true },
    )
      .then(setOptions)
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });
    return () => controller.abort();
  }, [organizationId]);
  const validAmounts = items.every(
      (item) => budgetItemSchema.shape.amount.safeParse(item.amount).success,
    ),
    total = validAmounts ? itemTotal(items) : null;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const parsed = requestSchema.safeParse({
      title,
      description,
      currency,
      neededBy: neededBy || undefined,
      items,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check every budget item");
      return;
    }
    setSaving(true);
    try {
      const request = await budgetApi<BudgetRequest>(
        budgetEndpoint(organizationId) +
          (initialRequest ? `/${initialRequest.id}` : ""),
        {
          method: initialRequest ? "PATCH" : "POST",
          body: JSON.stringify({
            ...parsed.data,
            ...(initialRequest ? { revision: initialRequest.revision } : {}),
          }),
        },
      );
      router.push(`/org/${organizationId}/budget-requests/${request.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card className="max-w-4xl">
      <CardHeader>
        <CardTitle>
          {initialRequest ? "Edit budget request" : "Request a budget"}
        </CardTitle>
        <CardDescription>
          {initialRequest
            ? "Add, remove or change items. Saving sends the updated list for fresh approval."
            : "Prepare your complete list and submit it for approval once."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-6">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <p className="bg-muted/30 p-4 text-sm">
            {options
              ? options.approvalStages === 1
                ? `Master approval: ${options.reviewer?.name ?? "Not assigned"}`
                : `Approval: ${options.reviewer?.name ?? "Not assigned"} → ${options.pastor?.name ?? "Not assigned"}`
              : "Loading approval route…"}
          </p>
          <div>
            <Label htmlFor="request-title">Request title</Label>
            <Input
              id="request-title"
              value={title}
              required
              minLength={3}
              maxLength={150}
              disabled={saving}
              placeholder="e.g. Weekly youth ministry budget"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="request-description">Overall purpose</Label>
            <Textarea
              id="request-description"
              value={description}
              required
              minLength={10}
              maxLength={5000}
              disabled={saving}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-4">
            <div>
              <Label htmlFor="request-currency">Currency for this list</Label>
              <select
                id="request-currency"
                value={currency}
                disabled={saving}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1 block h-10 border bg-background px-3 text-sm"
              >
                {["GHS", "USD", "GBP", "EUR"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="request-needed">Needed by (optional)</Label>
              <Input
                id="request-needed"
                type="date"
                value={neededBy}
                disabled={saving}
                onChange={(e) => setNeededBy(e.target.value)}
              />
            </div>
          </div>
          <RequestItemsEditor
            items={items}
            onChange={setItems}
            disabled={saving}
          />
          <p className="text-lg font-semibold">
            Total:{" "}
            {total
              ? budgetAmount(total, currency)
              : "Complete the item amounts"}
          </p>
          {initialRequest && (
            <p className="text-sm text-muted-foreground">
              Previous decisions remain in the audit history, but the edited
              list needs approval again. Editing is locked once a payout sheet
              is created or cash processing begins.
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            Private to you, the owner and assigned approvers. The cashier sees
            approved requests for payment.
          </p>
          <div className="flex gap-3">
            <Button type="submit" disabled={saving || !options?.reviewer}>
              {saving
                ? "Saving…"
                : initialRequest
                  ? "Save changes and resubmit"
                  : "Submit complete list"}
            </Button>
            <Button type="button" asChild variant="outline">
              <Link
                href={
                  initialRequest
                    ? `/org/${organizationId}/budget-requests/${initialRequest.id}`
                    : `/org/${organizationId}/budget-requests`
                }
              >
                Cancel
              </Link>
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
