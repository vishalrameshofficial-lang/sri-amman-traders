import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ApiError } from "@/lib/api";
import { redactInvoiceCosts } from "@/lib/redact";
import { getInvoiceDTO } from "@/services/billing.service";
import { InvoiceDetailClient } from "@/components/billing/invoice-detail-client";

export const metadata: Metadata = { title: "Invoice" };

const VIEW_KEYS = ["canCreateInvoice", "canManageCustomers", "canRecordPayment", "canViewProfit"] as const;

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageAnyPermission([...VIEW_KEYS]);
  const { id } = await params;
  let invoice;
  try {
    invoice = await getInvoiceDTO(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  // Never expose purchase costs to employees without profit permission.
  invoice = redactInvoiceCosts(invoice, user);
  return (
    <InvoiceDetailClient
      invoice={invoice}
      isOwner={user.role === "OWNER"}
      canCreate={hasPermission(user, "canCreateInvoice")}
      canViewProfit={hasPermission(user, "canViewProfit")}
      canRecordPayment={hasPermission(user, "canRecordPayment")}
    />
  );
}
