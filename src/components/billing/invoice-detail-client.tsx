"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FilePenLine,
  FileText,
  Loader2,
  MapPin,
  Package,
  Printer,
  Receipt,
  ShieldCheck,
  Trash2,
  Truck,
  UserRound,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import type { InvoiceDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { amountInWords } from "@/lib/number-to-words";
import { formatDateInput, formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { InvoiceStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function addressLines(address: string | null | undefined): string[] {
  if (!address) return [];
  return address.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function InvoiceDetailClient({
  invoice: initialInvoice,
  isOwner,
  canCreate,
  canViewProfit,
  canRecordPayment,
}: {
  invoice: InvoiceDTO;
  isOwner: boolean;
  canCreate: boolean;
  canViewProfit: boolean;
  canRecordPayment: boolean;
}) {
  const router = useRouter();
  const [invoice, setInvoice] = useState(initialInvoice);
  const [busy, setBusy] = useState<"finalize" | "delete" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isDraft = invoice.status === "DRAFT";
  const isCancelled = invoice.status === "CANCELLED";
  const isFinalized = !isDraft && !isCancelled;
  const totalQuantity = invoice.items.reduce((sum, item) => sum + item.quantity, 0);
  const totalCogs = invoice.items.reduce((sum, item) => sum + item.costAmount, 0);
  const grossProfit = invoice.taxableAmount - totalCogs;
  const grossMargin = invoice.taxableAmount > 0 ? (grossProfit / invoice.taxableAmount) * 100 : 0;

  async function handleFinalize() {
    if (busy) return;
    if (!window.confirm("Finalize this invoice? Stock will be deducted, a GST invoice number assigned, and the invoice becomes immutable.")) return;
    setBusy("finalize");
    setError(null);
    try {
      const data = await apiRequest<{ invoice: InvoiceDTO }>(`/api/invoices/${invoice.id}/finalize`, { method: "POST" });
      setInvoice(data.invoice);
      toast.success("Invoice finalized.");
      router.refresh();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  async function handleDeleteDraft() {
    if (busy) return;
    if (!window.confirm("Delete this draft invoice? This cannot be undone.")) return;
    setBusy("delete");
    setError(null);
    try {
      await apiRequest(`/api/invoices/${invoice.id}`, { method: "DELETE" });
      toast.success("Draft invoice deleted.");
      router.push("/billing");
      router.refresh();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast.error(message);
      setBusy(null);
    }
  }

  async function handleCancel() {
    if (busy) return;
    if (!window.confirm(`Cancel invoice ${invoice.invoiceNumber ?? ""}? Stock will be restored, payment allocations released to the customer as advance, and a permanent cancelled record kept. This cannot be undone.`)) return;
    setBusy("cancel");
    setError(null);
    try {
      const data = await apiRequest<{ invoice: InvoiceDTO }>(`/api/invoices/${invoice.id}/cancel`, { method: "POST" });
      setInvoice(data.invoice);
      toast.success("Invoice cancelled. Stock restored and payments released.");
      router.refresh();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/billing" className="mb-4 inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 transition-colors hover:text-primary">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to invoices
        </Link>
        <PageHeader
          eyebrow={isDraft ? "Draft invoice" : isCancelled ? "Cancelled invoice" : "Tax invoice"}
          title={invoice.invoiceNumber ?? "Draft Invoice"}
          description={`${invoice.customerName}${invoice.customerCompanyName ? ` · ${invoice.customerCompanyName}` : ""} · Invoice date ${formatDateInput(invoice.invoiceDate)}`}
          actions={
            <>
              <Button asChild variant="outline">
                <a href={`/api/invoices/${invoice.id}/pdf?download=1`}>
                  <Download className="h-4 w-4" /> Download PDF
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={`/api/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer">
                  <Printer className="h-4 w-4" /> Preview PDF
                </a>
              </Button>
              {isDraft && canCreate ? (
                <>
                  <Button asChild variant="outline">
                    <Link href={`/billing/${invoice.id}/edit`}>
                      <FilePenLine className="h-4 w-4" /> Edit draft
                    </Link>
                  </Button>
                  <Button type="button" variant="accent" onClick={() => void handleFinalize()} disabled={busy !== null}>
                    {busy === "finalize" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                    Finalize
                  </Button>
                </>
              ) : null}
              {isFinalized && invoice.outstandingAmount > 0 && canRecordPayment ? (
                <Button asChild variant="accent">
                  <Link href={`/payments?customerId=${invoice.customerId}&invoiceId=${invoice.id}`}>
                    <Wallet className="h-4 w-4" /> Record payment
                  </Link>
                </Button>
              ) : null}
            </>
          }
        />
      </div>

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span className="flex-1">{error}</span>
          <button type="button" className="text-xs font-bold uppercase tracking-wide text-rose-600 hover:underline" onClick={() => setError(null)}>Dismiss</button>
        </div>
      ) : null}

      {isDraft ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-relaxed text-sky-900">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span>
            This is a <strong>draft</strong>. It has no invoice number yet and does not affect stock, sales, GST or customer outstanding. Review the items and finalize when ready.
          </span>
        </div>
      ) : isCancelled ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm leading-relaxed text-rose-900">
          <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>
            This invoice was <strong>cancelled</strong>
            {invoice.cancelledAt ? ` on ${formatDateTime(invoice.cancelledAt)}` : ""}. Stock was restored and payments were released as customer advance. It is excluded from sales, GST, receivables and profit reports; the record is kept permanently.
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>
            Finalized{invoice.finalizedAt ? ` on ${formatDateTime(invoice.finalizedAt)}` : ""}. Price, tax and stock postings are locked as immutable snapshots.
          </span>
          {invoice.status === "PAID" ? <Badge variant="success">Fully paid</Badge> : null}
          {invoice.status === "PARTIALLY_PAID" ? <Badge variant="warning">Partially paid</Badge> : null}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Grand total" value={formatMoney(invoice.grandTotal)} hint={`Includes GST ${formatMoney(invoice.taxTotal)}`} icon={FileText} tone="navy" />
        <KpiCard label="Taxable value" value={formatMoney(invoice.taxableAmount)} hint="Revenue excluding GST" icon={Receipt} tone="amber" />
        <KpiCard
          label="Amount received"
          value={formatMoney(invoice.paidAmount)}
          hint={isDraft || isCancelled ? "Not applicable" : invoice.outstandingAmount > 0 ? `${formatMoney(invoice.outstandingAmount)} still outstanding` : "Nothing outstanding"}
          icon={Wallet}
          tone={invoice.paidAmount > 0 ? "emerald" : "slate"}
        />
        {canViewProfit ? (
          <KpiCard
            label="Gross profit"
            value={formatMoney(grossProfit)}
            hint={`COGS ${formatMoney(totalCogs)} · margin ${grossMargin.toFixed(2)}%`}
            icon={ShieldCheck}
            tone={grossProfit >= 0 ? "emerald" : "rose"}
          />
        ) : (
          <KpiCard label="Items" value={String(invoice.items.length)} hint={`Total quantity ${formatQty(totalQuantity)}`} icon={Package} tone="slate" />
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle>Invoice items</CardTitle>
                <CardDescription>
                  {isDraft ? "Draft lines, recalculated with official prices on finalization." : "Immutable snapshot of the goods billed, rates and GST."}
                </CardDescription>
              </div>
              <Badge variant={isDraft ? "info" : isCancelled ? "destructive" : "success"}>
                {isDraft ? "Draft preview" : isCancelled ? "Cancelled" : "Finalized snapshot"}
              </Badge>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              <Table className="min-w-[820px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">#</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Qty</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead className="text-right">Discount</TableHead>
                    <TableHead className="text-right">Taxable</TableHead>
                    <TableHead className="text-right">GST</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoice.items.map((item, index) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-slate-400">{index + 1}</TableCell>
                      <TableCell className="min-w-[200px] whitespace-normal">
                        <p className="text-[13px] font-bold leading-snug text-slate-900">{item.description}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {item.hsnCode ? `HSN/ACS ${item.hsnCode}` : "HSN not set"} · {formatQty(item.quantity)} {item.unit}
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.priceOverridden ? <Badge variant="warning">Rate override</Badge> : null}
                          {item.gstOverridden ? <Badge variant="warning">GST override</Badge> : null}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {formatQty(item.quantity)} <span className="text-xs text-slate-500">{item.unit}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(item.unitPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums text-slate-500">{item.discount > 0 ? formatMoney(item.discount) : "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(item.taxableAmount)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <span className="font-semibold text-slate-800">{item.gstPercentage}%</span>
                        <p className="text-slate-500">{formatMoney(item.cgstAmount + item.sgstAmount + item.igstAmount)}</p>
                      </TableCell>
                      <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(item.lineTotal)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="grid gap-6 border-t border-slate-100 p-5 md:grid-cols-[1fr_300px]">
                <div className="space-y-3">
                  <p className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
                    <span className="font-bold uppercase tracking-wide text-slate-400">Amount in words: </span>
                    {amountInWords(invoice.grandTotal)}
                  </p>
                  {invoice.notes ? (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Notes</p>
                      <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{invoice.notes}</p>
                    </div>
                  ) : null}
                </div>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-500">Taxable value</dt>
                    <dd className="font-semibold tabular-nums">{formatMoney(invoice.taxableAmount)}</dd>
                  </div>
                  {invoice.discountTotal > 0 ? (
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">Discount</dt>
                      <dd className="font-semibold tabular-nums">− {formatMoney(invoice.discountTotal)}</dd>
                    </div>
                  ) : null}
                  {invoice.supplyType === "INTRA_STATE" ? (
                    <>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">CGST</dt>
                        <dd className="font-semibold tabular-nums">{formatMoney(invoice.cgstAmount)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">SGST</dt>
                        <dd className="font-semibold tabular-nums">{formatMoney(invoice.sgstAmount)}</dd>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between gap-3">
                      <dt className="text-slate-500">IGST</dt>
                      <dd className="font-semibold tabular-nums">{formatMoney(invoice.igstAmount)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 border-t border-dashed border-slate-200 pt-2">
                    <dt className="text-slate-500">Total GST</dt>
                    <dd className="font-semibold tabular-nums">{formatMoney(invoice.taxTotal)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 rounded-lg bg-slate-900 px-3.5 py-3 text-white">
                    <dt className="text-xs font-bold uppercase tracking-wider text-slate-300">Grand total</dt>
                    <dd className="text-lg font-extrabold tabular-nums">{formatMoney(invoice.grandTotal)}</dd>
                  </div>
                </dl>
              </div>
            </CardContent>
          </Card>

          {canViewProfit ? (
            <Card>
              <CardHeader>
                <CardTitle>Cost &amp; margin snapshot</CardTitle>
                <CardDescription>
                  {isDraft
                    ? "Indicative only — costs and official prices are re-resolved at finalization."
                    : "Cost of goods sold is captured on finalization and never changes afterwards."}
                </CardDescription>
              </CardHeader>
              <CardContent className="px-0">
                <Table className="min-w-[600px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit cost</TableHead>
                      <TableHead className="text-right">Cost amount</TableHead>
                      <TableHead className="text-right">Revenue (excl. GST)</TableHead>
                      <TableHead className="text-right">Gross margin</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.items.map((item) => {
                      const margin = item.taxableAmount - item.costAmount;
                      const pct = item.taxableAmount > 0 ? (margin / item.taxableAmount) * 100 : 0;
                      return (
                        <TableRow key={item.id}>
                          <TableCell className="whitespace-normal">
                            <p className="text-[13px] font-semibold text-slate-800">{item.description}</p>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatQty(item.quantity)} {item.unit}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(item.unitCost)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(item.costAmount)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(item.taxableAmount)}</TableCell>
                          <TableCell className={cn("text-right font-semibold tabular-nums", margin >= 0 ? "text-emerald-700" : "text-rose-600")}>
                            {formatMoney(margin)} <span className="text-xs font-medium text-slate-500">({pct.toFixed(1)}%)</span>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle>Payments received</CardTitle>
                <CardDescription>Receipts allocated to this invoice. Unallocated receipts stay as customer advance.</CardDescription>
              </div>
              {isFinalized && invoice.outstandingAmount > 0 && canRecordPayment ? (
                <Button asChild size="sm" variant="accent">
                  <Link href={`/payments?customerId=${invoice.customerId}&invoiceId=${invoice.id}`}>
                    <Wallet className="h-4 w-4" /> Record payment
                  </Link>
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {invoice.payments.length === 0 ? (
                <div className="px-5 pb-5 text-sm text-slate-500">
                  {isDraft
                    ? "Payments can be recorded after the invoice is finalized."
                    : isCancelled
                      ? "No payments are allocated to a cancelled invoice."
                      : "No payments have been allocated to this invoice yet."}
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Receipt</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead>Reference</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoice.payments.map((payment) => (
                      <TableRow key={payment.id}>
                        <TableCell className="font-semibold text-slate-800">{payment.receiptNumber}</TableCell>
                        <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(payment.paymentDate)}</TableCell>
                        <TableCell>{PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}</TableCell>
                        <TableCell className="text-slate-500">{payment.transactionReference ?? "—"}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{formatMoney(payment.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar rail */}
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRound className="h-4 w-4 text-amber-600" /> Bill to
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <p className="font-bold text-slate-900">{invoice.customerName}</p>
                {invoice.customerCompanyName ? <p className="text-slate-600">{invoice.customerCompanyName}</p> : null}
              </div>
              <div className="space-y-1 text-xs leading-relaxed text-slate-600">
                {addressLines(invoice.customerBillingAddress).length > 0 ? (
                  <p className="flex gap-1.5">
                    <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span>{addressLines(invoice.customerBillingAddress).map((line) => <span key={line} className="block">{line}</span>)}</span>
                  </p>
                ) : null}
                <p className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {invoice.customerState ?? "State not set"}
                  {invoice.customerStateCode ? ` · Code ${invoice.customerStateCode}` : ""}
                </p>
                {invoice.customerGstin ? (
                  <p><span className="font-bold uppercase tracking-wide text-slate-400">GSTIN </span>{invoice.customerGstin}</p>
                ) : (
                  <p className="text-slate-400">GSTIN not registered</p>
                )}
                {invoice.customerPhone ? <p>Phone: {invoice.customerPhone}</p> : null}
                {invoice.customerEmail ? <p>Email: {invoice.customerEmail}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <InvoiceStatusBadge status={invoice.status} />
                <Badge variant={invoice.supplyType === "INTRA_STATE" ? "navy" : "accent"}>
                  {invoice.supplyType === "INTRA_STATE" ? "Intra-state" : "Inter-state"}
                </Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-amber-600" /> Invoice details
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-2.5 text-xs">
                <dt className="font-bold uppercase tracking-wide text-slate-400">Invoice no.</dt>
                <dd className="font-semibold text-slate-800">{invoice.invoiceNumber ?? "Not assigned (draft)"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Invoice date</dt>
                <dd className="text-slate-700">{formatDateInput(invoice.invoiceDate)}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Due date</dt>
                <dd className="text-slate-700">{invoice.dueDate ? formatDateInput(invoice.dueDate) : "—"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Financial year</dt>
                <dd className="text-slate-700">{invoice.financialYear ?? "—"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Place of supply</dt>
                <dd className="text-slate-700">{invoice.placeOfSupply ?? "—"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Transport</dt>
                <dd className="text-slate-700">{invoice.transportName ?? "—"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Vendor code</dt>
                <dd className="text-slate-700">{invoice.vendorCode ?? "—"}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Prepared by</dt>
                <dd className="text-slate-700">{invoice.createdByName}</dd>
                <dt className="font-bold uppercase tracking-wide text-slate-400">Finalized</dt>
                <dd className="text-slate-700">{invoice.finalizedAt ? formatDateTime(invoice.finalizedAt) : "—"}</dd>
                {invoice.cancelledAt ? (
                  <>
                    <dt className="font-bold uppercase tracking-wide text-slate-400">Cancelled</dt>
                    <dd className="text-rose-700">{formatDateTime(invoice.cancelledAt)}</dd>
                  </>
                ) : null}
              </dl>
              <div className="mt-4 border-t border-slate-100 pt-3">
                <a
                  href={`/api/invoices/${invoice.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                >
                  Open A4 GST invoice PDF <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </CardContent>
          </Card>

          {isDraft && canCreate ? (
            <Card className="border-rose-200">
              <CardHeader>
                <CardTitle className="text-rose-700">Draft actions</CardTitle>
                <CardDescription>A draft can be edited or deleted. It has no accounting impact.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/billing/${invoice.id}/edit`}><FilePenLine className="h-4 w-4" /> Edit draft items</Link>
                </Button>
                <Button type="button" variant="destructive" className="w-full" onClick={() => void handleDeleteDraft()} disabled={busy !== null}>
                  {busy === "delete" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  Delete draft
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {isFinalized && isOwner ? (
            <Card className="border-rose-200">
              <CardHeader>
                <CardTitle className="text-rose-700">Owner-only cancellation</CardTitle>
                <CardDescription>
                  Cancelling restores stock, reverses sales/GST and releases allocated payments to customer advance. The invoice remains as a cancelled record.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button type="button" variant="destructive" className="w-full" onClick={() => void handleCancel()} disabled={busy !== null}>
                  {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
                  Cancel invoice
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
