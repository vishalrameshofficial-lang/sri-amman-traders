import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ApiError } from "@/lib/api";
import { redactInvoiceCosts } from "@/lib/redact";
import { getSettings } from "@/services/settings.service";
import { getInvoiceDTO } from "@/services/billing.service";
import { InvoiceBuilder } from "@/components/billing/invoice-builder";

export const metadata: Metadata = { title: "Edit Draft Invoice" };

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("canCreateInvoice");
  const { id } = await params;
  let invoice;
  try {
    invoice = await getInvoiceDTO(id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (invoice.status !== "DRAFT") redirect(`/billing/${id}`);
  const settings = await getSettings();
  return (
    <InvoiceBuilder
      mode="edit"
      invoice={redactInvoiceCosts(invoice, user)}
      companyStateCode={settings.stateCode}
      canChangePrice={hasPermission(user, "canChangePrice")}
      canChangeGst={hasPermission(user, "canChangeGst")}
    />
  );
}
