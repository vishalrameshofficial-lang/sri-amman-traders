import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { BillingListClient } from "@/components/billing/billing-list-client";

export const metadata: Metadata = { title: "Billing & Invoices" };

const VIEW_KEYS = ["canCreateInvoice", "canManageCustomers", "canRecordPayment", "canViewProfit"] as const;

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requirePageAnyPermission([...VIEW_KEYS]);
  const params = await searchParams;
  const allowed = new Set(["ALL", "DRAFT", "FINALIZED", "PARTIALLY_PAID", "PAID", "CANCELLED"]);
  const initialStatus = params.status && allowed.has(params.status) ? params.status : "ALL";
  const canCreate = hasPermission(user, "canCreateInvoice");
  return (
    <BillingListClient
      initialStatus={initialStatus}
      canCreate={canCreate}
      canViewProfit={hasPermission(user, "canViewProfit")}
      canRecordPayment={hasPermission(user, "canRecordPayment")}
    />
  );
}
