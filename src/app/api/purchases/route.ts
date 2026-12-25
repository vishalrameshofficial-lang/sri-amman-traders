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
import { createPurchase, listPurchases } from "@/services/purchase.service";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  if (!hasPermission(user, "canManagePurchases") && !hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view purchases.");
  }
  const purchases = await listPurchases();
  return NextResponse.json({ purchases });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const purchase = await createPurchase(user, body, getClientIp(request));
  return NextResponse.json({ purchase }, { status: 201 });
});
