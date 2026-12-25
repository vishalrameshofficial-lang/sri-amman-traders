import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, getClientIp } from "@/lib/api";
import { cancelPurchase } from "@/services/purchase.service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const purchase = await cancelPurchase(user, id, getClientIp(request));
  return NextResponse.json({ purchase });
});
