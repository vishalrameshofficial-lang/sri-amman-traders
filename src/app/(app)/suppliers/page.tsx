import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { SuppliersClient } from "@/components/suppliers/suppliers-client";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage() {
  const user = await requirePageAnyPermission([
    "canManageSuppliers",
    "canManagePurchases",
    "canRecordPayment",
    "canViewProfit",
  ]);
  return (
    <SuppliersClient
      canManage={hasPermission(user, "canManageSuppliers")}
      canRecordPayment={hasPermission(user, "canRecordPayment")}
      canManagePurchases={hasPermission(user, "canManagePurchases")}
    />
  );
}
