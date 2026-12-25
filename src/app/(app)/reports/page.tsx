import type { Metadata } from "next";
import { requirePagePermission } from "@/lib/auth";
import { defaultReportRange } from "@/services/reports.service";
import { formatDateInput } from "@/lib/dates";
import { ReportsClient } from "@/components/reports/reports-client";

export const metadata: Metadata = { title: "Financial Reports" };

export default async function ReportsPage() {
  await requirePagePermission("canViewProfit");
  const { from, to } = defaultReportRange();
  return (
    <ReportsClient
      defaultFrom={formatDateInput(from)}
      defaultTo={formatDateInput(to)}
    />
  );
}
