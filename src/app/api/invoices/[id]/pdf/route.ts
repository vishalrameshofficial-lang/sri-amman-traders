import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { buildInvoicePdf, pdfFileName, type InvoicePdfData, type InvoicePdfLogo } from "@/lib/pdf";
import { downloadPrivateFile } from "@/lib/storage";
import { getInvoiceForPdf } from "@/services/billing.service";
import { getSettings } from "@/services/settings.service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi<Ctx>(async (request, { params }) => {
  const { id } = await params;
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canManageCustomers") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to download invoices.");
  }

  const invoice = await getInvoiceForPdf(id);
  if (!invoice) throw new ApiError(404, "Invoice not found.");

  const settings = await getSettings();
  let logo: InvoicePdfLogo = null;
  if (settings.logoKey) {
    try {
      const file = await downloadPrivateFile(settings.logoKey);
      if (file.contentType === "image/png" || file.contentType === "image/jpeg") {
        logo = { buffer: file.buffer, contentType: file.contentType };
      }
    } catch {
      logo = null;
    }
  }

  const pdf = await buildInvoicePdf(invoice as unknown as InvoicePdfData, settings, logo);
  const fileName = pdfFileName(invoice);
  const download = new URL(request.url).searchParams.get("download") === "1";

  return new NextResponse(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${fileName}"`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "private, no-store",
    },
  });
});
