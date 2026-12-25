import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { CustomersClient } from "@/components/customers/customers-client";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage() {
  const user = await requirePageAnyPermission([
    "canManageCustomers",
    "canCreateInvoice",
    "canRecordPayment",
    "canViewProfit",
  ]);
  return (
    <CustomersClient
      canManage={hasPermission(user, "canManageCustomers")}
      canChangePrice={hasPermission(user, "canChangePrice")}
      canRecordPayment={hasPermission(user, "canRecordPayment")}
      canCreateInvoice={hasPermission(user, "canCreateInvoice")}
      canViewProfit={hasPermission(user, "canViewProfit")}
    />
  );
}
