import type { Metadata } from "next";
import { requirePageAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { ExpensesClient } from "@/components/expenses/expenses-client";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage() {
  const user = await requirePageAnyPermission(["canManageExpenses", "canViewProfit"]);
  return <ExpensesClient canManage={hasPermission(user, "canManageExpenses")} />;
}
