import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  parseQuery,
  ApiError,
} from "@/lib/api";
import { parseDateInput } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { redactInvoiceCosts } from "@/lib/redact";
import { invoiceListQuerySchema, uuid } from "@/lib/validation";
import { createInvoice, listInvoices } from "@/services/billing.service";

const listQuerySchema = invoiceListQuerySchema.extend({
  customerId: uuid.optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canManageCustomers") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view invoices.");
  }
  const query = parseQuery(request, listQuerySchema);
  const invoices = await listInvoices({
    status: query.status,
    customerId: query.customerId,
    from: query.from ? parseDateInput(query.from) : undefined,
    to: query.to ? parseDateInput(query.to) : undefined,
  });
  return NextResponse.json({ invoices });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const invoice = await createInvoice(user, body, getClientIp(request));
  return NextResponse.json({ invoice: redactInvoiceCosts(invoice, user) }, { status: 201 });
});
