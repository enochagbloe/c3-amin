import ExcelJS from "exceljs";
import {
  allocationColumns,
  allocationsMatch,
  paymentReportSchema,
  cents,
} from "./validation";
import type { paidExpenseReport } from "./service";
import { RequestError } from "@/lib/http.error";
export const reportHeaders = [
  "PCV",
  "CODE",
  "DATE (MM/DD/YY)",
  "",
  "NAME",
  ...allocationColumns.map((c) => c.label),
  "PURPOSE",
  "COMMENTS",
];
export async function buildPaidWorkbook(
  report: Awaited<ReturnType<typeof paidExpenseReport>>,
) {
  if (!report.rows.length)
    throw new RequestError(
      400,
      "No paid budgets exist in this period and currency",
    );
  if (report.missingDetails)
    throw new RequestError(
      409,
      "The cashier must complete payment allocations before exporting. No payment amounts will be guessed.",
    );
  const wb = new ExcelJS.Workbook();
  wb.creator = "C3 Church";
  wb.created = new Date();
  const sheet = wb.addWorksheet("Paid expenses", {
    views: [{ state: "frozen", ySplit: 3 }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  sheet.columns = [
    { width: 13 },
    { width: 13 },
    { width: 20 },
    { width: 5 },
    { width: 25 },
    { width: 18 },
    { width: 18 },
    { width: 22 },
    { width: 22 },
    { width: 25 },
    { width: 48 },
    { width: 38 },
  ];
  sheet.mergeCells("A1:E1");
  sheet.getCell("A1").value = report.organizationName;
  sheet.mergeCells("F1:H1");
  sheet.getCell("F1").value = "AMOUNT BUDGETED";
  sheet.mergeCells("I1:L1");
  sheet.getCell("I1").value = `PAID · ${report.currency}`;
  sheet.mergeCells("A2:L2");
  sheet.getCell("A2").value =
    `${report.from} to ${report.to} · Cashier handover confirmed · Dates in UTC (Ghana) · Only paid budgets`;
  sheet.getRow(3).values = reportHeaders;
  sheet.getRow(3).height = 48;
  sheet.getRow(1).height = 24;
  sheet.getRow(2).height = 26;
  const totals = allocationColumns.map(() => BigInt(0));
  const grandTotal = report.rows.reduce(
    (sum, r) => sum + cents(r.amount),
    BigInt(0),
  );
  if (grandTotal > BigInt("999999999999999"))
    throw new RequestError(
      400,
      "Choose a smaller report period to preserve Excel monetary precision",
    );
  report.rows.forEach((r, index) => {
    const d = paymentReportSchema.parse({
      pcv: r.details?.pcv,
      code: r.details?.code,
      comments: r.details?.comments,
      allocations: r.details?.allocations,
    });
    if (!allocationsMatch(d, r.amount))
      throw new RequestError(
        409,
        "A payment allocation no longer matches its approved amount. Ask the cashier to check it.",
      );
    const row = sheet.getRow(index + 6);
    row.values = [
      d.pcv,
      d.code,
      new Date(r.paidAt),
      "",
      r.name,
      ...allocationColumns.map((c, i) => {
        const n = Number(d.allocations[c.key]);
        totals[i] += cents(d.allocations[c.key]);
        return n || null;
      }),
      r.purpose,
      d.comments,
    ];
    row.getCell(3).numFmt = "mm/dd/yyyy";
    const lines = (text: string, width: number) =>
      text
        .split(/\r?\n/)
        .reduce(
          (n, line) => n + Math.max(1, Math.ceil(line.length / width)),
          0,
        );
    row.height = Math.min(
      409,
      Math.max(30, Math.max(lines(r.purpose, 45), lines(d.comments, 36)) * 14),
    );
  });
  const lastData = Math.max(45, report.rows.length + 5),
    totalRow = lastData + 1;
  for (let r = 3; r <= lastData; r++) {
    const row = sheet.getRow(r);
    for (let c = 1; c <= 12; c++) {
      const cell = row.getCell(c);
      cell.font = { name: "Calibri", size: 10 };
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: "FFB8B8B8" } },
        bottom: { style: "thin", color: { argb: "FFB8B8B8" } },
        left: { style: "thin", color: { argb: "FFB8B8B8" } },
        right: { style: "thin", color: { argb: "FFB8B8B8" } },
      };
      if (c >= 6 && c <= 10) cell.numFmt = "#,##0.00";
    }
  }
  for (let r = 1; r <= 3; r++) {
    const row = sheet.getRow(r);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: r === 3 ? "FF414747" : "FF252929" },
      };
      cell.font = {
        name: "Calibri",
        size: 10,
        bold: true,
        color: { argb: "FFFFFFFF" },
      };
      cell.alignment = {
        vertical: "middle",
        horizontal: r === 3 ? "center" : "left",
        wrapText: true,
      };
    });
  }
  sheet.getCell(`E${totalRow}`).value = "TOTAL";
  allocationColumns.forEach((_, i) => {
    const col = String.fromCharCode(70 + i);
    const cell = sheet.getCell(`${col}${totalRow}`);
    cell.value = {
      formula: `SUM(${col}6:${col}${lastData})`,
      result: Number(totals[i]) / 100,
    };
    cell.numFmt = "#,##0.00";
    cell.font = { name: "Calibri", size: 10, bold: true };
    cell.border = { top: { style: "double" } };
  });
  sheet.mergeCells(`A${totalRow + 2}:L${totalRow + 2}`);
  sheet.getCell(`A${totalRow + 2}`).value =
    `PAID TOTAL (${report.currency}): ${(grandTotal / BigInt(100)).toString()}.${(grandTotal % BigInt(100)).toString().padStart(2, "0")} · ${report.rows.filter((r) => r.receiptConfirmed).length}/${report.rows.length} requester receipts confirmed. Approval alone is excluded.`;
  sheet.pageSetup.printTitlesRow = "1:3";
  sheet.pageSetup.printArea = `A1:L${totalRow + 2}`;
  wb.calcProperties.fullCalcOnLoad = true;
  return wb.xlsx.writeBuffer();
}
