import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { listPriceHistory } from "@/services/materials.service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi<Ctx>(async (_request, { params }) => {
  const { id } = await params;
  const user = await requireApiUser();
  if (!hasPermission(user, "canChangePrice") && !hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view price history (it includes purchase costs).");
  }
  const history = await listPriceHistory(id, 200);
  return NextResponse.json({ history });
});
