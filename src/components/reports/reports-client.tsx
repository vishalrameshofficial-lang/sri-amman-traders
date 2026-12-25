"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  IndianRupee,
  Landmark,
  Loader2,
  Package,
  PiggyBank,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { ReportDataDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import {
  formatDateInput,
  formatMoney,
  formatPercent,
  formatQty,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { DashboardCharts } from "@/components/dashboard-charts";
import { InvoiceStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const PIE_COLORS = [
  "#1e3a5f",
  "#f59e0b",
  "#0ea5e9",
  "#10b981",
  "#e11d48",
  "#8b5cf6",
  "#64748b",
  "#f97316",
  "#14b8a6",
  "#a855f7",
  "#84cc16",
  "#ec4899",
];

function localDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function todayLocal(): string {
  return localDateString(new Date());
}

function displayDate(value: string): string {
  return formatDateInput(value);
}

function ExpenseDonut({ data }: { data: Array<{ category: string; amount: number }> }) {
  const total = data.reduce((sum, entry) => sum + entry.amount, 0);
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="h-[220px] w-full max-w-[240px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="category"
              innerRadius={58}
              outerRadius={88}
              paddingAngle={2}
              strokeWidth={0}
            >
              {data.map((entry, index) => (
                <Cell key={entry.category} fill={PIE_COLORS[index % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                borderRadius: 12,
                border: "1px solid #e2e8f0",
                boxShadow: "0 12px 32px -12px rgb(15 23 42 / 0.18)",
                fontSize: 12,
                fontFamily: "inherit",
              }}
              formatter={(value, name) => [formatMoney(Number(value)), String(name)]}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {data.map((entry, index) => (
          <li key={entry.category} className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }}
              />
              <span className="truncate font-semibold text-slate-700">{entry.category}</span>
            </span>
            <span className="shrink-0 tabular-nums text-slate-600">
              {formatMoney(entry.amount)}
              <span className="ml-1.5 text-[10px] text-slate-400">
                {total > 0 ? Math.round((entry.amount / total) * 100) : 0}%
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReportsClient({
  defaultFrom,
  defaultTo,
}: {
  defaultFrom: string;
  defaultTo: string;
}) {
  const [fromInput, setFromInput] = useState(defaultFrom);
  const [toInput, setToInput] = useState(defaultTo);
  const [applied, setApplied] = useState({ from: defaultFrom, to: defaultTo });
  const [report, setReport] = useState<ReportDataDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { from, to } = applied;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
      setError("Choose both a valid from date and to date.");
      setLoading(false);
      return;
    }
    if (from > to) {
      setError("The 'from' date must be on or before the 'to' date.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from, to });
      const data = await apiRequest<{ report: ReportDataDTO }>(`/api/reports?${params.toString()}`);
      setReport(data.report);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyRange(nextFrom: string, nextTo: string) {
    setFromInput(nextFrom);
    setToInput(nextTo);
    setApplied({ from: nextFrom, to: nextTo });
  }

  function handleApply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fromInput || !toInput) {
      setError("Choose both a from date and a to date.");
      return;
    }
    applyRange(fromInput, toInput);
  }

  function applyPreset(kind: "today" | "thisMonth" | "lastMonth" | "thisFy") {
    const now = new Date();
    const today = todayLocal();
    if (kind === "today") {
      applyRange(today, today);
      return;
    }
    if (kind === "thisMonth") {
      applyRange(localDateString(new Date(now.getFullYear(), now.getMonth(), 1)), today);
      return;
    }
    if (kind === "lastMonth") {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      applyRange(localDateString(first), localDateString(last));
      return;
    }
    // Indian financial year: 1 April to 31 March.
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    applyRange(`${fyStartYear}-04-01`, today);
  }

  const rangeValid = Boolean(applied.from && applied.to && applied.from <= applied.to);
  const exportBase = `/api/reports/export?from=${encodeURIComponent(applied.from)}&to=${encodeURIComponent(applied.to)}`;

  const pnl = report?.pnl ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights"
        title="Financial Reports"
        description="Profit & loss, GST summary, collections, receivables and sales analytics for your chosen period. Sales, GST, cash collections and profit are kept strictly separate."
        actions={
          report && rangeValid ? (
            <>
              <Button asChild variant="outline">
                <a href={`${exportBase}&type=full&format=xlsx`}>
                  <FileSpreadsheet className="h-4 w-4" /> Download Excel
                </a>
              </Button>
              <Button asChild variant="accent">
                <a href={`${exportBase}&type=full&format=pdf`}>
                  <Download className="h-4 w-4" /> Download PDF
                </a>
              </Button>
            </>
          ) : null
        }
      />

      <Card>
        <CardContent className="p-4">
          <form onSubmit={handleApply} className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between" noValidate>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="report-from" className="text-[11px] uppercase tracking-wider text-slate-500">
                  From date
                </Label>
                <Input
                  id="report-from"
                  type="date"
                  value={fromInput}
                  onChange={(event) => setFromInput(event.target.value)}
                  className="h-9 w-[150px] text-xs"
                  disabled={loading}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="report-to" className="text-[11px] uppercase tracking-wider text-slate-500">
                  To date
                </Label>
                <Input
                  id="report-to"
                  type="date"
                  value={toInput}
                  onChange={(event) => setToInput(event.target.value)}
                  className="h-9 w-[150px] text-xs"
                  disabled={loading}
                />
              </div>
              <Button type="submit" variant="default" size="sm" className="h-9" disabled={loading}>
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <BarChart3 className="h-3.5 w-3.5" />}
                Generate report
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Quick ranges</span>
              {([
                ["thisMonth", "This month"],
                ["lastMonth", "Last month"],
                ["thisFy", "This financial year"],
                ["today", "Today"],
              ] as const).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => applyPreset(kind)}
                  disabled={loading}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary disabled:opacity-50"
                >
                  {label}
                </button>
              ))}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-8 w-8"
                onClick={() => void load()}
                disabled={loading || !rangeValid}
                aria-label="Refresh report"
                title="Refresh report"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              </Button>
            </div>
          </form>
          {report ? (
            <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
              Showing period <strong className="text-slate-700">{displayDate(report.from)}</strong> to{" "}
              <strong className="text-slate-700">{displayDate(report.to)}</strong> · {report.pnl.invoiceCount}{" "}
              finalized invoice{report.pnl.invoiceCount === 1 ? "" : "s"} · Outstanding receivables shown net of
              advances (all invoices) as at report generation.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {error}
          </span>
          {rangeValid ? (
            <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      {loading && !report ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-24 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Building financial report...
        </div>
      ) : null}

      {report && pnl ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Revenue (excl. GST)"
              value={formatMoney(pnl.revenue)}
              hint={`${pnl.invoiceCount} finalized invoice${pnl.invoiceCount === 1 ? "" : "s"} · Total sales incl. GST ${formatMoney(pnl.totalSales)}`}
              icon={IndianRupee}
              tone="navy"
            />
            <KpiCard
              label="GST collected"
              value={formatMoney(pnl.gstCollected)}
              hint={`CGST ${formatMoney(pnl.cgst)} · SGST ${formatMoney(pnl.sgst)} · IGST ${formatMoney(pnl.igst)}`}
              icon={Landmark}
              tone="amber"
            />
            <KpiCard
              label="Collections"
              value={formatMoney(pnl.collections)}
              hint="Customer receipts in period — cash basis, separate from sales"
              icon={Wallet}
              tone="emerald"
            />
            <KpiCard
              label="Outstanding receivables"
              value={formatMoney(report.receivablesTotal)}
              hint="Unpaid balance on finalized invoices (all time)"
              icon={Clock}
              tone="rose"
            />
            <KpiCard
              label="Cost of goods sold"
              value={formatMoney(pnl.cogs)}
              hint="Purchase cost of items on finalized invoices"
              icon={Package}
              tone="sky"
            />
            <KpiCard
              label="Gross profit"
              value={formatMoney(pnl.grossProfit)}
              hint={`Gross margin ${formatPercent(pnl.grossMarginPercent)}`}
              icon={TrendingUp}
              tone={pnl.grossProfit >= 0 ? "emerald" : "rose"}
            />
            <KpiCard
              label="Operating expenses"
              value={formatMoney(pnl.totalExpenses)}
              hint={`${pnl.expensesByCategory.length} categor${pnl.expensesByCategory.length === 1 ? "y" : "ies"} in period`}
              icon={Receipt}
              tone="amber"
            />
            <KpiCard
              label="Net profit"
              value={formatMoney(pnl.netProfit)}
              hint={`Net margin ${formatPercent(pnl.netMarginPercent)}`}
              icon={PiggyBank}
              tone={pnl.netProfit >= 0 ? "navy" : "rose"}
            />
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>
              <strong>How to read this report:</strong> Revenue is the taxable value of finalized invoices excluding
              GST. GST collected is a liability, not income. Collections are customer cash receipts during the period
              and can differ from revenue because of credit sales and advances. Profit deducts COGS (from purchase
              costs captured at finalization) and operating expenses. Cancelled invoices are excluded.
            </span>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Revenue, collections &amp; profit trend</CardTitle>
                  <CardDescription>Month-wise sales (excl. GST), customer collections, gross profit and net profit.</CardDescription>
                </div>
                <Badge variant="outline">{report.monthly.length} month{report.monthly.length === 1 ? "" : "s"}</Badge>
              </CardHeader>
              <CardContent>
                {report.monthly.length === 0 ? (
                  <EmptyState icon={BarChart3} title="No monthly data" description="No months in the selected range." />
                ) : (
                  <DashboardCharts data={report.monthly} canViewProfit />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Expenses by category</CardTitle>
                  <CardDescription>Operating costs recorded in this period.</CardDescription>
                </div>
                <Badge variant="accent">{formatMoney(pnl.totalExpenses)}</Badge>
              </CardHeader>
              <CardContent>
                {pnl.expensesByCategory.length === 0 ? (
                  <EmptyState
                    icon={Receipt}
                    title="No expenses in this period"
                    description="Record expenses to see the operating-cost breakdown here."
                    className="py-8"
                  />
                ) : (
                  <ExpenseDonut data={pnl.expensesByCategory} />
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Profit &amp; loss statement</CardTitle>
              <CardDescription>
                {displayDate(pnl.from)} to {displayDate(pnl.to)} · prepared on an accrual basis from finalized tax invoices and expenses.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <Table className="min-w-[620px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Particulars</TableHead>
                    <TableHead className="text-right">Amount (₹)</TableHead>
                    <TableHead className="w-[42%] pr-5 text-right">Basis / note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="pl-5 font-semibold text-slate-800">Revenue from operations</TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(pnl.revenue)}</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Taxable value of finalized invoices (excl. GST)</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="pl-5 text-slate-600">Add: CGST collected</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(pnl.cgst)}</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Central GST output on intra-state sales</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="pl-5 text-slate-600">Add: SGST collected</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(pnl.sgst)}</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">State GST output on intra-state sales</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="pl-5 text-slate-600">Add: IGST collected</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(pnl.igst)}</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Integrated GST output on inter-state sales</TableCell>
                  </TableRow>
                  <TableRow className="bg-slate-50/70">
                    <TableCell className="pl-5 font-bold text-slate-900">Total sales including GST</TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(pnl.totalSales)}</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Revenue + GST collected</TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="pl-5 text-slate-600">Less: Cost of goods sold</TableCell>
                    <TableCell className="text-right tabular-nums text-rose-700">({formatMoney(pnl.cogs)})</TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Cost of materials on finalized invoices</TableCell>
                  </TableRow>
                  <TableRow className="bg-emerald-50/50">
                    <TableCell className="pl-5 font-bold text-slate-900">Gross profit</TableCell>
                    <TableCell className={cn("text-right font-bold tabular-nums", pnl.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700")}>
                      {formatMoney(pnl.grossProfit)}
                    </TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Gross margin {formatPercent(pnl.grossMarginPercent)}</TableCell>
                  </TableRow>
                  {pnl.expensesByCategory.map((entry) => (
                    <TableRow key={entry.category}>
                      <TableCell className="pl-9 text-slate-600">Less: {entry.category}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-700">({formatMoney(entry.amount)})</TableCell>
                      <TableCell className="pr-5 text-right text-xs text-slate-500">Operating expense</TableCell>
                    </TableRow>
                  ))}
                  {(pnl.expensesByCategory.length > 0) && (
                    <TableRow>
                      <TableCell className="pl-5 font-semibold text-slate-800">Total operating expenses</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-rose-700">({formatMoney(pnl.totalExpenses)})</TableCell>
                      <TableCell className="pr-5 text-right text-xs text-slate-500">Sum of expense categories</TableCell>
                    </TableRow>
                  )}
                  <TableRow className="bg-primary/[0.04]">
                    <TableCell className="pl-5 text-base font-extrabold text-slate-900">Net profit before tax</TableCell>
                    <TableCell className={cn("text-right text-base font-extrabold tabular-nums", pnl.netProfit >= 0 ? "text-primary" : "text-rose-700")}>
                      {formatMoney(pnl.netProfit)}
                    </TableCell>
                    <TableCell className="pr-5 text-right text-xs text-slate-500">Net margin {formatPercent(pnl.netMarginPercent)}</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
              <div className="grid gap-3 border-t border-slate-100 px-5 py-4 text-xs sm:grid-cols-3">
                <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Customer collections (memo)</p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-800">{formatMoney(pnl.collections)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Cash received in period, not added to revenue.</p>
                </div>
                <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Purchases recorded (memo)</p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-800">{formatMoney(pnl.purchases)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Supplier bills incl. GST in period; stock, not expense.</p>
                </div>
                <div className="rounded-lg bg-slate-50 px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Outstanding receivables (memo)</p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-800">{formatMoney(report.receivablesTotal)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">Net of customer advances; balance sheet item.</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>GST rate summary</CardTitle>
                  <CardDescription>Output tax by GST rate on finalized sales in the period.</CardDescription>
                </div>
                <Badge variant="accent">{formatMoney(pnl.gstCollected)}</Badge>
              </CardHeader>
              <CardContent className="p-0">
                <Table className="min-w-[560px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Rate</TableHead>
                      <TableHead className="text-right">Taxable value</TableHead>
                      <TableHead className="text-right">CGST</TableHead>
                      <TableHead className="text-right">SGST</TableHead>
                      <TableHead className="text-right">IGST</TableHead>
                      <TableHead className="pr-5 text-right">Total tax</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.gstSummary.map((row) => (
                      <TableRow key={row.rate}>
                        <TableCell className="pl-5 font-semibold text-slate-800">{row.rate}%</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(row.taxableValue)}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-600">{formatMoney(row.cgst)}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-600">{formatMoney(row.sgst)}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-600">{formatMoney(row.igst)}</TableCell>
                        <TableCell className="pr-5 text-right font-bold tabular-nums text-slate-900">{formatMoney(row.tax)}</TableCell>
                      </TableRow>
                    ))}
                    {report.gstSummary.length === 0 ? <TableEmpty colSpan={6}>No GST-liable sales in this period.</TableEmpty> : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Collections by payment method</CardTitle>
                  <CardDescription>Customer receipts received during the period.</CardDescription>
                </div>
                <Badge variant="success">{formatMoney(pnl.collections)}</Badge>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Method</TableHead>
                      <TableHead className="pr-5 text-right">Amount collected</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.paymentsTotalByMethod.map((row) => (
                      <TableRow key={row.method}>
                        <TableCell className="pl-5 font-semibold text-slate-700">{row.method}</TableCell>
                        <TableCell className="pr-5 text-right font-bold tabular-nums text-slate-900">
                          {formatMoney(row.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                    {report.paymentsTotalByMethod.length === 0 ? (
                      <TableEmpty colSpan={2}>No customer collections recorded in this period.</TableEmpty>
                    ) : null}
                  </TableBody>
                </Table>
                <div className="flex items-center gap-2 border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500">
                  <CreditCard className="h-3.5 w-3.5" />
                  Collections include advances received from customers; they are not the same as sales revenue.
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Top customers</CardTitle>
                  <CardDescription>Highest revenue customers in the selected period.</CardDescription>
                </div>
                <Users className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Customer</TableHead>
                      <TableHead className="text-right">Revenue (excl. GST)</TableHead>
                      <TableHead className="pr-5 text-right">Outstanding (all time)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.topCustomers.map((customer) => (
                      <TableRow key={customer.customerId}>
                        <TableCell className="pl-5 font-semibold text-slate-800">{customer.name}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-slate-900">
                          {formatMoney(customer.revenue)}
                        </TableCell>
                        <TableCell className={cn("pr-5 text-right tabular-nums", customer.outstanding > 0 ? "font-semibold text-rose-600" : "text-slate-400")}>
                          {customer.outstanding > 0 ? formatMoney(customer.outstanding) : "Nil"}
                        </TableCell>
                      </TableRow>
                    ))}
                    {report.topCustomers.length === 0 ? <TableEmpty colSpan={3}>No customer sales in this period.</TableEmpty> : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Top materials by revenue</CardTitle>
                  <CardDescription>Best-selling materials in the period with gross profit.</CardDescription>
                </div>
                <Boxes className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Material</TableHead>
                      <TableHead className="text-right">Quantity</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                      <TableHead className="pr-5 text-right">Gross profit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.topMaterials.map((material) => (
                      <TableRow key={material.materialId}>
                        <TableCell className="pl-5 font-semibold text-slate-800">{material.name}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums text-slate-600">
                          {formatQty(material.quantity)} <span className="text-[11px] text-slate-400">{material.unit}</span>
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums text-slate-900">
                          {formatMoney(material.revenue)}
                        </TableCell>
                        <TableCell className={cn("pr-5 text-right font-semibold tabular-nums", material.profit >= 0 ? "text-emerald-700" : "text-rose-600")}>
                          {formatMoney(material.profit)}
                        </TableCell>
                      </TableRow>
                    ))}
                    {report.topMaterials.length === 0 ? <TableEmpty colSpan={4}>No material sales in this period.</TableEmpty> : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle>Invoices in period</CardTitle>
                <CardDescription>Finalized, partially paid and paid tax invoices — drafts and cancelled invoices excluded.</CardDescription>
              </div>
              <Badge variant="outline">{report.invoices.length} invoice{report.invoices.length === 1 ? "" : "s"}</Badge>
            </CardHeader>
            <CardContent className="p-0">
              <div className="max-h-[460px] overflow-auto">
                <Table className="min-w-[1040px]">
                  <TableHeader className="sticky top-0 z-10">
                    <TableRow>
                      <TableHead className="pl-5">Invoice</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead className="text-right">Taxable value</TableHead>
                      <TableHead className="text-right">GST</TableHead>
                      <TableHead className="text-right">Grand total</TableHead>
                      <TableHead className="text-right">Outstanding</TableHead>
                      <TableHead className="pr-5">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.invoices.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell className="pl-5">
                          <Link href={`/billing/${invoice.id}`} className="font-bold text-primary hover:underline">
                            {invoice.invoiceNumber ?? "—"}
                          </Link>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-slate-600">{displayDate(invoice.invoiceDate)}</TableCell>
                        <TableCell className="max-w-[210px]">
                          <p className="truncate font-semibold text-slate-800">{invoice.customerName}</p>
                          {invoice.customerCompanyName ? (
                            <p className="truncate text-[11px] text-slate-400">{invoice.customerCompanyName}</p>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(invoice.taxableAmount)}</TableCell>
                        <TableCell className="text-right tabular-nums text-slate-600">{formatMoney(invoice.taxTotal)}</TableCell>
                        <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(invoice.grandTotal)}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", invoice.outstandingAmount > 0 ? "font-semibold text-rose-600" : "text-slate-400")}>
                          {invoice.outstandingAmount > 0 ? formatMoney(invoice.outstandingAmount) : "Nil"}
                        </TableCell>
                        <TableCell className="pr-5">
                          <InvoiceStatusBadge status={invoice.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                    {report.invoices.length === 0 ? <TableEmpty colSpan={8}>No finalized invoices in this period.</TableEmpty> : null}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <CardTitle>Expense entries in period</CardTitle>
                  <CardDescription>Operating expenses included in the net profit above.</CardDescription>
                </div>
                <Badge variant="accent">{formatMoney(pnl.totalExpenses)}</Badge>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-[360px] overflow-auto">
                  <Table className="min-w-[620px]">
                    <TableHeader className="sticky top-0 z-10">
                      <TableRow>
                        <TableHead className="pl-5">Date</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead className="pr-5 text-right">Amount</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.expenseRows.map((expense) => (
                        <TableRow key={expense.id}>
                          <TableCell className="whitespace-nowrap pl-5 text-slate-600">{displayDate(expense.expenseDate)}</TableCell>
                          <TableCell>
                            <Badge variant="navy">{expense.expenseCategory}</Badge>
                          </TableCell>
                          <TableCell className="max-w-[260px] whitespace-normal text-xs text-slate-600">{expense.description}</TableCell>
                          <TableCell className="pr-5 text-right font-semibold tabular-nums text-slate-900">{formatMoney(expense.amount)}</TableCell>
                        </TableRow>
                      ))}
                      {report.expenseRows.length === 0 ? <TableEmpty colSpan={4}>No expenses recorded in this period.</TableEmpty> : null}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Download &amp; export</CardTitle>
                <CardDescription>Take this report offline as a printable PDF or Excel workbook.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {rangeValid ? (
                  <>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Button asChild variant="default">
                        <a href={`${exportBase}&type=full&format=pdf`}>
                          <FileText className="h-4 w-4" /> Full report PDF
                        </a>
                      </Button>
                      <Button asChild variant="accent">
                        <a href={`${exportBase}&type=full&format=xlsx`}>
                          <FileSpreadsheet className="h-4 w-4" /> Full report Excel
                        </a>
                      </Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Button asChild variant="outline" size="sm">
                        <a href={`${exportBase}&type=invoices&format=xlsx`}>
                          <Download className="h-3.5 w-3.5" /> Invoices register
                        </a>
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <a href={`${exportBase}&type=payments&format=xlsx`}>
                          <Download className="h-3.5 w-3.5" /> Payments register
                        </a>
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <a href={`${exportBase}&type=stock&format=xlsx`}>
                          <Download className="h-3.5 w-3.5" /> Stock summary
                        </a>
                      </Button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      The full financial PDF is an A4 printable report. Excel workbooks contain detailed sheets for
                      reconciliation. Stock summary always reflects current stock across warehouses.
                    </p>
                  </>
                ) : (
                  <p className="rounded-lg bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                    Choose a valid date range to enable downloads.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}

      {!loading && !report && !error ? (
        <EmptyState
          icon={BarChart3}
          title="No report generated yet"
          description="Choose a period and generate the report."
        />
      ) : null}
    </div>
  );
}
