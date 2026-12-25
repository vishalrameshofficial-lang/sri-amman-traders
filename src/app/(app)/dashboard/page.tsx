import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  FilePlus2,
  FileText,
  IndianRupee,
  PackageSearch,
  Plus,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";
import { requirePageUser } from "@/lib/auth";
import { hasPermission, PERMISSION_META } from "@/lib/permissions";
import { formatDateInput, formatMoney, formatQty } from "@/lib/format";
import { getDashboardData } from "@/services/reports.service";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { DashboardCharts } from "@/components/dashboard-charts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InvoiceStatusBadge } from "@/components/status-badge";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const user = await requirePageUser();
  const [data, params] = await Promise.all([getDashboardData(user), searchParams]);
  const canViewInvoices =
    hasPermission(user, "canCreateInvoice") ||
    hasPermission(user, "canManageCustomers") ||
    hasPermission(user, "canRecordPayment") ||
    hasPermission(user, "canViewProfit");

  const deniedKey = params.denied ?? null;
  const deniedMeta = deniedKey ? PERMISSION_META.find((item) => item.key === deniedKey) : null;
  const deniedMessage = deniedKey
    ? deniedMeta
      ? `Your account does not have permission for "${deniedMeta.label}". Ask the owner if you need access.`
      : "Your account does not have permission to open that page."
    : null;

  const quickActions = [
    hasPermission(user, "canCreateInvoice")
      ? { href: "/billing/new", label: "New invoice", icon: FilePlus2 }
      : null,
    hasPermission(user, "canRecordPayment") ? { href: "/payments", label: "Record payment", icon: Wallet } : null,
    hasPermission(user, "canManagePurchases") ? { href: "/purchases", label: "New purchase", icon: ShoppingCart } : null,
    hasPermission(user, "canManageExpenses") ? { href: "/expenses", label: "Add expense", icon: Receipt } : null,
    hasPermission(user, "canViewMaterials") ? { href: "/materials", label: "Price list", icon: PackageSearch } : null,
    hasPermission(user, "canManageInventory") ? { href: "/inventory", label: "Adjust stock", icon: Warehouse } : null,
    hasPermission(user, "canManageCustomers") ? { href: "/customers", label: "Add customer", icon: Users } : null,
    hasPermission(user, "canViewProfit") ? { href: "/reports", label: "Financial reports", icon: BarChart3 } : null,
  ].filter((item): item is { href: string; label: string; icon: typeof Users } => item !== null);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`${data.monthLabel} overview`}
        title={`Welcome back, ${user.name.split(" ")[0]}`}
        description="Live position of sales, cash collections, receivables and stock. Sales, GST, collections and profit are tracked separately."
        actions={
          canViewInvoices ? (
            <>
              <Button asChild variant="outline">
                <Link href="/billing">
                  <FileText className="h-4 w-4" />
                  All invoices
                </Link>
              </Button>
              <Button asChild variant="accent">
                <Link href="/billing/new">
                  <Plus className="h-4 w-4" />
                  New invoice
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      {deniedMessage ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{deniedMessage}</span>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Revenue · this month"
          value={formatMoney(data.revenueThisMonth)}
          hint={`Excluding GST · ${data.invoicesThisMonth} finalized invoice${data.invoicesThisMonth === 1 ? "" : "s"}`}
          icon={TrendingUp}
          tone="navy"
          href={canViewInvoices ? "/billing" : undefined}
        />
        <KpiCard
          label="Collections · this month"
          value={formatMoney(data.collectionsThisMonth)}
          hint="Customer receipts actually received, including advances"
          icon={Wallet}
          tone="amber"
          href={hasPermission(user, "canRecordPayment") || hasPermission(user, "canViewProfit") ? "/payments" : undefined}
        />
        <KpiCard
          label="Outstanding receivables"
          value={formatMoney(data.outstandingTotal)}
          hint="Unpaid balances on finalized invoices"
          icon={IndianRupee}
          tone="rose"
          href={canViewInvoices ? "/billing?status=PARTIALLY_PAID" : undefined}
        />
        {data.canViewProfit ? (
          <KpiCard
            label="Net profit · this month"
            value={formatMoney(data.netProfitThisMonth)}
            hint={`Gross ${formatMoney(data.grossProfitThisMonth)} − expenses ${formatMoney(data.expensesThisMonth)}`}
            icon={BarChart3}
            tone={(data.netProfitThisMonth ?? 0) >= 0 ? "emerald" : "rose"}
            href="/reports"
          />
        ) : (
          <KpiCard
            label="Draft invoices"
            value={String(data.draftCount)}
            hint="Drafts do not affect stock, sales or GST until finalized"
            icon={FileText}
            tone="slate"
            href={canViewInvoices ? "/billing?status=DRAFT" : undefined}
          />
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Revenue vs collections</CardTitle>
              <CardDescription>
                Last six months · bars show sales revenue (excl. GST) and actual receipts
                {data.canViewProfit ? "; lines show gross and net profit" : ""}.
              </CardDescription>
            </div>
            <Badge variant="navy" className="hidden sm:inline-flex">
              Monthly
            </Badge>
          </CardHeader>
          <CardContent>
            <DashboardCharts data={data.monthlySeries} canViewProfit={data.canViewProfit} />
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle>Low stock alerts</CardTitle>
              <CardDescription>Materials at or below their minimum stock level.</CardDescription>
            </div>
            <Badge variant={data.lowStockCount > 0 ? "warning" : "success"}>{data.lowStockCount} low</Badge>
          </CardHeader>
          <CardContent className="flex-1">
            {data.lowStockItems.length === 0 ? (
              <EmptyState
                icon={Warehouse}
                title="Stock levels look healthy"
                description="No material is currently below its minimum stock level."
                className="py-8"
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.lowStockItems.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.name}</p>
                      <p className="text-xs text-slate-500">
                        {item.code} · minimum {formatQty(item.minimumStock)} {item.unit}
                      </p>
                    </div>
                    <Badge variant="warning">
                      {formatQty(item.available)} {item.unit}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
          <div className="border-t border-slate-100 px-5 py-3">
            <Link
              href="/inventory"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
            >
              Open inventory <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr]">
        {canViewInvoices ? (
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
              <div>
                <CardTitle>Recent invoices</CardTitle>
                <CardDescription>Latest drafts and finalized tax invoices.</CardDescription>
              </div>
              <Link href="/billing" className="text-xs font-bold text-primary hover:underline">
                View all
              </Link>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Grand total</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.recentInvoices.length === 0 ? (
                    <TableEmpty colSpan={6}>
                      No invoices yet.{" "}
                      {hasPermission(user, "canCreateInvoice") ? (
                        <Link href="/billing/new" className="font-semibold text-primary hover:underline">
                          Create your first invoice
                        </Link>
                      ) : null}
                    </TableEmpty>
                  ) : (
                    data.recentInvoices.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell>
                          <Link
                            href={`/billing/${invoice.id}`}
                            className="font-semibold text-primary hover:underline"
                          >
                            {invoice.invoiceNumber ?? "Draft"}
                          </Link>
                        </TableCell>
                        <TableCell className="max-w-[180px] truncate font-medium text-slate-800">
                          {invoice.customerName}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-500">
                          {formatDateInput(invoice.invoiceDate)}
                        </TableCell>
                        <TableCell>
                          <InvoiceStatusBadge status={invoice.status} />
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-slate-900">
                          {formatMoney(invoice.grandTotal)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-600">
                          {invoice.outstandingAmount > 0 ? formatMoney(invoice.outstandingAmount) : "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ) : null}

        <div className="space-y-5">
          {quickActions.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Quick actions</CardTitle>
                <CardDescription>Shortcuts to the tasks you can perform.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-2.5">
                  {quickActions.map((action) => (
                    <Link
                      key={action.href + action.label}
                      href={action.href}
                      className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5 text-[13px] font-semibold text-slate-700 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
                    >
                      <action.icon className="h-4 w-4 shrink-0 text-amber-600" />
                      <span className="truncate">{action.label}</span>
                    </Link>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Business at a glance</CardTitle>
              <CardDescription>Master data and workflow counts.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
                <div className="rounded-lg bg-slate-50 px-3.5 py-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Customers</dt>
                  <dd className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">{data.customerCount}</dd>
                </div>
                <div className="rounded-lg bg-slate-50 px-3.5 py-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Materials</dt>
                  <dd className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">{data.materialCount}</dd>
                </div>
                <div className="rounded-lg bg-slate-50 px-3.5 py-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Drafts pending</dt>
                  <dd className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">{data.draftCount}</dd>
                </div>
                <div className="rounded-lg bg-slate-50 px-3.5 py-3">
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Invoices · month</dt>
                  <dd className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                    {data.invoicesThisMonth}
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
