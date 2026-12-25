"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CustomerOptionDTO,
  InvoiceSummaryDTO,
  PaymentDTO,
  SupplierOptionDTO,
} from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import {
  formatDateInput,
  formatDateTime,
  formatMoney,
  todayDate,
} from "@/lib/format";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethodValue } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { InvoiceStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type OutstandingInvoice = {
  id: string;
  invoiceNumber: string | null;
  invoiceDate: string;
  grandTotal: number;
  paidAmount: number;
  outstandingAmount: number;
};

type PartyFilter = "ALL" | "CUSTOMER" | "SUPPLIER";
type AllocationMode = "AUTO" | "MANUAL";

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function pct(value: number, total: number): string {
  if (total <= 0) return "0%";
  return `${Math.round((value / total) * 100)}%`;
}

export function PaymentsClient({
  canRecord,
  initialPartyFilter,
  presetCustomerId,
  presetSupplierId,
  presetInvoiceId,
  openFormInitially,
}: {
  canRecord: boolean;
  initialPartyFilter: PartyFilter;
  presetCustomerId?: string;
  presetSupplierId?: string;
  presetInvoiceId?: string;
  openFormInitially: boolean;
}) {
  const router = useRouter();
  const [payments, setPayments] = useState<PaymentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [partyFilter, setPartyFilter] = useState<PartyFilter>(initialPartyFilter);
  const [partyIdFilter, setPartyIdFilter] = useState<string | undefined>(
    presetSupplierId ?? presetCustomerId,
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");

  const [customers, setCustomers] = useState<CustomerOptionDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOptionDTO[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);

  const [viewing, setViewing] = useState<PaymentDTO | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(canRecord && openFormInitially);
  const [formPartyType, setFormPartyType] = useState<"CUSTOMER" | "SUPPLIER">(
    presetSupplierId ? "SUPPLIER" : "CUSTOMER",
  );
  const [partyId, setPartyId] = useState(presetSupplierId ?? presetCustomerId ?? "");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>("CASH");
  const [transactionReference, setTransactionReference] = useState("");
  const [paymentDate, setPaymentDate] = useState(todayDate());
  const [notes, setNotes] = useState("");
  const [allocationMode, setAllocationMode] = useState<AllocationMode>(
    presetInvoiceId ? "MANUAL" : "AUTO",
  );
  const [targetInvoiceId, setTargetInvoiceId] = useState<string | null>(
    presetInvoiceId ?? null,
  );
  const [outstanding, setOutstanding] = useState<OutstandingInvoice[]>([]);
  const [outstandingLoading, setOutstandingLoading] = useState(false);
  const [outstandingError, setOutstandingError] = useState<string | null>(null);
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (partyFilter !== "ALL") params.set("partyType", partyFilter);
      if (partyIdFilter) params.set("partyId", partyIdFilter);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const query = params.toString();
      const data = await apiRequest<{ payments: PaymentDTO[] }>(
        `/api/payments${query ? `?${query}` : ""}`,
      );
      setPayments(data.payments);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [partyFilter, partyIdFilter, from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadOptions = useCallback(async () => {
    if (!canRecord) return;
    setOptionsLoading(true);
    try {
      const [customerData, supplierData] = await Promise.all([
        apiRequest<{ customers: CustomerOptionDTO[] }>("/api/customers/options"),
        apiRequest<{ suppliers: SupplierOptionDTO[] }>("/api/suppliers/options"),
      ]);
      setCustomers(customerData.customers);
      setSuppliers(supplierData.suppliers);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, [canRecord]);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  // Load outstanding invoices whenever the customer or form state changes.
  useEffect(() => {
    if (!formOpen || formPartyType !== "CUSTOMER" || !partyId) {
      setOutstanding([]);
      setOutstandingError(null);
      setOutstandingLoading(false);
      return;
    }
    let cancelled = false;
    setOutstandingLoading(true);
    setOutstandingError(null);
    apiRequest<{ invoices: OutstandingInvoice[] }>(
      `/api/payments/outstanding?customerId=${encodeURIComponent(partyId)}`,
    )
      .then((data) => {
        if (cancelled) return;
        setOutstanding(data.invoices);
        setAllocations((previous) => {
          const next: Record<string, string> = {};
          for (const invoice of data.invoices) {
            if (previous[invoice.id] !== undefined) next[invoice.id] = previous[invoice.id];
          }
          if (targetInvoiceId) {
            const target = data.invoices.find((invoice) => invoice.id === targetInvoiceId);
            if (target && next[target.id] === undefined) {
              next[target.id] = String(target.outstandingAmount);
            }
          }
          return next;
        });
        if (targetInvoiceId) {
          const target = data.invoices.find((invoice) => invoice.id === targetInvoiceId);
          if (target) {
            setAllocationMode("MANUAL");
            setAmount((previous) => (previous.trim() === "" ? String(target.outstandingAmount) : previous));
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOutstanding([]);
          setOutstandingError(errorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setOutstandingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [formOpen, formPartyType, partyId, targetInvoiceId]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return payments;
    return payments.filter((payment) => {
      const allocationText = payment.allocations
        .map((allocation) => allocation.invoiceNumber ?? "")
        .join(" ");
      return (
        payment.receiptNumber.toLowerCase().includes(needle) ||
        payment.partyName.toLowerCase().includes(needle) ||
        (payment.transactionReference ?? "").toLowerCase().includes(needle) ||
        (PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod)
          .toLowerCase()
          .includes(needle) ||
        allocationText.toLowerCase().includes(needle) ||
        (payment.notes ?? "").toLowerCase().includes(needle)
      );
    });
  }, [payments, search]);

  const stats = useMemo(() => {
    const received = payments.filter((p) => p.partyType === "CUSTOMER");
    const paid = payments.filter((p) => p.partyType === "SUPPLIER");
    return {
      receivedTotal: received.reduce((sum, p) => sum + p.amount, 0),
      receivedAllocated: received.reduce(
        (sum, p) => sum + p.amount - p.unallocatedAmount,
        0,
      ),
      advances: received.reduce((sum, p) => sum + p.unallocatedAmount, 0),
      supplierTotal: paid.reduce((sum, p) => sum + p.amount, 0),
      receivedCount: received.length,
      supplierCount: paid.length,
    };
  }, [payments]);

  const amountNumber = Number(amount);
  const amountValid = amount.trim() !== "" && Number.isFinite(amountNumber) && amountNumber > 0;
  const previewAmount = amountValid ? round2(amountNumber) : 0;

  const manualAllocations = useMemo(() => {
    if (formPartyType !== "CUSTOMER") return [] as Array<{ invoice: OutstandingInvoice; amount: number }>;
    const result: Array<{ invoice: OutstandingInvoice; amount: number }> = [];
    for (const invoice of outstanding) {
      const raw = allocations[invoice.id];
      if (raw === undefined || raw.trim() === "") continue;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) continue;
      result.push({ invoice, amount: round2(parsed) });
    }
    return result;
  }, [formPartyType, outstanding, allocations]);

  const autoAllocations = useMemo(() => {
    if (formPartyType !== "CUSTOMER" || allocationMode !== "AUTO" || previewAmount <= 0) {
      return [] as Array<{ invoice: OutstandingInvoice; amount: number }>;
    }
    let remaining = previewAmount;
    const result: Array<{ invoice: OutstandingInvoice; amount: number }> = [];
    for (const invoice of outstanding) {
      if (remaining <= 0) break;
      const alloc = round2(Math.min(remaining, invoice.outstandingAmount));
      if (alloc <= 0) continue;
      result.push({ invoice, amount: alloc });
      remaining = round2(remaining - alloc);
    }
    return result;
  }, [formPartyType, allocationMode, previewAmount, outstanding]);

  const manualTotal = round2(manualAllocations.reduce((sum, entry) => sum + entry.amount, 0));
  const manualOverAllocated = manualTotal > previewAmount + 0.0001;
  const manualOverInvoice = manualAllocations.find(
    (entry) => entry.amount > entry.invoice.outstandingAmount + 0.0001,
  );
  const previewAllocations = allocationMode === "MANUAL" ? manualAllocations : autoAllocations;
  const previewAllocated = allocationMode === "MANUAL"
    ? manualTotal
    : round2(autoAllocations.reduce((sum, entry) => sum + entry.amount, 0));
  const previewUnallocated = previewAmount > 0 ? round2(Math.max(0, previewAmount - previewAllocated)) : 0;

  function resetForm() {
    setFormPartyType("CUSTOMER");
    setPartyId("");
    setAmount("");
    setPaymentMethod("CASH");
    setTransactionReference("");
    setPaymentDate(todayDate());
    setNotes("");
    setAllocationMode("AUTO");
    setTargetInvoiceId(null);
    setAllocations({});
    setOutstanding([]);
    setOutstandingError(null);
    setFormError(null);
  }

  function openRecordForm(type: "CUSTOMER" | "SUPPLIER") {
    if (!canRecord) return;
    resetForm();
    setFormPartyType(type);
    setFormOpen(true);
  }

  function handlePartyChange(id: string) {
    setPartyId(id);
    setAllocations({});
    setAmount("");
    if (formPartyType === "CUSTOMER") {
      const keepTarget = Boolean(targetInvoiceId && id === presetCustomerId);
      if (!keepTarget) {
        setTargetInvoiceId(null);
        setAllocationMode("AUTO");
      }
    }
  }

  function handlePartyTypeChange(type: "CUSTOMER" | "SUPPLIER") {
    setFormPartyType(type);
    setPartyId("");
    setAllocations({});
    setOutstanding([]);
    setTargetInvoiceId(null);
    setAllocationMode("AUTO");
    setFormError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!partyId) {
      return setFormError(
        formPartyType === "CUSTOMER" ? "Select a customer." : "Select a supplier.",
      );
    }
    if (!amountValid) return setFormError("Enter a payment amount greater than zero.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) return setFormError("Choose a valid payment date.");

    let explicitAllocations: Array<{ invoiceId: string; amount: number }> | undefined;
    if (formPartyType === "CUSTOMER" && allocationMode === "MANUAL") {
      if (outstanding.length > 0 && manualAllocations.length === 0) {
        return setFormError(
          "Manual allocation is selected. Enter an amount against at least one invoice, or switch to automatic FIFO allocation.",
        );
      }
      if (manualOverInvoice) {
        return setFormError(
          `Allocation for ${manualOverInvoice.invoice.invoiceNumber ?? "invoice"} exceeds its outstanding balance of ${formatMoney(manualOverInvoice.invoice.outstandingAmount)}.`,
        );
      }
      if (manualOverAllocated) {
        return setFormError(
          `Manual allocations total ${formatMoney(manualTotal)}, which is more than the payment amount of ${formatMoney(previewAmount)}.`,
        );
      }
      if (manualAllocations.length > 0) {
        explicitAllocations = manualAllocations.map((entry) => ({
          invoiceId: entry.invoice.id,
          amount: entry.amount,
        }));
      }
    }

    setSaving(true);
    try {
      const payload = {
        partyType: formPartyType,
        partyId,
        amount: previewAmount,
        paymentMethod,
        paymentDate,
        transactionReference: transactionReference.trim() || undefined,
        notes: notes.trim() || undefined,
        ...(explicitAllocations ? { allocations: explicitAllocations } : {}),
      };
      const data = await apiRequest<{ payment: PaymentDTO }>("/api/payments", {
        method: "POST",
        body: payload,
      });
      const saved = data.payment;
      toast.success(
        `Payment ${saved.receiptNumber} recorded${saved.unallocatedAmount > 0 ? ` · ${formatMoney(saved.unallocatedAmount)} held as advance` : ""}.`,
      );
      setFormOpen(false);
      resetForm();
      await load();
      router.refresh();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const partyFilterName = useMemo(() => {
    if (!partyIdFilter) return null;
    if (partyFilter === "SUPPLIER") {
      return suppliers.find((s) => s.id === partyIdFilter)?.name ?? "Selected supplier";
    }
    if (partyFilter === "CUSTOMER") {
      return customers.find((c) => c.id === partyIdFilter)?.name ?? "Selected customer";
    }
    return null;
  }, [partyIdFilter, partyFilter, customers, suppliers]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Cash & Receivables"
        title="Payments"
        description="Customer receipts with invoice allocation or advance balances, and supplier payments. Collections are tracked separately from sales and GST."
        actions={
          canRecord ? (
            <>
              <Button type="button" variant="outline" onClick={() => openRecordForm("SUPPLIER")}>
                <ArrowUpRight className="h-4 w-4" /> Pay supplier
              </Button>
              <Button type="button" variant="accent" onClick={() => openRecordForm("CUSTOMER")}>
                <ArrowDownLeft className="h-4 w-4" /> Record customer receipt
              </Button>
            </>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Customer receipts"
          value={formatMoney(stats.receivedTotal)}
          hint={`${stats.receivedCount} receipt${stats.receivedCount === 1 ? "" : "s"} in current view`}
          icon={ArrowDownLeft}
          tone="emerald"
        />
        <KpiCard
          label="Allocated to invoices"
          value={formatMoney(stats.receivedAllocated)}
          hint={`${pct(stats.receivedAllocated, stats.receivedTotal)} of customer receipts`}
          icon={CheckCircle2}
          tone="navy"
        />
        <KpiCard
          label="Customer advances"
          value={formatMoney(stats.advances)}
          hint="Unallocated receipts held on account"
          icon={Wallet}
          tone="amber"
        />
        <KpiCard
          label="Supplier payments"
          value={formatMoney(stats.supplierTotal)}
          hint={`${stats.supplierCount} payment${stats.supplierCount === 1 ? "" : "s"} in current view`}
          icon={ArrowUpRight}
          tone="sky"
        />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "CUSTOMER", "SUPPLIER"] as PartyFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setPartyFilter(tab);
                    if (tab === "ALL") setPartyIdFilter(undefined);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                    partyFilter === tab
                      ? "bg-primary text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900",
                  )}
                >
                  {tab === "ALL" ? "All payments" : tab === "CUSTOMER" ? "Customer receipts" : "Supplier payments"}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search receipt, party, ref"
                  className="h-9 pl-9"
                  aria-label="Search payments"
                />
              </div>
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-9 w-[142px] text-xs"
                aria-label="From date"
                title="From date"
              />
              <span className="text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-9 w-[142px] text-xs"
                aria-label="To date"
                title="To date"
              />
              <Button type="button" variant="outline" size="icon" onClick={() => void load()} disabled={loading} aria-label="Refresh payments">
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </div>
          </div>

          {partyIdFilter ? (
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-amber-50/60 px-4 py-2 text-xs text-amber-900">
              <span>
                Showing payments for <strong>{partyFilterName ?? "the selected party"}</strong>.
              </span>
              <button
                type="button"
                onClick={() => {
                  setPartyIdFilter(undefined);
                  if (partyFilter !== "ALL") setPartyFilter("ALL");
                }}
                className="inline-flex items-center gap-1 font-bold text-amber-800 hover:underline"
              >
                <X className="h-3.5 w-3.5" /> Clear party filter
              </button>
            </div>
          ) : null}

          {from || to ? (
            <div className="border-b border-slate-100 px-4 py-2 text-[11px] text-slate-500">
              Date range: {from ? formatDateInput(from) : "beginning"} to {to ? formatDateInput(to) : "today"}
              {(from && to && from > to) ? (
                <span className="ml-2 font-semibold text-rose-600">From date is after the to date.</span>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <div className="p-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                <span>{error}</span>
                <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
              </div>
            </div>
          ) : null}

          {loading && payments.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading payments...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Wallet}
                title={payments.length === 0 ? "No payments recorded yet" : "No payments match these filters"}
                description={
                  payments.length === 0
                    ? canRecord
                      ? "Record a customer receipt against outstanding invoices or as an advance, or record a supplier payment."
                      : "Payments recorded by the team will appear here."
                    : "Try clearing the search, date range or party filter."
                }
                action={
                  payments.length === 0 && canRecord ? (
                    <Button type="button" variant="accent" onClick={() => openRecordForm("CUSTOMER")}>
                      <ArrowDownLeft className="h-4 w-4" /> Record customer receipt
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1020px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Party</TableHead>
                  <TableHead>Method / reference</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Allocated</TableHead>
                  <TableHead className="text-right">Unallocated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell>
                      <p className="font-bold text-primary">{payment.receiptNumber}</p>
                      <p className="text-[11px] text-slate-400">By {payment.createdByName}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(payment.paymentDate)}</TableCell>
                    <TableCell className="max-w-[220px]">
                      <p className="truncate font-semibold text-slate-800">{payment.partyName}</p>
                      <Badge variant={payment.partyType === "CUSTOMER" ? "success" : "info"} className="mt-1">
                        {payment.partyType === "CUSTOMER" ? "Received from customer" : "Paid to supplier"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-700">{PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}</p>
                      <p className="text-slate-400">{payment.transactionReference ?? "No reference"}</p>
                    </TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(payment.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-600">
                      {payment.allocations.length > 0 ? formatMoney(round2(payment.amount - payment.unallocatedAmount)) : "—"}
                      {payment.allocations.length > 0 ? (
                        <p className="text-[11px] text-slate-400">
                          {payment.allocations.length} invoice{payment.allocations.length === 1 ? "" : "s"}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className={cn("text-right font-semibold tabular-nums", payment.partyType === "CUSTOMER" && payment.unallocatedAmount > 0 ? "text-amber-700" : "text-slate-500")}>
                      {payment.unallocatedAmount > 0 ? formatMoney(payment.unallocatedAmount) : "Nil"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button type="button" size="sm" variant="outline" onClick={() => setViewing(payment)}>
                        <Eye className="h-3.5 w-3.5" /> View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && !loading ? <TableEmpty colSpan={8}>No payments match the current filters.</TableEmpty> : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Showing {filtered.length} of {payments.length} payment{payments.length === 1 ? "" : "s"} loaded. Customer receipts are allocated oldest-first by default, or to the exact invoices you choose. Any unallocated customer amount is held as an advance and reduces net receivable. Collections are cash received and are reported separately from sales revenue and GST.
      </p>

      {/* Record payment dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {formPartyType === "CUSTOMER" ? "Record customer receipt" : "Record supplier payment"}
            </DialogTitle>
            <DialogDescription>
              {formPartyType === "CUSTOMER"
                ? "The receipt number is generated automatically. Allocate to outstanding invoices or leave the remainder as customer advance."
                : "Record money paid to a supplier. Supplier payments are tracked separately from customer collections."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{formError}</div>
            ) : null}

            <div className="grid gap-2 sm:grid-cols-2">
              {(["CUSTOMER", "SUPPLIER"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => handlePartyTypeChange(type)}
                  disabled={saving}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-left text-sm font-bold transition-colors",
                    formPartyType === type
                      ? "border-primary bg-primary/5 text-primary ring-1 ring-primary/20"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {type === "CUSTOMER" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                  <span>
                    {type === "CUSTOMER" ? "Money received from customer" : "Money paid to supplier"}
                    <span className="block text-[11px] font-medium text-slate-500">
                      {type === "CUSTOMER" ? "Receipt against sales / advance" : "Payment against purchases"}
                    </span>
                  </span>
                </button>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="payment-party">
                  {formPartyType === "CUSTOMER" ? "Customer *" : "Supplier *"}
                </Label>
                <Select
                  id="payment-party"
                  value={partyId}
                  onChange={(event) => handlePartyChange(event.target.value)}
                  disabled={saving || optionsLoading}
                >
                  <option value="">
                    {optionsLoading
                      ? "Loading parties..."
                      : formPartyType === "CUSTOMER"
                        ? "Select customer"
                        : "Select supplier"}
                  </option>
                  {formPartyType === "CUSTOMER"
                    ? customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                          {customer.companyName ? ` — ${customer.companyName}` : ""}
                          {customer.outstanding && customer.outstanding > 0
                            ? ` · Outstanding ${formatMoney(customer.outstanding)}`
                            : ""}
                        </option>
                      ))
                    : suppliers.map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                          {supplier.gstin ? ` · ${supplier.gstin}` : ""}
                        </option>
                      ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="payment-amount">Amount received / paid (₹) *</Label>
                <Input
                  id="payment-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payment-date">Payment date *</Label>
                <Input
                  id="payment-date"
                  type="date"
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payment-method">Payment method *</Label>
                <Select
                  id="payment-method"
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value as PaymentMethodValue)}
                  disabled={saving}
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>{method.label}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="payment-reference">Reference / UTR / cheque no.</Label>
                <Input
                  id="payment-reference"
                  value={transactionReference}
                  onChange={(event) => setTransactionReference(event.target.value)}
                  maxLength={120}
                  placeholder="Optional"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="payment-notes">Notes</Label>
                <Textarea
                  id="payment-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional notes"
                  maxLength={500}
                  disabled={saving}
                />
              </div>
            </div>

            {formPartyType === "CUSTOMER" ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-800">Allocate to outstanding invoices</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                      Automatic allocation pays the oldest outstanding invoice first. Any amount left over becomes customer advance.
                    </p>
                  </div>
                  <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold">
                    {(["AUTO", "MANUAL"] as AllocationMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setAllocationMode(mode)}
                        disabled={saving}
                        className={cn(
                          "rounded-md px-2.5 py-1.5 transition-colors",
                          allocationMode === mode
                            ? "bg-primary text-white"
                            : "text-slate-500 hover:text-slate-800",
                        )}
                      >
                        {mode === "AUTO" ? "Auto (FIFO)" : "Choose invoices"}
                      </button>
                    ))}
                  </div>
                </div>

                {!partyId ? (
                  <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3.5 py-4 text-xs text-slate-500">
                    Select a customer to see their outstanding invoices.
                  </p>
                ) : outstandingLoading ? (
                  <div className="flex items-center gap-2 rounded-lg bg-white px-3.5 py-4 text-xs text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking outstanding invoices...
                  </div>
                ) : outstandingError ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                    {outstandingError}
                  </div>
                ) : outstanding.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3.5 py-4 text-xs leading-relaxed text-slate-500">
                    This customer has no unpaid finalized invoices. The full receipt will be held as a customer advance.
                  </p>
                ) : allocationMode === "AUTO" ? (
                  <div className="space-y-1.5">
                    {outstanding.map((invoice) => (
                      <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <Link href={`/billing/${invoice.id}`} className="font-bold text-primary hover:underline" target="_blank">
                            {invoice.invoiceNumber ?? "Draft"}
                          </Link>
                          <span className="ml-2 text-slate-500">{formatDateInput(invoice.invoiceDate)}</span>
                        </div>
                        <div className="text-right tabular-nums">
                          <span className="text-slate-400">Outstanding </span>
                          <span className="font-bold text-rose-600">{formatMoney(invoice.outstandingAmount)}</span>
                        </div>
                      </div>
                    ))}
                    {autoAllocations.length > 0 ? (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] leading-relaxed text-emerald-900">
                        {autoAllocations.map((entry) => (
                          <span key={entry.invoice.id} className="mr-3 inline-block font-semibold">
                            {entry.invoice.invoiceNumber ?? "Invoice"} ← {formatMoney(entry.amount)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                      <Table className="min-w-[520px]">
                        <TableHeader>
                          <TableRow>
                            <TableHead>Invoice</TableHead>
                            <TableHead className="text-right">Outstanding</TableHead>
                            <TableHead className="w-[170px] text-right">Allocate (₹)</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {outstanding.map((invoice) => {
                            const raw = allocations[invoice.id] ?? "";
                            const parsed = raw.trim() === "" ? 0 : Number(raw);
                            const tooMuch = Number.isFinite(parsed) && parsed > invoice.outstandingAmount + 0.0001;
                            return (
                              <TableRow key={invoice.id}>
                                <TableCell>
                                  <Link href={`/billing/${invoice.id}`} className="text-xs font-bold text-primary hover:underline" target="_blank">
                                    {invoice.invoiceNumber ?? "Draft"}
                                  </Link>
                                  <p className="text-[11px] text-slate-400">{formatDateInput(invoice.invoiceDate)}</p>
                                </TableCell>
                                <TableCell className="text-right text-xs font-semibold tabular-nums text-rose-600">
                                  {formatMoney(invoice.outstandingAmount)}
                                </TableCell>
                                <TableCell>
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Input
                                      type="number"
                                      inputMode="decimal"
                                      min="0"
                                      step="0.01"
                                      max={invoice.outstandingAmount}
                                      value={raw}
                                      onChange={(event) =>
                                        setAllocations((previous) => ({
                                          ...previous,
                                          [invoice.id]: event.target.value,
                                        }))
                                      }
                                      className={cn(
                                        "h-8 w-[110px] text-right text-xs tabular-nums",
                                        tooMuch && "border-rose-400 focus-visible:ring-rose-300",
                                      )}
                                      placeholder="0.00"
                                      aria-label={`Allocation for ${invoice.invoiceNumber ?? "invoice"}`}
                                      disabled={saving}
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAllocations((previous) => ({
                                          ...previous,
                                          [invoice.id]: String(invoice.outstandingAmount),
                                        }))
                                      }
                                      className="whitespace-nowrap rounded px-1.5 py-1 text-[10px] font-bold uppercase tracking-wide text-primary hover:bg-primary/5"
                                      disabled={saving}
                                    >
                                      Full
                                    </button>
                                  </div>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                    {manualOverInvoice ? (
                      <p className="rounded-md bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700">
                        Allocation for {manualOverInvoice.invoice.invoiceNumber ?? "an invoice"} exceeds its outstanding balance.
                      </p>
                    ) : null}
                  </div>
                )}

                {partyId && outstanding.length > 0 && previewAmount > 0 ? (
                  <div className="space-y-1 border-t border-slate-200 pt-3 text-xs">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">Allocated to invoices</span>
                      <span className="font-semibold tabular-nums text-slate-900">{formatMoney(previewAllocated)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">
                        {previewUnallocated > 0 ? "Held as customer advance" : "Advance"}
                      </span>
                      <span className={cn("font-semibold tabular-nums", previewUnallocated > 0 ? "text-amber-700" : "text-slate-500")}>
                        {formatMoney(previewUnallocated)}
                      </span>
                    </div>
                    {manualOverAllocated ? (
                      <p className="rounded-md bg-rose-50 px-3 py-2 text-[11px] font-medium text-rose-700">
                        Allocations exceed the entered payment amount. Increase the amount or reduce an invoice allocation.
                      </p>
                    ) : null}
                    {allocationMode === "MANUAL" && !manualOverAllocated && previewAllocations.length === 0 ? (
                      <p className="rounded-md bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                        No invoice amounts entered yet. Enter an amount against an invoice, or switch to Auto (FIFO) to allocate automatically and leave any excess as advance.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-500">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Supplier payments are recorded against the supplier account and do not affect customer receivables or sales invoices. You can record supplier purchases separately from the Purchases page.
                </span>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={saving || optionsLoading}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
                {formPartyType === "CUSTOMER" ? "Record receipt" : "Record supplier payment"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Payment detail dialog */}
      <Dialog open={viewing !== null} onOpenChange={(open) => { if (!open) setViewing(null); }}>
        <DialogContent className="max-w-2xl">
          {viewing ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  Receipt {viewing.receiptNumber}
                  <Badge variant={viewing.partyType === "CUSTOMER" ? "success" : "info"}>
                    {viewing.partyType === "CUSTOMER" ? "Customer receipt" : "Supplier payment"}
                  </Badge>
                </DialogTitle>
                <DialogDescription>
                  {viewing.partyName} · {formatDateInput(viewing.paymentDate)} · recorded by {viewing.createdByName}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Amount</p>
                  <p className="mt-0.5 text-xl font-extrabold tabular-nums text-slate-900">{formatMoney(viewing.amount)}</p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Method</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{PAYMENT_METHOD_LABELS[viewing.paymentMethod] ?? viewing.paymentMethod}</p>
                  <p className="text-xs text-slate-500">{viewing.transactionReference ?? "No reference"}</p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Allocated</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-800">
                    {formatMoney(round2(viewing.amount - viewing.unallocatedAmount))}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Unallocated</p>
                  <p className={cn("mt-0.5 font-semibold tabular-nums", viewing.unallocatedAmount > 0 ? "text-amber-700" : "text-slate-500")}>
                    {formatMoney(viewing.unallocatedAmount)}
+                    {viewing.unallocatedAmount > 0 && viewing.partyType === "CUSTOMER" ? " · customer advance" : ""}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-bold text-slate-800">Allocations</h3>
                {viewing.allocations.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-3.5 py-4 text-xs text-slate-500">
                    {viewing.partyType === "CUSTOMER"
                      ? "No invoice was allocated. The full receipt is held as customer advance."
                      : "No invoice allocation applies to supplier payments."}
                  </p>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Invoice</TableHead>
                          <TableHead className="text-right">Amount allocated</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {viewing.allocations.map((allocation) => (
                          <TableRow key={allocation.invoiceId}>
                            <TableCell>
                              <Link href={`/billing/${allocation.invoiceId}`} className="font-semibold text-primary hover:underline" onClick={() => setViewing(null)}>
                                {allocation.invoiceNumber ?? "Invoice"}
                              </Link>
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">{formatMoney(allocation.amount)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>

              {viewing.notes ? (
                <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">{viewing.notes}</p>
              ) : null}
              <p className="text-[11px] text-slate-400">Recorded {formatDateTime(viewing.createdAt)}</p>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setViewing(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
