import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getSettings } from "@/services/settings.service";
import { InvoiceBuilder } from "@/components/billing/invoice-builder";

export const metadata: Metadata = { title: "New Invoice" };

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ customerId?: string }>;
}) {
  const user = await requirePagePermission("canCreateInvoice");
  const [settings, params] = await Promise.all([getSettings(), searchParams]);
  const presetCustomerId =
    params.customerId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.customerId)
      ? params.customerId
      : undefined;
  return (
    <InvoiceBuilder
      mode="create"
      presetCustomerId={presetCustomerId}
      companyStateCode={settings.stateCode}
      canChangePrice={hasPermission(user, "canChangePrice")}
      canChangeGst={hasPermission(user, "canChangeGst")}
    />
  );
}
