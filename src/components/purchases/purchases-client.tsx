"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Eye,
  Loader2,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import type {
  MaterialDTO,
  PurchaseDTO,
  SupplierOptionDTO,
  WarehouseDTO,
} from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { computeLine, computeTotals, type SupplyType } from "@/lib/gst";
import { formatDateInput, formatMoney, formatQty, todayDate } from "@/lib/format";
import { GST_RATE_OPTIONS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { PurchaseStatusBadge } from "@/components/status-badge";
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

type PurchaseLineState = {
  key: string;
  materialId: string;
  description: string;
  quantity: string;
  unitCost: string;
  gstPercentage: string;
};

function newLineKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `pline-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function blankLine(): PurchaseLineState {
  return {
    key: newLineKey(),
    materialId: "",
    description: "",
    quantity: "1",
    unitCost: "",
    gstPercentage: "",
  };
}

function defaultDescription(material: MaterialDTO): string {
  return material.grade ? `${material.name} (${material.grade})` : material.name;
}

function supplyTypeFor(
  supplierStateCode: string | null | undefined,
  companyStateCode: string | null,
): SupplyType {
  if (supplierStateCode && companyStateCode && supplierStateCode !== companyStateCode) {
    return "INTER_STATE";
  }
  return "INTRA_STATE";
}

const STATUS_TABS = [
  { value: "ALL", label: "All" },
  { value: "RECEIVED", label: "Received" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;

export function PurchasesClient({
  canManage,
  companyStateCode,
  presetSupplierId,
}: {
  canManage: boolean;
  companyStateCode: string | null;
  presetSupplierId?: string;
}) {
  const [purchases, setPurchases] = useState<PurchaseDTO[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOptionDTO[]>([]);
  const [materials, setMaterials] = useState<MaterialDTO[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<(typeof STATUS_TABS)[number]["value"]>("ALL");

  const [viewing, setViewing] = useState<PurchaseDTO | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState<boolean>(Boolean(presetSupplierId && canManage));
  const [supplierId, setSupplierId] = useState(presetSupplierId ?? "");
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayDate());
  const [warehouseId, setWarehouseId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<PurchaseLineState[]>(() => [blankLine()]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ purchases: PurchaseDTO[] }>("/api/purchases");
      setPurchases(data.purchases);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    try {
      const [supplierData, materialData, warehouseData] = await Promise.all([
        apiRequest<{ suppliers: SupplierOptionDTO[] }>("/api/suppliers/options"),
        apiRequest<{ materials: MaterialDTO[] }>("/api/materials"),
        apiRequest<{ warehouses: WarehouseDTO[] }>("/api/warehouses"),
      ]);
      setSuppliers(supplierData.suppliers);
      setMaterials(materialData.materials);
      setWarehouses(warehouseData.warehouses);
      const preferred =
        warehouseData.warehouses.find((w) => w.isActive && w.isDefault) ??
        warehouseData.warehouses.find((w) => w.isActive);
      if (preferred) setWarehouseId((previous) => previous || preferred.id);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    void loadOptions();
  }, [load, loadOptions]);

  const activeMaterials = useMemo(() => materials.filter((m) => m.isActive), [materials]);
  const activeWarehouses = useMemo(() => warehouses.filter((w) => w.isActive), [warehouses]);
  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const selectedSupplier = useMemo(
    () => suppliers.find((supplier) => supplier.id === supplierId) ?? null,
    [suppliers, supplierId],
  );
  const supplyType: SupplyType = useMemo(
    () => supplyTypeFor(selectedSupplier?.stateCode, companyStateCode),
    [selectedSupplier, companyStateCode],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return purchases.filter((purchase) => {
      if (status !== "ALL" && purchase.status !== status) return false;
      if (!needle) return true;
      return (
        purchase.purchaseNumber.toLowerCase().includes(needle) ||
        purchase.supplierName.toLowerCase().includes(needle) ||
        (purchase.supplierInvoiceNumber ?? "").toLowerCase().includes(needle) ||
        purchase.warehouseName.toLowerCase().includes(needle)
      );
    });
  }, [purchases, status, search]);

  const stats = useMemo(() => {
    const received = purchases.filter((p) => p.status === "RECEIVED");
    return {
      count: received.length,
      total: received.reduce((sum, p) => sum + p.grandTotal, 0),
      tax: received.reduce((sum, p) => sum + p.taxTotal, 0),
      taxable: received.reduce((sum, p) => sum + p.taxableAmount, 0),
      cancelled: purchases.filter((p) => p.status === "CANCELLED").length,
    };
  }, [purchases]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: purchases.length };
    for (const purchase of purchases) map[purchase.status] = (map[purchase.status] ?? 0) + 1;
    return map;
  }, [purchases]);

  const evaluatedLines = useMemo(
    () =>
      lines.map((line) => {
        const material = materialById.get(line.materialId);
        if (!material) return { line, material: null, computed: null as ReturnType<typeof computeLine> | null, error: null as string | null };
        try {
          const gst =
            line.gstPercentage.trim() === "" ? material.gstRate : Number(line.gstPercentage);
          const computed = computeLine(
            {
              quantity: line.quantity.trim() === "" ? "0" : line.quantity,
              unitPrice: line.unitCost.trim() === "" ? "0" : line.unitCost,
              gstPercentage: gst,
            },
            supplyType,
          );
          return { line, material, computed, error: null as string | null };
        } catch (err) {
          return { line, material, computed: null as ReturnType<typeof computeLine> | null, error: errorMessage(err) };
        }
      }),
    [lines, materialById, supplyType],
  );

  const totals = useMemo(
    () => computeTotals(evaluatedLines.flatMap((entry) => (entry.computed ? [entry.computed] : []))),
    [evaluatedLines],
  );

  const gstOptions = useMemo(() => {
    const values = new Set<number>(GST_RATE_OPTIONS);
    for (const material of activeMaterials) values.add(material.gstRate);
    for (const line of lines) {
      const parsed = Number(line.gstPercentage);
      if (line.gstPercentage.trim() !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) values.add(parsed);
    }
    return Array.from(values).sort((a, b) => a - b);
  }, [activeMaterials, lines]);

  function resetForm(preset?: string) {
    const preferredWarehouse =
      activeWarehouses.find((w) => w.isDefault) ?? activeWarehouses[0];
    setSupplierId(preset ?? "");
    setSupplierInvoiceNumber("");
    setPurchaseDate(todayDate());
    setWarehouseId(preferredWarehouse?.id ?? "");
    setNotes("");
    setLines([blankLine()]);
    setFormError(null);
  }

  function openCreate(preset?: string) {
    if (!canManage) return;
    resetForm(preset);
    setFormOpen(true);
  }

  function updateLine(key: string, patch: Partial<PurchaseLineState>) {
    setLines((previous) => previous.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function selectLineMaterial(key: string, materialId: string) {
    const material = activeMaterials.find((entry) => entry.id === materialId);
    setLines((previous) =>
      previous.map((line) => {
        if (line.key !== key) return line;
        if (!material) return { ...line, materialId: "" };
        return {
          ...line,
          materialId,
          description: defaultDescription(material),
          unitCost:
            material.purchasePrice !== null ? String(material.purchasePrice) : line.unitCost,
          gstPercentage: String(material.gstRate),
        };
      }),
    );
  }

  function addLine() {
    setLines((previous) => [...previous, blankLine()]);
  }

  function removeLine(key: string) {
    setLines((previous) => (previous.length <= 1 ? previous : previous.filter((line) => line.key !== key)));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!supplierId) return setFormError("Select a supplier.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return setFormError("Choose a valid purchase date.");
    if (lines.length === 0) return setFormError("Add at least one material line.");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const position = `Line ${index + 1}`;
      if (!line.materialId || !materialById.has(line.materialId)) {
        return setFormError(`${position}: select a material.`);
      }
      const quantity = Number(line.quantity);
      if (line.quantity.trim() === "" || !Number.isFinite(quantity) || quantity <= 0) {
        return setFormError(`${position}: enter a quantity greater than zero.`);
      }
      const unitCost = Number(line.unitCost);
      if (line.unitCost.trim() === "" || !Number.isFinite(unitCost) || unitCost < 0) {
        return setFormError(`${position}: enter a valid unit cost (zero or more).`);
      }
      if (line.gstPercentage.trim() !== "") {
        const gst = Number(line.gstPercentage);
        if (!Number.isFinite(gst) || gst < 0 || gst > 100) {
          return setFormError(`${position}: GST must be between 0 and 100.`);
        }
      }
    }
    if (!warehouseId) return setFormError("Select the warehouse that receives the stock.");
    setSaving(true);
    try {
      const payload = {
        supplierId,
        supplierInvoiceNumber: supplierInvoiceNumber.trim() || undefined,
        purchaseDate,
        warehouseId,
        notes: notes.trim() || undefined,
        items: lines.map((line) => ({
          materialId: line.materialId,
          quantity: Number(line.quantity),
          unitCost: Number(line.unitCost),
          gstPercentage: line.gstPercentage.trim() === "" ? undefined : Number(line.gstPercentage),
          description: line.description.trim() || undefined,
        })),
      };
      const data = await apiRequest<{ purchase: PurchaseDTO }>("/api/purchases", {
        method: "POST",
        body: payload,
      });
      toast.success(`Purchase ${data.purchase.purchaseNumber} recorded and stock increased.`);
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel(purchase: PurchaseDTO) {
    if (!canManage || cancellingId) return;
    const confirmed = window.confirm(
      `Cancel purchase ${purchase.purchaseNumber}? Stock received from this purchase will be reversed. This is blocked if the stock has already been used.`,
    );
    if (!confirmed) return;
    setCancellingId(purchase.id);
    try {
      await apiRequest<{ purchase: PurchaseDTO }>(`/api/purchases/${purchase.id}/cancel`, { method: "POST" });
      toast.success("Purchase cancelled and stock reversed.");
      if (viewing?.id === purchase.id) setViewing(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Purchases & Inward Stock"
        description="Record supplier bills, receive material directly into a warehouse and maintain input GST records. Purchases increase stock immediately."
        actions={
          canManage ? (
            <Button type="button" variant="accent" onClick={() => openCreate()} disabled={optionsLoading && suppliers.length === 0}>
              <PackagePlus className="h-4 w-4" /> New purchase
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Received purchases" value={String(stats.count)} hint={`${stats.cancelled} cancelled`} icon={ShoppingCart} tone="navy" />
        <KpiCard label="Purchase value" value={formatMoney(stats.total)} hint="Including GST on received purchases" icon={Wallet} tone="amber" />
        <KpiCard label="Input GST recorded" value={formatMoney(stats.tax)} hint="CGST + SGST + IGST on received purchases" icon={Truck} tone="sky" />
        <KpiCard label="Taxable purchases" value={formatMoney(stats.taxable)} hint="Excluding GST" icon={PackagePlus} tone="slate" />
      </div>

      {!canManage ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-900">
          You have read-only access to purchases. Recording or cancelling purchases requires the &ldquo;Record purchases&rdquo; permission.
        </div>
      ) : null}

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {STATUS_TABS.map((tab) => (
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
                  placeholder="Search purchase, supplier, invoice"
                  className="h-9 pl-9"
                  aria-label="Search purchases"
                />
              </div>
              <Button type="button" variant="outline" size="icon" onClick={() => void load()} disabled={loading} aria-label="Refresh purchases">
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

          {loading && purchases.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading purchases...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={ShoppingCart}
                title={purchases.length === 0 ? "No purchases recorded yet" : "No purchases match these filters"}
                description={
                  purchases.length === 0
                    ? canManage
                      ? "Record a supplier purchase to add stock to a warehouse and capture input GST."
                      : "Purchases recorded by the team will appear here."
                    : "Try another status tab or clear the search."
                }
                action={
                  purchases.length === 0 && canManage ? (
                    <Button type="button" variant="accent" onClick={() => openCreate()}>
                      <Plus className="h-4 w-4" /> New purchase
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1080px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Purchase</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Warehouse</TableHead>
                  <TableHead>Supply</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Grand total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((purchase) => (
                  <TableRow key={purchase.id}>
                    <TableCell>
                      <p className="font-bold text-primary">{purchase.purchaseNumber}</p>
                      <p className="text-[11px] text-slate-400">
                        {purchase.supplierInvoiceNumber ? `Supplier bill ${purchase.supplierInvoiceNumber}` : "No supplier bill no."}
                      </p>
                    </TableCell>
                    <TableCell className="max-w-[200px]">
                      <p className="truncate font-semibold text-slate-800">{purchase.supplierName}</p>
                      <p className="text-[11px] text-slate-400">By {purchase.createdByName}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(purchase.purchaseDate)}</TableCell>
                    <TableCell className="text-xs text-slate-600">{purchase.warehouseName}</TableCell>
                    <TableCell>
                      <Badge variant={purchase.supplyType === "INTRA_STATE" ? "navy" : "accent"}>
                        {purchase.supplyType === "INTRA_STATE" ? "CGST+SGST" : "IGST"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(purchase.taxableAmount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(purchase.taxTotal)}</TableCell>
                    <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(purchase.grandTotal)}</TableCell>
                    <TableCell><PurchaseStatusBadge status={purchase.status} /></TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1.5">
                        <Button type="button" size="sm" variant="outline" onClick={() => setViewing(purchase)}>
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                        {canManage && purchase.status === "RECEIVED" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            onClick={() => void handleCancel(purchase)}
                            disabled={cancellingId !== null}
                          >
                            {cancellingId === purchase.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && !loading ? <TableEmpty colSpan={10}>No purchases match the current filters.</TableEmpty> : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* New purchase dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-5xl">
          <DialogHeader>
            <DialogTitle>Record purchase</DialogTitle>
            <DialogDescription>
              Stock is added to the selected warehouse as soon as the purchase is saved. GST is split as CGST + SGST for intra-state suppliers and IGST for inter-state suppliers.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{formError}</div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="purchase-supplier">Supplier *</Label>
                <Select
                  id="purchase-supplier"
                  value={supplierId}
                  onChange={(event) => setSupplierId(event.target.value)}
                  disabled={saving || optionsLoading}
                >
                  <option value="">{optionsLoading ? "Loading suppliers..." : "Select supplier"}</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                      {supplier.gstin ? ` · ${supplier.gstin}` : ""}
                      {supplier.state ? ` · ${supplier.state}` : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="purchase-date">Purchase date *</Label>
                <Input
                  id="purchase-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => setPurchaseDate(event.target.value)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="purchase-supplier-invoice">Supplier bill no.</Label>
                <Input
                  id="purchase-supplier-invoice"
                  value={supplierInvoiceNumber}
                  onChange={(event) => setSupplierInvoiceNumber(event.target.value)}
                  maxLength={80}
                  placeholder="Optional"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="purchase-warehouse">Receiving warehouse *</Label>
                <Select
                  id="purchase-warehouse"
                  value={warehouseId}
                  onChange={(event) => setWarehouseId(event.target.value)}
                  disabled={saving || activeWarehouses.length === 0}
                >
                  <option value="">Select warehouse</option>
                  {activeWarehouses.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                      {warehouse.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <Label>Tax treatment</Label>
                <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-600">
                  {selectedSupplier ? (
                    <>
                      <Badge variant={supplyType === "INTRA_STATE" ? "navy" : "accent"}>
                        {supplyType === "INTRA_STATE" ? "Intra-state · CGST + SGST" : "Inter-state · IGST"}
                      </Badge>
                      <span className="truncate">{selectedSupplier.state ?? "Supplier state not set"}</span>
                    </>
                  ) : (
                    <span className="text-slate-400">Select a supplier to determine GST split</span>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-slate-800">Items received</p>
                  <p className="text-[11px] text-slate-500">GST defaults to each material&apos;s configured rate. Unit cost defaults to the current purchase price when visible.</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addLine} disabled={saving}>
                  <Plus className="h-3.5 w-3.5" /> Add line
                </Button>
              </div>
              <div className="overflow-x-auto">
                <Table className="min-w-[980px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="min-w-[210px]">Material</TableHead>
                      <TableHead className="min-w-[170px]">Description</TableHead>
                      <TableHead className="w-[92px] text-right">Qty</TableHead>
                      <TableHead className="w-[120px] text-right">Unit cost (₹)</TableHead>
                      <TableHead className="w-[100px]">GST %</TableHead>
                      <TableHead className="text-right">Taxable</TableHead>
                      <TableHead className="text-right">Line total</TableHead>
                      <TableHead className="w-[48px]" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {evaluatedLines.map(({ line, material, computed }) => (
                      <TableRow key={line.key} className="align-top hover:bg-transparent">
                        <TableCell>
                          <Select
                            value={line.materialId}
                            onChange={(event) => selectLineMaterial(line.key, event.target.value)}
                            className="h-9 min-w-[190px] text-xs"
                            aria-label="Material"
                            disabled={saving}
                          >
                            <option value="">Select material</option>
                            {activeMaterials.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                {entry.name}
                                {entry.grade ? ` (${entry.grade})` : ""} · {entry.code} · {entry.unit}
                              </option>
                            ))}
                          </Select>
                          {material ? (
                            <p className="mt-1 text-[10px] text-slate-500">
                              {material.code} · {material.unit} · GST {material.gstRate}%
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Input
                            value={line.description}
                            onChange={(event) => updateLine(line.key, { description: event.target.value })}
                            maxLength={300}
                            className="h-9 min-w-[150px] text-xs"
                            aria-label="Description"
                            disabled={saving}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0.001"
                            step="0.001"
                            value={line.quantity}
                            onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                            className="h-9 w-[86px] text-right tabular-nums"
                            aria-label="Quantity"
                            disabled={saving}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.unitCost}
                            onChange={(event) => updateLine(line.key, { unitCost: event.target.value })}
                            className="h-9 w-[112px] text-right tabular-nums"
                            aria-label="Unit cost"
                            placeholder="0.00"
                            disabled={saving}
                          />
                        </TableCell>
                        <TableCell>
                          <Select
                            value={line.gstPercentage}
                            onChange={(event) => updateLine(line.key, { gstPercentage: event.target.value })}
                            className="h-9 min-w-[82px] pr-7 text-xs"
                            aria-label="GST percentage"
                            disabled={saving}
                          >
                            <option value="">Default</option>
                            {gstOptions.map((rate) => (
                              <option key={rate} value={String(rate)}>{rate}%</option>
                            ))}
                          </Select>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-[13px] tabular-nums text-slate-700">
                          {computed ? formatMoney(computed.taxableAmount) : "—"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-[13px] font-bold tabular-nums text-slate-900">
                          {computed ? formatMoney(computed.lineTotal) : "—"}
                          {computed ? (
                            <p className="text-[10px] font-medium text-slate-400">Tax {formatMoney(computed.taxAmount)}</p>
                          ) : null}
                        </TableCell>
                        <TableCell className="pr-3">
                          <button
                            type="button"
                            onClick={() => removeLine(line.key)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            aria-label="Remove line"
                            disabled={saving || lines.length <= 1}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
              <div className="space-y-1.5">
                <Label htmlFor="purchase-notes">Notes</Label>
                <Textarea
                  id="purchase-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional notes about this purchase"
                  maxLength={2000}
                  disabled={saving}
                />
              </div>
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Taxable value</span>
                  <span className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.taxableAmount)}</span>
                </div>
                {supplyType === "INTRA_STATE" ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">CGST</span>
                      <span className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.cgstAmount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">SGST</span>
                      <span className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500">IGST</span>
                    <span className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.igstAmount)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 border-t border-dashed border-slate-200 pt-2">
                  <span className="text-slate-500">Total GST</span>
                  <span className="font-semibold tabular-nums text-slate-900">{formatMoney(totals.taxTotal)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 rounded-lg bg-slate-900 px-3.5 py-3 text-white">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">Grand total</span>
                  <span className="text-lg font-extrabold tabular-nums">{formatMoney(totals.grandTotal)}</span>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={saving || optionsLoading}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}
                Record purchase
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Purchase detail dialog */}
      <Dialog open={viewing !== null} onOpenChange={(open) => { if (!open) setViewing(null); }}>
        <DialogContent className="max-w-4xl">
          {viewing ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  Purchase {viewing.purchaseNumber}
                  <PurchaseStatusBadge status={viewing.status} />
                </DialogTitle>
                <DialogDescription>
                  {viewing.supplierName} · {formatDateInput(viewing.purchaseDate)} · {viewing.warehouseName}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">Supplier bill no.</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{viewing.supplierInvoiceNumber ?? "—"}</p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">Supply type</p>
                  <p className="mt-0.5 font-semibold text-slate-800">
                    {viewing.supplyType === "INTRA_STATE" ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">Recorded by</p>
                  <p className="mt-0.5 font-semibold text-slate-800">{viewing.createdByName}</p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Material / description</TableHead>
                      <TableHead>HSN</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit cost</TableHead>
                      <TableHead className="text-right">GST</TableHead>
                      <TableHead className="text-right">Taxable</TableHead>
                      <TableHead className="text-right">Line total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {viewing.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell className="whitespace-normal">
                          <p className="text-[13px] font-semibold text-slate-800">{item.description}</p>
                        </TableCell>
                        <TableCell className="text-xs text-slate-500">{item.hsnCode ?? "—"}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums">
                          {formatQty(item.quantity)} <span className="text-xs text-slate-400">{item.unit}</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(item.unitCost)}</TableCell>
                        <TableCell className="text-right text-xs tabular-nums">
                          {item.gstPercentage}%<p className="text-slate-400">{formatMoney(item.taxAmount)}</p>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(item.taxableAmount)}</TableCell>
                        <TableCell className="text-right font-bold tabular-nums text-slate-900">{formatMoney(item.lineTotal)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {viewing.notes ? (
                <div className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600">
                  <span className="font-bold uppercase tracking-wider text-slate-400">Notes: </span>
                  {viewing.notes}
                </div>
              ) : null}

              <div className="ml-auto w-full max-w-xs space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Taxable</span>
                  <span className="font-semibold tabular-nums">{formatMoney(viewing.taxableAmount)}</span>
                </div>
                {viewing.supplyType === "INTRA_STATE" ? (
                  <>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">CGST</span>
                      <span className="font-semibold tabular-nums">{formatMoney(viewing.cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-500">SGST</span>
                      <span className="font-semibold tabular-nums">{formatMoney(viewing.sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">IGST</span>
                    <span className="font-semibold tabular-nums">{formatMoney(viewing.igstAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3 border-t border-dashed border-slate-200 pt-2">
                  <span className="text-slate-500">Total GST</span>
                  <span className="font-semibold tabular-nums">{formatMoney(viewing.taxTotal)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3 rounded-lg bg-slate-900 px-3.5 py-2.5 text-white">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-300">Grand total</span>
                  <span className="text-base font-extrabold tabular-nums">{formatMoney(viewing.grandTotal)}</span>
                </div>
              </div>

              <DialogFooter>
                {canManage && viewing.status === "RECEIVED" ? (
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void handleCancel(viewing)}
                    disabled={cancellingId !== null}
                  >
                    {cancellingId === viewing.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
                    Cancel purchase
                  </Button>
                ) : null}
                <Button type="button" variant="outline" onClick={() => setViewing(null)}>Close</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Purchases post stock immediately and are included in input GST. Cancelling a purchase reverses its stock movement and is blocked if the stock has already been consumed.
      </p>
    </div>
  );
}
