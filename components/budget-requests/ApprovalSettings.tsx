"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { budgetApi } from "@/lib/budget-requests/client";
import type { ApprovalOptions } from "@/lib/budget-requests/types";
import { toast } from "sonner";
export default function ApprovalSettings({
  organizationId,
}: {
  organizationId: string;
}) {
  const router = useRouter(),
    endpoint = `/api/organizations/${organizationId}/budget-approval-settings`;
  const [options, setOptions] = useState<ApprovalOptions | null>(null),
    [reviewerId, setReviewerId] = useState(""),
    [pastorId, setPastorId] = useState(""),
    [cashOfficerId, setCashOfficerId] = useState(""),
    [twoStage, setTwoStage] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const data = await budgetApi<ApprovalOptions>(endpoint);
      setOptions(data);
      setReviewerId(data.reviewer?.id ?? "");
      setPastorId(data.pastor?.id ?? "");
      setCashOfficerId(data.cashOfficer?.id ?? "");
      setTwoStage(data.approvalStages === 2);
      setError("");
    } catch (error) {
      setError((error as Error).message);
    }
  }, [endpoint]);
  useEffect(() => {
    void load();
  }, [load]);
  async function save() {
    setBusy(true);
    setError("");
    try {
      const data = await budgetApi<ApprovalOptions>(endpoint, {
        method: "PUT",
        body: JSON.stringify({
          reviewerId,
          pastorId:
            twoStage || options?.pendingTwoStage ? pastorId || null : null,
          cashOfficerId: cashOfficerId || null,
          twoStageApproval: twoStage,
        }),
      });
      setOptions(data);
      router.refresh();
      toast.success("Approval and cash assignments saved");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Approval and cash settings</CardTitle>
        <CardDescription>
          The owner configures the approval route and assigns a separate person
          to process cash.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!options ? (
          <p>Loading settings…</p>
        ) : !options.isOwner ? (
          <p className="text-sm text-muted-foreground">
            New requests use{" "}
            {options.approvalStages === 2
              ? "two approvals"
              : "one master approval"}
            . Master approver: {options.reviewer?.name ?? "Not assigned"}. Cash
            officer: {options.cashOfficer?.name ?? "Not assigned"}. Only the
            owner can change assignments.
          </p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-4 bg-muted/30 p-4">
              <div className="space-y-2">
                <Label htmlFor="two-stage-approval">
                  Enable a second approval
                </Label>
                <p className="text-sm text-muted-foreground">
                  {twoStage
                    ? "Two different people approve each new request."
                    : "One master approver gives the final go-ahead on new requests."}
                </p>
              </div>
              <Switch
                id="two-stage-approval"
                checked={twoStage}
                disabled={busy}
                onCheckedChange={setTwoStage}
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {[
                {
                  id: "master-approver",
                  label: twoStage ? "First approver" : "Master approver",
                  value: reviewerId,
                  change: setReviewerId,
                  show: true,
                },
                {
                  id: "second-approver",
                  label: twoStage
                    ? "Second / final approver"
                    : "Second approver for existing requests",
                  value: pastorId,
                  change: setPastorId,
                  show: twoStage || Boolean(options.pendingTwoStage),
                },
                {
                  id: "cash-officer",
                  label: "Cash officer — bank collection and payouts",
                  value: cashOfficerId,
                  change: setCashOfficerId,
                  show: true,
                },
              ]
                .filter((row) => row.show)
                .map((row) => (
                  <div key={row.id} className="space-y-2">
                    <Label htmlFor={row.id}>{row.label}</Label>
                    <select
                      id={row.id}
                      value={row.value}
                      disabled={busy}
                      onChange={(event) => row.change(event.target.value)}
                      className="h-10 w-full border bg-background px-3 text-sm"
                    >
                      <option value="">Not assigned</option>
                      {options.members.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.name} · {member.email}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
            </div>
            <p className="text-sm text-muted-foreground">
              The cash officer must be different from the approvers. Only that
              officer can access bank payout sheets, record collection and hand
              over funds. Requesters confirm their own receipts.
            </p>
            <p className="text-sm text-muted-foreground">
              The stage switch applies to new requests. Existing requests keep
              their required approvals; assignment changes reroute unfinished
              stages. Final approval of your own request is blocked.
            </p>
            {!cashOfficerId && (
              <p className="text-sm">
                Assign a cash officer before anyone can process approved
                budgets.
              </p>
            )}
            <Button
              disabled={
                busy ||
                !reviewerId ||
                (twoStage && (!pastorId || pastorId === reviewerId)) ||
                Boolean(
                  cashOfficerId &&
                  (cashOfficerId === reviewerId ||
                    ((twoStage || Boolean(options.pendingTwoStage)) &&
                      cashOfficerId === pastorId)),
                )
              }
              onClick={() => void save()}
            >
              {busy ? "Saving…" : "Save approval and cash settings"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
