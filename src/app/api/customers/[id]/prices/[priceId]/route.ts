import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, getClientIp } from "@/lib/api";
import { deleteCustomerPrice } from "@/services/pricing.service";

type Ctx = { params: Promise<{ id: string; priceId: string }> };

export const DELETE = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { priceId } = await params;
  const user = await requireApiUser();
  await deleteCustomerPrice(user, priceId, getClientIp(request));
  return NextResponse.json({ ok: true });
});
