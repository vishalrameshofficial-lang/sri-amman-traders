import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, parseBody, getClientIp } from "@/lib/api";
import { customerPriceSchema } from "@/lib/validation";
import { addCustomerPrice } from "@/services/pricing.service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const input = await parseBody(request, customerPriceSchema);
  const price = await addCustomerPrice(user, id, input, getClientIp(request));
  return NextResponse.json({ price: { id: price.id } }, { status: 201 });
});
