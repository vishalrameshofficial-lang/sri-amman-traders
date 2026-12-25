"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeIndianRupee,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import type { CatalogMaterialDTO, CustomerOptionDTO, InvoiceDTO } from "@/types";
import { computeLine, computeTotals, type SupplyType } from "@/lib/gst";
import { amountInWords } from "@/lib/number-to-words";
import { formatDateInput, formatMoney, formatQty, todayDate } from "@/lib/format";
import { apiRequest, errorMessage } from "@/lib/client";
import { GST_RATE_OPTIONS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type LineState = {
  key: string;
  materialId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  gstPercentage: string;
  description: string;
  priceOverride: boolean;
  gstOverride: boolean;
};

function materialLabel(material: { name: string; grade?: string | null }): string {
  return material.grade ? `${material.name} (${material.grade})` : material.name;
}

function newKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `line-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function InvoiceBuilder({
  mode,
  invoice,
  presetCustomerId,
  companyStateCode,
  canChangePrice,
  canChangeGst,
}: {
  mode: "create" | "edit";
  invoice?: InvoiceDTO;
  presetCustomerId?: string;
  companyStateCode: string | null;
  canChangePrice: boolean;
  canChangeGst: boolean;
}) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(invoice?.customerId ?? presetCustomerId ?? "");
  const [invoiceDate, setInvoiceDate] = useState(invoice?.invoiceDate ?? formatDateInput(todayDate()));
  const [dueDate, setDueDate] = useState(invoice?.dueDate ?? "");
  const [transportName, setTransportName] = useState(invoice?.transportName ?? "");
  const [vendorCode, setVendorCode] = useState(invoice?.vendorCode ?? "");
  const [placeOfSupply, setPlaceOfSupply] = useState(invoice?.placeOfSupply ?? "");
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [lines, setLines] = useState<LineState[]>(() =>
    (invoice?.items ?? []).map((item) => ({
      key: item.id,
      materialId: item.materialId,
      quantity: String(item.quantity),
      unitPrice: String(item.unitPrice),
      discount: String(item.discount),
      gstPercentage: String(item.gstPercentage),
      description: item.description,
      priceOverride: item.priceOverridden,
      gstOverride: item.gstOverridden,
    })),
  );

  const [customers, setCustomers] = useState<CustomerOptionDTO[]>([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [catalog, setCatalog] = useState<CatalogMaterialDTO[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [addMaterialId, setAddMaterialId] = useState("");
  const [saving, setSaving] = useState<"draft" | "finalize" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [customerLoadError, setCustomerLoadError] = useState<string | null>(null);
  const initialSyncDone = useRef(mode === "create");

  const loadCustomers = useCallback(async () => {
    setCustomersLoading(true);
    setCustomerLoadError(null);
    try {
      const data = await apiRequest<{ customers: CustomerOptionDTO[] }>("/api/customers/options");
      setCustomers(data.customers);
    } catch (err) {
      setCustomerLoadError(errorMessage(err));
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  // Load effective dated price catalogue whenever customer or invoice date changes.
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) return;
    let cancelled = false;
    setCatalogLoading(true);
    const params = new URLSearchParams({ date: invoiceDate });
    if (customerId) params.set("customerId", customerId);
    apiRequest<{ materials: CatalogMaterialDTO[] }>(`/api/billing/catalog?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        setCatalog(data.materials);
        setLines((previous) =>
          previous.map((line) => {
            const material = data.materials.find((entry) => entry.id === line.materialId);
            if (!material) return line;
            const next = { ...line };
            const keepPrice = line.priceOverride && canChangePrice;
            if (!keepPrice) {
              next.unitPrice =
                material.effectivePrice !== null && material.effectivePrice !== undefined
                  ? String(material.effectivePrice)
                  : "";
              next.priceOverride = false;
            }
            const keepGst = line.gstOverride && canChangeGst;
            if (!keepGst) {
              next.gstPercentage = String(material.gstRate);
              next.gstOverride = false;
            }
            return next;
          }),
        );
        initialSyncDone.current = true;
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, invoiceDate, canChangePrice, canChangeGst]);

  const customerChoices = useMemo<CustomerOptionDTO[]>(() => {
    if (!invoice) return customers;
    if (customers.some((entry) => entry.id === invoice.customerId)) return customers;
    return [
      {
        id: invoice.customerId,
        name: invoice.customerName,
        companyName: invoice.customerCompanyName,
        gstin: invoice.customerGstin,
        state: invoice.customerState,
        stateCode: invoice.customerStateCode,
        creditLimit: 0,
        outstanding: 0,
      },
      ...customers,
    ];
  }, [customers, invoice]);

  const selectedCustomer = useMemo(
    () => customerChoices.find((entry) => entry.id === customerId) ?? null,
    [customerChoices, customerId],
  );

  const catalogById = useMemo(() => new Map(catalog.map((material) => [material.id, material])), [catalog]);

  const supplyType: SupplyType = useMemo(() => {
    if (selectedCustomer?.stateCode && companyStateCode && selectedCustomer.stateCode !== companyStateCode) {
      return "INTER_STATE";
    }
    return "INTRA_STATE";
  }, [selectedCustomer, companyStateCode]);

  const evaluated = useMemo(
    () =>
      lines.map((line) => {
        try {
          const rateText = line.unitPrice.trim();
          if (!rateText) {
            return { line, computed: null as ReturnType<typeof computeLine> | null, error: "No rate is set for this date. Ask the owner to publish a price." };
          }
          if (line.priceOverride && !canChangePrice) {
            return { line, computed: null, error: "Price override is not permitted for your account." };
          }
          const computed = computeLine(
            {
              quantity: line.quantity === "" ? "0" : line.quantity,
              unitPrice: line.unitPrice === "" ? "0" : line.unitPrice,
              discount: line.discount === "" ? "0" : line.discount,
              gstPercentage: line.gstPercentage === "" ? "0" : line.gstPercentage,
            },
            supplyType,
          );
          return { line, computed, error: null as string | null };
        } catch (err) {
          return { line, computed: null, error: errorMessage(err) };
        }
      }),
    [lines, supplyType, canChangePrice],
  );

  const totals = useMemo(
    () => computeTotals(evaluated.flatMap((entry) => (entry.computed ? [entry.computed] : []))),
    [evaluated],
  );
  const allValid = lines.length > 0 && evaluated.every((entry) => entry.computed !== null);
  const firstError = evaluated.find((entry) => entry.error)?.error ?? null;

  const pricePool = useMemo(() => {
    const values = new Set<number>(GST_RATE_OPTIONS);
    for (const material of catalog) values.add(material.gstRate);
    for (const line of lines) {
      const parsed = Number(line.gstPercentage);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) values.add(parsed);
    }
    return Array.from(values).sort((a, b) => a - b);
  }, [catalog, lines]);

  function updateLine(key: string, patch: Partial<LineState>) {
    setLines((previous) => previous.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addLine() {
    const material = catalogById.get(addMaterialId);
    if (!material) return;
    if (material.effectivePrice === null || material.effectivePrice === undefined) {
      toast.error("This material has no price effective on the invoice date.");
      return;
    }
    setLines((previous) => [
      ...previous,
      {
        key: newKey(),
        materialId: material.id,
        quantity: "1",
        unitPrice: String(material.effectivePrice),
        discount: "0",
        gstPercentage: String(material.gstRate),
        description: materialLabel(material),
        priceOverride: false,
        gstOverride: false,
      },
    ]);
    setAddMaterialId("");
  }

  function removeLine(key: string) {
    setLines((previous) => previous.filter((line) => line.key !== key));
  }

  function buildPayload(finalize: boolean) {
    return {
      customerId,
      invoiceDate,
      dueDate: dueDate.trim() || undefined,
      transportName: transportName.trim() || undefined,
      vendorCode: vendorCode.trim() || undefined,
      placeOfSupply: placeOfSupply.trim() || undefined,
      notes: notes.trim() || undefined,
      items: lines.map((line) => {
        const item: {
          materialId: string;
          quantity: number;
          discount: number;
          description?: string;
          unitPrice?: number;
          gstPercentage?: number;
        } = {
          materialId: line.materialId,
          quantity: Number(line.quantity),
          discount: line.discount === "" ? 0 : Number(line.discount),
          description: line.description.trim() || undefined,
        };
        if (canChangePrice && line.priceOverride) item.unitPrice = Number(line.unitPrice);
        if (canChangeGst && line.gstOverride) item.gstPercentage = Number(line.gstPercentage);
        return item;
      }),
      ...(mode === "create" ? { finalize } : {}),
    };
  }

  function validateBeforeSubmit(): boolean {
    if (!customerId) {
      setError("Select a customer before saving the invoice.");
      return false;
    }
    if (lines.length === 0) {
      setError("Add at least one material to the invoice.");
      return false;
    }
    if (loadingCatalogCheck()) {
      setError("Prices are still loading. Wait a moment and try again.");
      return false;
    }
    if (!allValid) {
      setError(firstError ?? "Fix the highlighted invoice line before continuing.");
      return false;
    }
    if (dueDate && dueDate < invoiceDate) {
      setError("Due date cannot be before the invoice date.");
      return false;
    }
    return true;
  }

  function loadingCatalogCheck() {
    return catalogLoading && mode === "edit" && !initialSyncDone.current;
  }

  async function handleSave(finalize: boolean) {
    if (saving) return;
    setError(null);
    if (!validateBeforeSubmit()) return;
    if (finalize) {
      const confirmed = window.confirm(
        mode === "create"
          ? "Finalize this invoice now? Stock will be deducted, a GST invoice number assigned, and the invoice becomes immutable."
          : "Finalize this draft? It will be saved with current official prices, stock deducted, a GST invoice number assigned, and the invoice becomes immutable.",
      );
      if (!confirmed) return;
    }
    setSaving(finalize ? "finalize" : "draft");
    try {
      let invoiceId = invoice?.id;
      if (mode === "create") {
        const result = await apiRequest<{ invoice: InvoiceDTO }>("/api/invoices", {
          method: "POST",
          body: buildPayload(finalize),
        });
        invoiceId = result.invoice.id;
      } else {
        await apiRequest<{ invoice: InvoiceDTO }>(`/api/invoices/${invoiceId}`, {
          method: "PUT",
          body: buildPayload(false),
        });
        if (finalize) {
          await apiRequest<{ invoice: InvoiceDTO }>(`/api/invoices/${invoiceId}/finalize`, { method: "POST" });
        }
      }
      toast.success(
        finalize
          ? "Invoice finalized. Stock, sales and GST ledgers are updated."
          : mode === "create"
            ? "Draft invoice saved."
            : "Draft invoice updated.",
      );
      router.push(`/billing/${invoiceId}`);
      router.refresh();
    } catch (err) {
      const message = errorMessage(err);
      setError(message);
      toast.error(message);
      setSaving(null);
    }
  }

  const selectedAddMaterial = addMaterialId ? catalogById.get(addMaterialId) : undefined;
  const creditLimit = selectedCustomer?.creditLimit ?? 0;
  const currentOutstanding = selectedCustomer?.outstanding ?? 0;
  const projectedExposure = currentOutstanding + totals.grandTotal;
  const creditWarning = creditLimit > 0 && projectedExposure > creditLimit;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={mode === "create" ? "New tax invoice" : "Draft invoice"}
        title={mode === "create" ? "Create Invoice" : "Edit Draft Invoice"}
        description="Choose a customer, add materials, review live GST calculations and save as draft or finalize atomically."
        actions={
          <Button asChild variant="outline">
            <Link href={invoice ? `/billing/${invoice.id}` : "/billing"}>
              <ArrowLeft className="h-4 w-4" /> {invoice ? "Back to invoice" : "Back to invoices"}
            </Link>
          </Button>
        }
      />

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="flex-1">
            <p className="font-semibold">Could not {saving === "finalize" ? "finalize" : "save"} the invoice</p>
            <p className="mt-0.5 leading-relaxed">{error}</p>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-xs font-bold uppercase tracking-wide text-rose-600 hover:underline">
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRound className="h-4 w-4 text-amber-600" /> Customer & invoice details
              </CardTitle>
              <CardDescription>The place of supply and customer state decide CGST/SGST vs IGST.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="invoice-customer">Customer *</Label>
                  <Select
                    id="invoice-customer"
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                    disabled={customersLoading || saving !== null}
                  >
                    <option value="">{customersLoading ? "Loading customers..." : "Select a customer"}</option>
                    {customerChoices.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                        {customer.companyName ? ` — ${customer.companyName}` : ""}
                        {customer.gstin ? ` · ${customer.gstin}` : ""}
                      </option>
                    ))}
                  </Select>
                  {customerLoadError ? (
                    <p className="text-xs text-rose-600">
                      {customerLoadError}{" "}
                      <button type="button" className="font-semibold underline" onClick={() => void loadCustomers()}>
                        Retry
                      </button>
                    </p>
                  ) : null}
                </div>

                {selectedCustomer ? (
                  <div className="md:col-span-2 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
                    <span>
                      <span className="font-bold uppercase tracking-wide text-slate-400">GSTIN</span>{" "}
                      <span className="font-semibold text-slate-800">{selectedCustomer.gstin ?? "Unregistered"}</span>
                    </span>
                    <span>
                      <span className="font-bold uppercase tracking-wide text-slate-400">State</span>{" "}
                      <span className="font-semibold text-slate-800">
                        {selectedCustomer.state ?? "Not set"}
                        {selectedCustomer.stateCode ? ` (${selectedCustomer.stateCode})` : ""}
                      </span>
                    </span>
                    <span>
                      <span className="font-bold uppercase tracking-wide text-slate-400">Outstanding</span>{" "}
                      <span className={cn("font-semibold", currentOutstanding > 0 ? "text-rose-600" : "text-emerald-700")}>
                        {formatMoney(currentOutstanding)}
                      </span>
                    </span>
                    <span>
                      <span className="font-bold uppercase tracking-wide text-slate-400">Credit limit</span>{" "}
                      <span className="font-semibold text-slate-800">
                        {creditLimit > 0 ? formatMoney(creditLimit) : "Not enforced"}
                      </span>
                    </span>
                    <Badge variant={supplyType === "INTRA_STATE" ? "navy" : "accent"}>
                      {supplyType === "INTRA_STATE" ? "Intra-state · CGST + SGST" : "Inter-state · IGST"}
                    </Badge>
                  </div>
                ) : null}

                {creditWarning ? (
                  <div className="md:col-span-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>
                      This invoice brings the customer&apos;s exposure to {formatMoney(projectedExposure)}, above the credit limit of{" "}
                      {formatMoney(creditLimit)}. Finalization will be blocked unless payment is collected or the limit is raised.
                    </span>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="invoice-date">Invoice date *</Label>
                  <Input
                    id="invoice-date"
                    type="date"
                    value={invoiceDate}
                    onChange={(event) => setInvoiceDate(event.target.value)}
                    disabled={saving !== null}
                    required
                  />
                  <p className="text-[11px] text-slate-500">Material prices effective on this date are used.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="due-date">Due date</Label>
                  <Input
                    id="due-date"
                    type="date"
                    value={dueDate}
                    min={invoiceDate}
                    onChange={(event) => setDueDate(event.target.value)}
                    disabled={saving !== null}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="transport">Transport / vehicle</Label>
                  <Input
                    id="transport"
                    value={transportName}
                    onChange={(event) => setTransportName(event.target.value)}
                    placeholder="e.g. Lorry receipt / vehicle number"
                    maxLength={200}
                    disabled={saving !== null}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="vendor-code">Vendor code</Label>
                  <Input
                    id="vendor-code"
                    value={vendorCode}
                    onChange={(event) => setVendorCode(event.target.value)}
                    placeholder="Customer vendor / party code"
                    maxLength={60}
                    disabled={saving !== null}
                  />
                </div>
                <div className="space-y-1.5 md:col-span-2">
                  <Label htmlFor="place-of-supply">Place of supply</Label>
                  <Input
                    id="place-of-supply"
                    value={placeOfSupply}
                    onChange={(event) => setPlaceOfSupply(event.target.value)}
                    placeholder={selectedCustomer?.state ? `Defaults to ${selectedCustomer.state}` : "Defaults to customer / company state"}
                    maxLength={100}
                    disabled={saving !== null}
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle>Invoice items</CardTitle>
                <CardDescription>
                  {canChangePrice
                    ? "As an authorised user you can override rates. Official prices and GST are re-verified when finalizing."
                    : "Official effective-dated prices and GST rates are applied. Price and GST overrides need special permission."}
                </CardDescription>
              </div>
              <Badge variant="outline" className="tabular-nums">
                {lines.length} line{lines.length === 1 ? "" : "s"}
              </Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              {lines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-10 text-center">
                  <BadgeIndianRupee className="mx-auto h-7 w-7 text-slate-400" />
                  <p className="mt-3 text-sm font-bold text-slate-700">No items added yet</p>
                  <p className="mt-1 text-xs text-slate-500">Pick a material below to start building this invoice.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <Table className="min-w-[1040px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[220px]">Material</TableHead>
                        <TableHead className="w-[190px]">Description</TableHead>
                        <TableHead className="w-[96px] text-right">Qty</TableHead>
                        <TableHead className="w-[130px] text-right">Rate (₹)</TableHead>
                        <TableHead className="w-[110px] text-right">Discount (₹)</TableHead>
                        <TableHead className="w-[106px]">GST %</TableHead>
                        <TableHead className="text-right">Taxable</TableHead>
                        <TableHead className="text-right">GST</TableHead>
                        <TableHead className="text-right">Line total</TableHead>
                        <TableHead className="w-[52px]" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {evaluated.map(({ line, computed, error: lineError }) => {
                        const material = catalogById.get(line.materialId);
                        return (
                          <TableRow key={line.key} className="align-top hover:bg-transparent">
                            <TableCell className="whitespace-normal">
                              <p className="text-[13px] font-bold leading-snug text-slate-900">
                                {material ? materialLabel(material) : "Material unavailable"}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {material ? `${material.code} · ${material.unit}` : "Inactive or removed material"}
                              </p>
                              {material ? (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {material.priceSource === "CUSTOMER" ? (
                                    <Badge variant="accent">Customer price</Badge>
                                  ) : material.priceSource === "LIST" ? (
                                    <Badge variant="muted">List price</Badge>
                                  ) : (
                                    <Badge variant="destructive">No price</Badge>
                                  )}
                                  {line.priceOverride && canChangePrice ? <Badge variant="warning">Rate override</Badge> : null}
                                  {line.gstOverride && canChangeGst ? <Badge variant="warning">GST override</Badge> : null}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell>
                              <Input
                                value={line.description}
                                onChange={(event) => updateLine(line.key, { description: event.target.value })}
                                maxLength={300}
                                aria-label="Item description"
                                className="h-9 min-w-[170px] text-xs"
                                disabled={saving !== null}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                inputMode="decimal"
                                min="0.001"
                                step="0.001"
                                value={line.quantity}
                                onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                                aria-label="Quantity"
                                className="h-9 w-[86px] text-right tabular-nums"
                                disabled={saving !== null}
                              />
                            </TableCell>
                            <TableCell>
                              <div className="relative">
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="0.01"
                                  value={line.unitPrice}
                                  onChange={(event) =>
                                    updateLine(line.key, {
                                      unitPrice: event.target.value,
                                      priceOverride: canChangePrice ? true : line.priceOverride,
                                    })
                                  }
                                  readOnly={!canChangePrice}
                                  title={
                                    canChangePrice
                                      ? "Edit to override the official rate for this invoice"
                                      : "You do not have permission to change rates"
                                  }
                                  aria-label="Unit rate"
                                  className={cn(
                                    "h-9 w-[116px] text-right tabular-nums",
                                    !canChangePrice && "cursor-not-allowed bg-slate-50 text-slate-600",
                                  )}
                                  disabled={saving !== null}
                                />
                                {!canChangePrice ? (
                                  <Lock className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                                ) : null}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={line.discount}
                                onChange={(event) => updateLine(line.key, { discount: event.target.value })}
                                aria-label="Discount"
                                className="h-9 w-[96px] text-right tabular-nums"
                                disabled={saving !== null}
                              />
                            </TableCell>
                            <TableCell>
                              {canChangeGst ? (
                                <Select
                                  value={line.gstPercentage}
                                  onChange={(event) =>
                                    updateLine(line.key, {
                                      gstPercentage: event.target.value,
                                      gstOverride: material ? event.target.value !== String(material.gstRate) : true,
                                    })
                                  }
                                  aria-label="GST percentage"
                                  className="h-9 min-w-[88px] pr-7 text-xs"
                                  disabled={saving !== null}
                                >
                                  {pricePool.map((rate) => (
                                    <option key={rate} value={String(rate)}>
                                      {rate}%
                                    </option>
                                  ))}
                                </Select>
                              ) : (
                                <div
                                  className="flex h-9 min-w-[82px] items-center justify-between gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-600"
                                  title="You do not have permission to change GST rates"
                                >
                                  {line.gstPercentage}% <Lock className="h-3 w-3 text-slate-400" />
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-right text-[13px] tabular-nums text-slate-700">
                              {computed ? formatMoney(computed.taxableAmount) : "—"}
                            </TableCell>
                            <TableCell className="text-right text-[13px] tabular-nums text-slate-700">
                              {computed ? formatMoney(computed.taxAmount) : "—"}
                              {computed ? (
                                <p className="text-[10px] text-slate-400">
                                  {supplyType === "INTRA_STATE"
                                    ? `C ${formatMoney(computed.cgstAmount)} · S ${formatMoney(computed.sgstAmount)}`
                                    : `IGST ${formatMoney(computed.igstAmount)}`}
                                </p>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-right text-[13px] font-bold tabular-nums text-slate-900">
                              {computed ? formatMoney(computed.lineTotal) : "—"}
                              {lineError ? <p className="mt-1 max-w-[160px] whitespace-normal text-[10px] font-medium leading-snug text-rose-600">{lineError}</p> : null}
                            </TableCell>
                            <TableCell className="pr-3">
                              <button
                                type="button"
                                onClick={() => removeLine(line.key)}
                                className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                                aria-label="Remove line"
                                disabled={saving !== null}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <Label htmlFor="add-material" className="mb-1.5 block">Add material</Label>
                  <Select
                    id="add-material"
                    value={addMaterialId}
                    onChange={(event) => setAddMaterialId(event.target.value)}
                    disabled={catalogLoading || saving !== null || catalog.length === 0}
                  >
                    <option value="">
                      {catalogLoading ? "Loading catalogue..." : catalog.length === 0 ? "No active materials available" : "Select a material to add"}
                    </option>
                    {catalog.map((material) => (
                      <option
                        key={material.id}
                        value={material.id}
                        disabled={material.effectivePrice === null || material.effectivePrice === undefined}
                      >
                        {materialLabel(material)} · {material.code} ·{" "}
                        {material.effectivePrice !== null && material.effectivePrice !== undefined
                          ? `${formatMoney(material.effectivePrice)}/${material.unit}`
                          : "no price"}{" "}
                        · stock {formatQty(material.stock)} {material.unit}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="flex items-end gap-2 sm:flex-col sm:items-stretch">
                  <Button
                    type="button"
                    onClick={addLine}
                    disabled={!addMaterialId || saving !== null}
                    variant="outline"
                    className="sm:min-w-[132px]"
                  >
                    <Plus className="h-4 w-4" /> Add item
                  </Button>
                </div>
                {selectedAddMaterial ? (
                  <p className="text-xs leading-relaxed text-slate-500 sm:max-w-[230px]">
                    {selectedAddMaterial.stock > 0
                      ? `${formatQty(selectedAddMaterial.stock)} ${selectedAddMaterial.unit} in stock · GST ${selectedAddMaterial.gstRate}%`
                      : `Out of stock · GST ${selectedAddMaterial.gstRate}%`}
                    {selectedAddMaterial.hasCustomerPrice ? " · customer-specific price applies" : ""}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="invoice-notes">Notes / terms for this invoice</Label>
                <Textarea
                  id="invoice-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional notes printed on the invoice"
                  maxLength={2000}
                  disabled={saving !== null}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Summary rail */}
        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card className="overflow-hidden">
            <div className="bg-primary px-5 py-4 text-white">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">Live calculation</p>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight">Invoice summary</h2>
              <p className="mt-0.5 text-xs text-slate-300">
                {selectedCustomer ? supplyType === "INTRA_STATE" ? "Intra-state · CGST + SGST" : "Inter-state · IGST" : "Select a customer to fix tax split"}
              </p>
            </div>
            <CardContent className="space-y-3 pt-5">
              <dl className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">Taxable value</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.taxableAmount)}</dd>
                </div>
                {totals.discountTotal > 0 ? (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">Discount given</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">− {formatMoney(totals.discountTotal)}</dd>
                  </div>
                ) : null}
                {supplyType === "INTRA_STATE" ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-500">CGST</dt>
                      <dd className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.cgstAmount)}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-slate-500">SGST</dt>
                      <dd className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.sgstAmount)}</dd>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-slate-500">IGST</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.igstAmount)}</dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 border-t border-dashed border-slate-200 pt-2">
                  <dt className="text-slate-500">Total GST</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.taxTotal)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 rounded-lg bg-slate-900 px-3.5 py-3 text-white">
                  <dt className="text-xs font-bold uppercase tracking-wider text-slate-300">Grand total</dt>
                  <dd className="text-xl font-extrabold tabular-nums">{formatMoney(totals.grandTotal)}</dd>
                </div>
              </dl>
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-amber-900">
                {amountInWords(totals.grandTotal)}
              </p>

              {!allValid && lines.length > 0 ? (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-relaxed text-rose-700">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{firstError ?? "Some lines need attention before saving."}</span>
                </div>
              ) : null}

              <div className="space-y-2 pt-1">
                <Button
                  type="button"
                  variant="accent"
                  className="h-11 w-full"
                  onClick={() => void handleSave(true)}
                  disabled={saving !== null || catalogLoading || lines.length === 0}
                >
                  {saving === "finalize" ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Finalizing...</>
                  ) : (
                    <><ShieldCheck className="h-4 w-4" /> Finalize invoice</>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full"
                  onClick={() => void handleSave(false)}
                  disabled={saving !== null || catalogLoading || lines.length === 0}
                >
                  {saving === "draft" ? (
                    <><Loader2 className="h-4 w-4 animate-spin" /> Saving draft...</>
                  ) : (
                    <><Save className="h-4 w-4" /> {mode === "create" ? "Save as draft" : "Update draft"}</>
                  )}
                </Button>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">
                <p className="flex gap-1.5">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  Finalization is one database transaction: prices, stock, GST, invoice number, customer outstanding and audit log either all succeed or all roll back.
                </p>
                <p className="flex gap-1.5">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  Drafts can be edited freely and never change stock, sales or GST. Finalized invoices keep immutable price and tax snapshots.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
