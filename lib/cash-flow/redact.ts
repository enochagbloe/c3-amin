import type { RequestContext } from "@/lib/budget-requests/access";
export function redactCash<
  T extends {
    paymentReference?: string | null;
    events?: { stage?: string; action: string; comment: string | null }[];
  },
>(value: T, context: RequestContext): T {
  if (context.canManageCash) return value;
  return {
    ...value,
    paymentReference: null,
    ...(value.events
      ? {
          events: value.events.map((event) =>
            event.action === "FUNDS_RECEIVED"
              ? { ...event, comment: null }
              : event,
          ),
        }
      : {}),
  };
}
