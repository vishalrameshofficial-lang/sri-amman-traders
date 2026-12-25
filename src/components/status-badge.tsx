import * as React from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { INVOICE_STATUS_LABELS } from "@/lib/constants";

const INVOICE_STATUS_VARIANT: Record<string, BadgeProps["variant"]> = {
  DRAFT: "muted",
  FINALIZED: "info",
  PARTIALLY_PAID: "warning",
  PAID: "success",
  CANCELLED: "destructive",
};

export function InvoiceStatusBadge({ status }: { status: string }) {
  return <Badge variant={INVOICE_STATUS_VARIANT[status] ?? "muted"}>{INVOICE_STATUS_LABELS[status] ?? status}</Badge>;
}

export function PurchaseStatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={status === "CANCELLED" ? "destructive" : "success"}>
      {status === "CANCELLED" ? "Cancelled" : "Received"}
    </Badge>
  );
}
