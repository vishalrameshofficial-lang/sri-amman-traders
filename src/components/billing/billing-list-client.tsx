"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Download,
  FilePlus2,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import type { InvoiceDTO, InvoiceSummaryDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { cn } from "@/lib/utils";
import { formatDateInput, formatMoney } from "@/lib/format";
import { INVOICE_STATUS_LABELS } from "@/lib/constants";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { InvoiceStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const TABS: Array<{ value: string; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "DRAFT", label: "Drafts" },
  { value: "FINALIZED", label: "Finalized" },
  { value: "PARTIALLY_PAID", label: "Partially paid" },
  { value: "PAID", label: "Paid" },
  { value: "CANCELLED", label: "Cancelled" },
];

export function BillingListClient({
  initialStatus,
  canCreate,
  canViewProfit,
  canRecordPayment,
}: {
  initialStatus: string;
  canCreate: boolean;
  canViewProfit: boolean;
  canRecordPayment: boolean;
}) {
  const router = useRouter();
  const [invoices, setInvoices] = useState<InvoiceSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ invoices: InvoiceSummaryDTO[] }>("/api/invoices");
      setInvoices(data.invoices);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: invoices.length };
    for (const inv of invoices) map[inv.status] = (map[inv.status] ?? 0) + 1;
    return map;
  }, [invoices]);

  const stats = useMemo(() => {
    const active = invoices.filter((i) => i.status !== "DRAFT" && i.status !== "CANCELLED");
    return {
      total: active.reduce((acc, i) => acc + i.grandTotal, 0),
      outstanding: active.reduce((acc, i) => acc + i.outstandingAmount, 0),
      tax: active.reduce((acc, i) => acc + i.taxTotal, 0),
      drafts: invoices.filter((i) => i.status === "DRAFT").length,
    };
  }, [invoices]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return invoices.filter((invoice) => {
      if (status !== "ALL" && invoice.status !== status) return false;
      if (!needle) return true;
      return (
        (invoice.invoiceNumber ?? "draft").toLowerCase().includes(needle) ||
        invoice.customerName.toLowerCase().includes(needle) ||
        (invoice.customerCompanyName ?? "").toLowerCase().includes(needle) ||
        (invoice.customerGstin ?? "").toLowerCase().includes(needle)
      );
    });
  }, [invoices, status, search]);

  async function quickFinalize(invoice: InvoiceSummaryDTO) {
    if (!window.confirm("Finalize this draft invoice? Stock will be deducted, an invoice number assigned, and the invoice becomes immutable.")) {
      return;
    }
    try {
      await apiRequest<{ invoice: InvoiceDTO }>(`/api/invoices/${invoice.id}/finalize`, { method: "POST" });
      toast.success("Invoice finalized.");
      await load();
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Sales & GST"
        title="Billing & Invoices"
        description="Draft, finalize and track GST tax invoices. Drafts never touch stock, sales or GST until finalized."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/api/reports/export?type=invoices&format=xlsx">
                <Download className="h-4 w-4" /> Export invoices
              </a>
            </Button>
            {canCreate ? (
              <Button asChild variant="accent">
                <Link href="/billing/new">
                  <FilePlus2 className="h-4 w-4" /> New invoice
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Invoiced value" value={formatMoney(stats.total)} hint="Finalized, paid and partly paid invoices incl. GST" icon={FileText} tone="navy" />
        <KpiCard label="GST billed" value={formatMoney(stats.tax)} hint="CGST + SGST + IGST on active invoices" icon={FileText} tone="amber" />
        <KpiCard label="Outstanding" value={formatMoney(stats.outstanding)} hint="Yet to be collected from customers" icon={Wallet} tone="rose" />
        <KpiCard label="Draft invoices" value={String(stats.drafts)} hint="Pending review or finalization" icon={FilePlus2} tone="slate" />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {TABS.map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setStatus(tab.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                    status === tab.value
                      ? "bg-primary text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                      status === tab.value ? "bg-white/15 text-white" : "bg-white text-slate-500",
                    )}
                  >
                    {counts[tab.value] ?? 0}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search invoice, customer, GSTIN"
                  className="h-9 pl-9"
                  aria-label="Search invoices"
                />
              </div>
              <Button type="button" variant="outline" size="icon" onClick={() => void load()} aria-label="Refresh invoices" disabled={loading}>
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </div>
          </div>

          {error ? (
            <div className="p-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                <span>{error}</span>
                <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
              </div>
            </div>
          ) : null}

          {loading && invoices.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading invoices...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={FileText}
                title={invoices.length === 0 ? "No invoices yet" : "No invoices match these filters"}
                description={
                  invoices.length === 0
                    ? canCreate
                      ? "Create your first tax invoice. It starts as a draft and only affects stock and GST when you finalize it."
                      : "Invoices created by the team will appear here."
                    : "Try another status tab or clear the search."
                }
                action={
                  invoices.length === 0 && canCreate ? (
                    <Button asChild variant="accent">
                      <Link href="/billing/new"><Plus className="h-4 w-4" /> New invoice</Link>
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Grand total</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell>
                      <Link href={`/billing/${invoice.id}`} className="font-bold text-primary hover:underline">
                        {invoice.invoiceNumber ?? "Draft"}
                      </Link>
                      {invoice.financialYear ? (
                        <p className="text-[11px] text-slate-400">FY {invoice.financialYear}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="max-w-[220px]">
                      <p className="truncate font-semibold text-slate-800">{invoice.customerName}</p>
                      <p className="truncate text-xs text-slate-500">
                        {[invoice.customerCompanyName, invoice.customerGstin].filter(Boolean).join(" · ") || "—"}
                      </p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(invoice.invoiceDate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(invoice.taxableAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(invoice.taxTotal)}</TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(invoice.grandTotal)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {invoice.status === "DRAFT" || invoice.status === "CANCELLED" ? (
                        <span className="text-slate-400">—</span>
                      ) : invoice.outstandingAmount > 0 ? (
                        <span className="font-semibold text-rose-600">{formatMoney(invoice.outstandingAmount)}</span>
                      ) : (
                        <span className="font-semibold text-emerald-600">Nil</span>
                      )}
                    </TableCell>
                    <TableCell><InvoiceStatusBadge status={invoice.status} /></TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1.5">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/billing/${invoice.id}`}>View</Link>
                        </Button>
                        {invoice.status === "DRAFT" && canCreate ? (
                          <>
                            <Button asChild size="sm" variant="ghost">
                              <Link href={`/billing/${invoice.id}/edit`}>Edit</Link>
                            </Button>
                            <Button size="sm" variant="accent" onClick={() => void quickFinalize(invoice)}>
                              Finalize
                            </Button>
                          </>
                        ) : null}
                        {invoice.status !== "DRAFT" && invoice.status !== "CANCELLED" && invoice.outstandingAmount > 0 && canRecordPayment ? (
                          <Button asChild size="sm" variant="ghost">
                            <Link href={`/payments?customerId=${invoice.customerId}&invoiceId=${invoice.id}`}>Collect</Link>
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && !loading ? (
                  <TableEmpty colSpan={9}>No invoices match the current filters.</TableEmpty>
                ) : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-xs leading-relaxed text-slate-500">
        Showing {filtered.length} of {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
        {status !== "ALL" ? ` · ${INVOICE_STATUS_LABELS[status] ?? status}` : ""}.{" "}
        {canViewProfit ? "Cost and margin columns are available on the invoice page." : "Purchase costs and margins are visible only to authorised users."}
      </p>
    </div>
  );
}
