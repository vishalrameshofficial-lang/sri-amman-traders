import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { getPurchaseDTO } from "@/services/purchase.service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi<Ctx>(async (_request, { params }) => {
  const { id } = await params;
  const user = await requireApiUser();
  if (!hasPermission(user, "canManagePurchases") && !hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view purchases.");
  }
  const purchase = await getPurchaseDTO(id);
  return NextResponse.json({ purchase });
});
