"use client";

import { readBudgetItems } from "@/lib/budget-requests/items";
import UserAvatar from "@/components/shared/UserAvatar";
import { useOrganizationAccess } from "@/components/organizations/OrganizationAccessProvider";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { budgetApi, budgetEndpoint } from "@/lib/budget-requests/client";
import { budgetAmount, type BudgetRequest } from "@/lib/budget-requests/types";
import RequestStatus from "./RequestStatus";
import RequestHistory from "./RequestHistory";
import CashReceipt from "./CashReceipt";
import DecisionForm from "./DecisionForm";

export default function RequestDetail({
  organizationId,
  requestId,
  userId,
}: {
  organizationId: string;
  requestId: string;
  userId: string;
}) {
  const access = useOrganizationAccess();
  const [request, setRequest] = useState<BudgetRequest | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    budgetApi<BudgetRequest>(
      `${budgetEndpoint(organizationId)}/${requestId}`,
      {
        signal: controller.signal,
      },
      { fresh: true },
    )
      .then(setRequest)
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      });
    return () => controller.abort();
  }, [organizationId, requestId, refresh]);
  const currentApprover =
    request?.status === "PENDING_MAIN"
      ? request.mainApproverId
      : request?.status === "PENDING_SECOND"
        ? request.secondApproverId
        : null;
  return (
    <main className="space-y-6 p-3 sm:p-6">
      <Button asChild variant="ghost" className="-ml-3">
        <Link href={`/org/${organizationId}/budget-requests`}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          Budget requests
        </Link>
      </Button>
      {error ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <p role="alert" className="text-destructive">
              {error}
            </p>
            <Button
              variant="outline"
              onClick={() => setRefresh((value) => value + 1)}
            >
              Refresh
            </Button>
          </CardContent>
        </Card>
      ) : !request ? (
        <p role="status">Loading budget request…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="break-words text-3xl font-bold">
                {request.title}
              </h1>
              <p className="mt-2 flex items-center gap-2 text-muted-foreground">
                <UserAvatar
                  userId={request.requester.id}
                  name={request.requester.name}
                />
                Requested by {request.requester.name} ·{" "}
                {new Date(request.createdAt).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <RequestStatus status={request.status} />
              {request.canEdit && (
                <Button asChild variant="outline">
                  <Link
                    href={`/org/${organizationId}/budget-requests/${request.id}/edit`}
                  >
                    Edit request
                  </Link>
                </Button>
              )}
            </div>
          </div>
          {currentApprover === userId &&
            ((request.status === "PENDING_MAIN" &&
              request.approvalStages === 2) ||
              request.requesterId !== userId) && (
              <div role="status" className="bg-primary/10 p-4">
                <p className="font-semibold">Your approval is needed</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {request.status === "PENDING_MAIN" &&
                  request.approvalStages === 2
                    ? "You are the assigned reviewer. Review this budget below and send your decision to the final approver."
                    : "This budget has passed review and is waiting for your final go-ahead."}
                </p>
                <a
                  href="#budget-decision"
                  className="mt-2 inline-block text-sm font-semibold underline"
                >
                  Go to approval controls
                </a>
              </div>
            )}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Budget details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <p className="text-3xl font-bold">
                    {budgetAmount(request.amount, request.currency)}
                  </p>
                  <p className="whitespace-pre-wrap break-words">
                    {request.description}
                  </p>
                  {readBudgetItems(request.items).length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr>
                            <th className="p-2">Item</th>
                            <th className="p-2">Purpose</th>
                            <th className="p-2">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {readBudgetItems(request.items).map((item, i) => (
                            <tr className="border-t" key={item.id ?? i}>
                              <td className="p-2">{item.title}</td>
                              <td className="whitespace-pre-wrap p-2">
                                {item.description}
                              </td>
                              <td className="whitespace-nowrap p-2">
                                {budgetAmount(item.amount, request.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Revision {request.revision ?? 1}
                  </p>
                  {request.neededBy && (
                    <p className="text-sm text-muted-foreground">
                      Needed by{" "}
                      {new Date(request.neededBy).toLocaleDateString(
                        undefined,
                        { timeZone: "UTC" },
                      )}
                    </p>
                  )}
                </CardContent>
              </Card>
              {currentApprover === userId &&
                ((request.status === "PENDING_MAIN" &&
                  request.approvalStages === 2) ||
                  request.requesterId !== userId) && (
                  <DecisionForm
                    organizationId={organizationId}
                    request={request}
                    onDecision={setRequest}
                  />
                )}
              {currentApprover === userId &&
                (request.status === "PENDING_SECOND" ||
                  request.approvalStages === 1) &&
                request.requesterId === userId && (
                  <p className="rounded-lg border p-4 text-sm">
                    You cannot give final approval to your own request. The
                    organization owner must assign another approver for this
                    stage in budget approval settings.
                  </p>
                )}
              {request.status === "APPROVED" &&
                (access.canManageCash || request.requesterId === userId) && (
                  <CashReceipt
                    request={request}
                    userId={userId}
                    organizationId={organizationId}
                    onChange={setRequest}
                  />
                )}
              <RequestHistory request={request} />
            </div>
            <Card className="h-fit">
              <CardHeader>
                <CardTitle>Approval route</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div>
                  <p className="font-medium">
                    {request.approvalStages === 1
                      ? "Master approver"
                      : "1. First approver"}
                  </p>
                  <p className="mt-2 flex items-center gap-2 text-muted-foreground">
                    <UserAvatar
                      userId={request.mainApprover.id}
                      name={request.mainApprover.name}
                    />
                    {request.mainApprover.name}
                  </p>
                </div>
                {request.approvalStages === 2 && (
                  <div>
                    <p className="font-medium">2. Final approver</p>
                    <p className="mt-2 flex items-center gap-2 text-muted-foreground">
                      {request.secondApprover && (
                        <UserAvatar
                          userId={request.secondApprover.id}
                          name={request.secondApprover.name}
                        />
                      )}
                      {request.secondApprover?.name ??
                        "Awaiting owner assignment"}
                    </p>
                  </div>
                )}
                <p className="border-t pt-4 text-muted-foreground">
                  Assigned by the owner. Private to the requester, owner and
                  designated approvers.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRefresh((value) => value + 1)}
                >
                  Refresh status
                </Button>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </main>
  );
}
