import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { InventoryClient } from "@/components/inventory/inventory-client";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  const user = await requirePageAnyPermission([
    "canViewMaterials",
    "canManageInventory",
    "canCreateInvoice",
    "canChangePrice",
    "canViewProfit",
  ]);
  return (
    <InventoryClient
      canAdjust={hasPermission(user, "canManageInventory")}
      canManageWarehouses={user.role === "OWNER"}
    />
  );
}
