import { hasPermission, type PermissionSet, type Role } from "@/lib/permissions";
import type { InvoiceDTO } from "@/types";

/**
 * Purchase costs on invoice lines are commercial secrets. Employees without
 * `canViewProfit` must never receive unit cost / cost amount values from the API,
 * even though the invoice detail page itself is accessible to them.
 */
export function redactInvoiceCosts(
  invoice: InvoiceDTO,
  actor: { role: Role; permissions: PermissionSet },
): InvoiceDTO {
  if (hasPermission(actor, "canViewProfit")) return invoice;
  return {
    ...invoice,
    items: invoice.items.map((item) => ({ ...item, unitCost: 0, costAmount: 0 })),
  };
}
