import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { PaymentsClient } from "@/components/payments/payments-client";

export const metadata: Metadata = { title: "Payments" };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function asUuid(value: string | undefined): string | undefined {
  return value && UUID_REGEX.test(value) ? value : undefined;
}

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{
    partyType?: string;
    customerId?: string;
    invoiceId?: string;
    supplierId?: string;
    pay?: string;
  }>;
}) {
  const user = await requirePageAnyPermission(["canRecordPayment", "canManageCustomers", "canViewProfit"]);
  const params = await searchParams;
  const canRecord = hasPermission(user, "canRecordPayment");
  const presetCustomerId = asUuid(params.customerId);
  const presetInvoiceId = presetCustomerId ? asUuid(params.invoiceId) : undefined;
  const presetSupplierId = asUuid(params.supplierId);
  const initialPartyFilter: "ALL" | "CUSTOMER" | "SUPPLIER" =
    params.partyType === "SUPPLIER" || presetSupplierId
      ? "SUPPLIER"
      : params.partyType === "CUSTOMER" || presetCustomerId
        ? "CUSTOMER"
        : "ALL";
  const openFormInitially =
    canRecord && (params.pay === "true" || params.pay === "1" || Boolean(presetInvoiceId));

  return (
    <PaymentsClient
      canRecord={canRecord}
      initialPartyFilter={initialPartyFilter}
      presetCustomerId={presetCustomerId}
      presetSupplierId={presetSupplierId}
      presetInvoiceId={presetInvoiceId}
      openFormInitially={openFormInitially}
    />
  );
}
