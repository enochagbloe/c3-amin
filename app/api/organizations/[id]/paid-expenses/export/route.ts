import { recordOwnerActivity } from "@/lib/budget-requests/notifications";
import { organizationAccess } from "@/lib/organizations/access";
import { paidExpenseReport } from "@/lib/expense-reports/service";
import { buildPaidWorkbook } from "@/lib/expense-reports/workbook";
import { requestResponse } from "@/lib/budget-requests/http";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await organizationAccess((await params).id);
    const report = await paidExpenseReport(
      context,
      Object.fromEntries(new URL(request.url).searchParams),
    );
    const buffer = await buildPaidWorkbook(report);
    await recordOwnerActivity({
      organizationId: context.organizationId,
      actorId: context.userId,
      alsoNotify: [context.userId],
      title: "Paid expense report exported",
      message: `${report.from} to ${report.to} · ${report.rows.length} paid payments · ${report.currency}`,
      href: `/org/${context.organizationId}/expenses`,
    });
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="paid-expenses-${report.from}-${report.to}-${report.currency}.xlsx"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return requestResponse(async () => {
      throw error;
    });
  }
}
