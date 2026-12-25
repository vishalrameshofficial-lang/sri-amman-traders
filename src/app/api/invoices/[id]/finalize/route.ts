import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, getClientIp } from "@/lib/api";
import { redactInvoiceCosts } from "@/lib/redact";
import { finalizeInvoice } from "@/services/billing.service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const invoice = await finalizeInvoice(user, id, getClientIp(request));
  return NextResponse.json({ invoice: redactInvoiceCosts(invoice, user) });
});
