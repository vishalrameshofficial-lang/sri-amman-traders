import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { listStockMovements, listStockRows } from "@/services/inventory.service";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  const canViewStock =
    hasPermission(user, "canViewMaterials") ||
    hasPermission(user, "canManageInventory") ||
    hasPermission(user, "canCreateInvoice") ||
    hasPermission(user, "canChangePrice") ||
    hasPermission(user, "canViewProfit");
  if (!canViewStock) throw new ApiError(403, "You do not have permission to view inventory.");

  const [stock, movements] = await Promise.all([
    listStockRows({ includeInactive: true }),
    listStockMovements({ limit: 150 }),
  ]);
  const canSeeCost = hasPermission(user, "canChangePrice") || hasPermission(user, "canViewProfit");
  return NextResponse.json({
    stock,
    movements: canSeeCost ? movements : movements.map((m) => ({ ...m, unitCost: null })),
  });
});
