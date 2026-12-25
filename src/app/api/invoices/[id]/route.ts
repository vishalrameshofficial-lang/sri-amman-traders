import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  ApiError,
} from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { redactInvoiceCosts } from "@/lib/redact";
import {
  deleteDraftInvoice,
  getInvoiceDTO,
  updateDraftInvoice,
} from "@/services/billing.service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi<Ctx>(async (_request, { params }) => {
  const { id } = await params;
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canManageCustomers") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view invoices.");
  }
  const invoice = await getInvoiceDTO(id);
  return NextResponse.json({ invoice: redactInvoiceCosts(invoice, user) });
});

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const invoice = await updateDraftInvoice(user, id, body, getClientIp(request));
  return NextResponse.json({ invoice: redactInvoiceCosts(invoice, user) });
});

export const DELETE = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  await deleteDraftInvoice(user, id, getClientIp(request));
  return NextResponse.json({ ok: true });
});
