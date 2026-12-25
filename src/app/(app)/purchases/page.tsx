import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getSettings } from "@/services/settings.service";
import { PurchasesClient } from "@/components/purchases/purchases-client";

export const metadata: Metadata = { title: "Purchases" };

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PurchasesPage({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string }>;
}) {
  const user = await requirePageAnyPermission(["canManagePurchases", "canViewProfit"]);
  const [settings, params] = await Promise.all([getSettings(), searchParams]);
  const presetSupplierId =
    params.supplierId && UUID_REGEX.test(params.supplierId) ? params.supplierId : undefined;
  return (
    <PurchasesClient
      canManage={hasPermission(user, "canManagePurchases")}
      companyStateCode={settings.stateCode}
      presetSupplierId={presetSupplierId}
    />
  );
}
