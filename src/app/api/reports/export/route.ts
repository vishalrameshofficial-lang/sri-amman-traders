import { NextResponse } from "next/server";
import { withApi, requireApiUser, parseQuery, ApiError } from "@/lib/api";
import { parseDateInput } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { reportQuerySchema } from "@/lib/validation";
import {
  buildFullReportWorkbook,
  buildInvoicesWorkbook,
  buildPaymentsWorkbook,
  buildStockWorkbook,
} from "@/lib/excel";
import { buildReportPdf } from "@/lib/pdf";
import { listInvoices } from "@/services/billing.service";
import { listStockRows } from "@/services/inventory.service";
import { listPayments } from "@/services/payment.service";
import { defaultReportRange, getReportData } from "@/services/reports.service";
import { getSettings } from "@/services/settings.service";

function attachment(buffer: Buffer, fileName: string, contentType: string): NextResponse {
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "private, no-store",
    },
  });
}

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  const query = parseQuery(request, reportQuerySchema);
  const defaults = defaultReportRange();
  const settings = await getSettings();
  const companyName = settings.companyName || "SRI AMMAN TRADERS";
  const range = {
    from: query.from ? parseDateInput(query.from) : defaults.from,
    to: query.to ? parseDateInput(query.to) : defaults.to,
  };
  if (range.from > range.to) throw new ApiError(422, "The 'from' date must be on or before the 'to' date.");

  if (query.type === "full") {
    if (!hasPermission(user, "canViewProfit")) {
      throw new ApiError(403, "You do not have permission to export financial reports.");
    }
    const report = await getReportData(user, range.from, range.to);
    const base = `financial-report_${report.from}_to_${report.to}`;
    if (query.format === "pdf") {
      const pdf = await buildReportPdf(report, companyName);
      return attachment(pdf, `${base}.pdf`, "application/pdf");
    }
    const [stockRows, payments] = await Promise.all([
      listStockRows({ includeInactive: true }),
      listPayments({ from: range.from, to: range.to, limit: 5000 }),
    ]);
    const workbook = await buildFullReportWorkbook(report, companyName, stockRows, payments);
    return attachment(
      workbook,
      `${base}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  }

  if (query.format === "pdf") {
    throw new ApiError(422, "PDF export is available for the full financial report (type=full).");
  }

  if (query.type === "invoices") {
    if (
      !hasPermission(user, "canCreateInvoice") &&
      !hasPermission(user, "canManageCustomers") &&
      !hasPermission(user, "canViewProfit")
    ) {
      throw new ApiError(403, "You do not have permission to export invoices.");
    }
    const invoices = await listInvoices({
      status: "ALL",
      from: query.from ? range.from : undefined,
      to: query.to ? range.to : undefined,
      limit: 5000,
    });
    const subtitle = query.from || query.to ? `Period: ${query.from ?? "beginning"} to ${query.to ?? "today"}` : "All invoices";
    const workbook = await buildInvoicesWorkbook(invoices, companyName, subtitle);
    return attachment(
      workbook,
      `invoices_${query.from ?? "all"}_to_${query.to ?? "all"}.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  }

  if (query.type === "stock") {
    if (
      !hasPermission(user, "canViewMaterials") &&
      !hasPermission(user, "canViewProfit") &&
      !hasPermission(user, "canManageInventory")
    ) {
      throw new ApiError(403, "You do not have permission to export stock.");
    }
    const stockRows = await listStockRows({ includeInactive: true });
    const workbook = await buildStockWorkbook(stockRows, companyName, "Stock summary across warehouses");
    return attachment(
      workbook,
      `stock-summary.xlsx`,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
  }

  // type === "payments"
  if (!hasPermission(user, "canRecordPayment") && !hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to export payments.");
  }
  const payments = await listPayments({
    from: query.from ? range.from : undefined,
    to: query.to ? range.to : undefined,
    limit: 5000,
  });
  const subtitle = query.from || query.to ? `Period: ${query.from ?? "beginning"} to ${query.to ?? "today"}` : "All payments";
  const workbook = await buildPaymentsWorkbook(payments, companyName, subtitle);
  return attachment(
    workbook,
    `payments_${query.from ?? "all"}_to_${query.to ?? "all"}.xlsx`,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
});
