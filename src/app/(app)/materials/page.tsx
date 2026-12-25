import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { MaterialsClient } from "@/components/materials/materials-client";

export const metadata: Metadata = { title: "Materials & Pricing" };

export default async function MaterialsPage() {
  const user = await requirePageAnyPermission([
    "canViewMaterials",
    "canChangePrice",
    "canCreateInvoice",
    "canManageInventory",
    "canManagePurchases",
    "canViewProfit",
  ]);
  const canChangePrice = hasPermission(user, "canChangePrice");
  return (
    <MaterialsClient
      canChangePrice={canChangePrice}
      canSeeCost={canChangePrice || hasPermission(user, "canViewProfit")}
    />
  );
}
