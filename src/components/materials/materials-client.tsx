"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  History,
  IndianRupee,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import type { MaterialDTO, PriceHistoryDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatDateInput, formatDateTime, formatMoney, formatNumber, formatQty, formatDate, todayDate } from "@/lib/format";
import { GST_RATE_OPTIONS, UNITS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type MaterialForm = {
  code: string;
  name: string;
  grade: string;
  hsnCode: string;
  unit: string;
  gstRate: string;
  minimumStock: string;
  isActive: boolean;
  initialPurchasePrice: string;
  initialSellingPrice: string;
  initialEffectiveFrom: string;
};

function emptyMaterialForm(): MaterialForm {
  return {
    code: "",
    name: "",
    grade: "",
    hsnCode: "",
    unit: "KG",
    gstRate: "18",
    minimumStock: "0",
    isActive: true,
    initialPurchasePrice: "",
    initialSellingPrice: "",
    initialEffectiveFrom: todayDate(),
  };
}

function formFromMaterial(material: MaterialDTO): MaterialForm {
  return {
    code: material.code,
    name: material.name,
    grade: material.grade ?? "",
    hsnCode: material.hsnCode ?? "",
    unit: material.unit,
    gstRate: String(material.gstRate),
    minimumStock: String(material.minimumStock),
    isActive: material.isActive,
    initialPurchasePrice: "",
    initialSellingPrice: "",
    initialEffectiveFrom: todayDate(),
  };
}

export function MaterialsClient({
  canChangePrice,
  canSeeCost,
}: {
  canChangePrice: boolean;
  canSeeCost: boolean;
}) {
  const [materials, setMaterials] = useState<MaterialDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MaterialDTO | null>(null);
  const [form, setForm] = useState<MaterialForm>(emptyMaterialForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [priceMaterial, setPriceMaterial] = useState<MaterialDTO | null>(null);
  const [priceForm, setPriceForm] = useState({ purchasePrice: "", sellingPrice: "", effectiveFrom: "", reason: "" });
  const [priceSaving, setPriceSaving] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);

  const [historyMaterial, setHistoryMaterial] = useState<MaterialDTO | null>(null);
  const [history, setHistory] = useState<PriceHistoryDTO[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ materials: MaterialDTO[] }>("/api/materials?includeInactive=1");
      setMaterials(data.materials);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return materials.filter((material) => {
      if (!showInactive && !material.isActive) return false;
      if (!needle) return true;
      return (
        material.code.toLowerCase().includes(needle) ||
        material.name.toLowerCase().includes(needle) ||
        (material.grade ?? "").toLowerCase().includes(needle) ||
        (material.hsnCode ?? "").toLowerCase().includes(needle)
      );
    });
  }, [materials, search, showInactive]);

  const stats = useMemo(() => {
    const active = materials.filter((material) => material.isActive);
    return {
      active: active.length,
      lowStock: active.filter((material) => material.stockTotal <= material.minimumStock).length,
      scheduled: active.filter((material) => material.scheduledChange).length,
      missingPrice: active.filter((material) => material.sellingPrice === null).length,
    };
  }, [materials]);

  function openCreate() {
    setEditing(null);
    setForm(emptyMaterialForm());
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(material: MaterialDTO) {
    setEditing(material);
    setForm(formFromMaterial(material));
    setFormError(null);
    setFormOpen(true);
  }

  const unitOptions = useMemo(() => {
    if (form.unit && !UNITS.includes(form.unit)) return [form.unit, ...UNITS];
    return UNITS;
  }, [form.unit]);

  const gstOptions = useMemo(() => {
    const rate = Number(form.gstRate);
    const values = new Set<number>(GST_RATE_OPTIONS);
    if (Number.isFinite(rate)) values.add(rate);
    return Array.from(values).sort((a, b) => a - b);
  }, [form.gstRate]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!form.code.trim()) return setFormError("Material code is required.");
    if (!form.name.trim()) return setFormError("Material name is required.");
    const hasOpeningPurchase = form.initialPurchasePrice.trim() !== "";
    const hasOpeningSelling = form.initialSellingPrice.trim() !== "";
    if (!editing && hasOpeningPurchase !== hasOpeningSelling) {
      return setFormError("Enter both purchase price and selling price to set an opening price, or leave both blank.");
    }
    setSaving(true);
    try {
      const base = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        grade: form.grade.trim(),
        hsnCode: form.hsnCode.trim(),
        unit: form.unit,
        gstRate: form.gstRate === "" ? 18 : Number(form.gstRate),
        minimumStock: form.minimumStock === "" ? 0 : Number(form.minimumStock),
        isActive: form.isActive,
      };
      if (editing) {
        await apiRequest(`/api/materials/${editing.id}`, { method: "PUT", body: base });
        toast.success("Material updated.");
      } else {
        const payload = {
          ...base,
          ...(hasOpeningPurchase
            ? {
                initialPurchasePrice: Number(form.initialPurchasePrice),
                initialSellingPrice: Number(form.initialSellingPrice),
                initialEffectiveFrom: form.initialEffectiveFrom,
              }
            : {}),
        };
        await apiRequest("/api/materials", { method: "POST", body: payload });
        toast.success("Material added.");
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function openPrice(material: MaterialDTO) {
    setPriceMaterial(material);
    setPriceError(null);
    setPriceForm({
      purchasePrice: material.purchasePrice !== null ? String(material.purchasePrice) : "",
      sellingPrice: material.sellingPrice !== null ? String(material.sellingPrice) : "",
      effectiveFrom: todayDate(),
      reason: "",
    });
  }

  async function handlePriceSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!priceMaterial || priceSaving) return;
    setPriceError(null);
    if (priceForm.purchasePrice === "" || priceForm.sellingPrice === "") {
      return setPriceError("Enter both purchase price and selling price.");
    }
    if (!priceForm.effectiveFrom) return setPriceError("Choose an effective date.");
    setPriceSaving(true);
    try {
      await apiRequest(`/api/materials/${priceMaterial.id}/prices`, {
        method: "POST",
        body: {
          purchasePrice: Number(priceForm.purchasePrice),
          sellingPrice: Number(priceForm.sellingPrice),
          effectiveFrom: priceForm.effectiveFrom,
          reason: priceForm.reason.trim() || undefined,
        },
      });
      toast.success(
        priceForm.effectiveFrom > todayDate()
          ? "Price change scheduled for the selected date."
          : "Material price updated.",
      );
      setPriceMaterial(null);
      await load();
    } catch (err) {
      setPriceError(errorMessage(err));
    } finally {
      setPriceSaving(false);
    }
  }

  const loadHistory = useCallback(async (material: MaterialDTO) => {
    setHistoryMaterial(material);
    setHistory([]);
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await apiRequest<{ history: PriceHistoryDTO[] }>(`/api/materials/${material.id}/history`);
      setHistory(data.history);
    } catch (err) {
      setHistoryError(errorMessage(err));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Master data"
        title="Materials & Pricing"
        description="Effective-dated material prices, scheduled revisions and price history. Finalized invoices keep their own price snapshots."
        actions={
          canChangePrice ? (
            <Button type="button" variant="accent" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Add material
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active materials" value={String(stats.active)} hint={`${materials.length} total records`} icon={Layers} tone="navy" />
        <KpiCard label="Low stock" value={String(stats.lowStock)} hint="At or below minimum stock level" icon={TrendingUp} tone={stats.lowStock > 0 ? "rose" : "emerald"} />
        <KpiCard label="Scheduled changes" value={String(stats.scheduled)} hint="Future-dated price revisions queued" icon={CalendarClock} tone="amber" />
        <KpiCard label="Missing price" value={String(stats.missingPrice)} hint="Active materials with no list price yet" icon={IndianRupee} tone={stats.missingPrice > 0 ? "rose" : "slate"} />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search code, name, grade, HSN"
                className="h-9 pl-9"
                aria-label="Search materials"
              />
            </div>
            <div className="flex items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                <Checkbox checked={showInactive} onCheckedChange={(value) => setShowInactive(value === true)} />
                Show inactive
              </label>
              <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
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

          {loading && materials.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading materials...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Layers}
                title={materials.length === 0 ? "No materials yet" : "No materials match your search"}
                description={
                  materials.length === 0
                    ? canChangePrice
                      ? "Add the materials you trade in, along with their unit, GST rate and opening prices."
                      : "Materials added by the owner will appear here."
                    : "Try another code, name, grade or HSN code."
                }
                action={
                  canChangePrice && materials.length === 0 ? (
                    <Button type="button" variant="accent" onClick={openCreate}>
                      <Plus className="h-4 w-4" /> Add material
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1080px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Material</TableHead>
                  <TableHead>HSN / Unit</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
                  <TableHead className="text-right">Min stock</TableHead>
                  {canSeeCost ? <TableHead className="text-right">Purchase price</TableHead> : null}
                  <TableHead className="text-right">Selling price</TableHead>
                  <TableHead>Effective / scheduled</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((material) => {
                  const low = material.isActive && material.stockTotal <= material.minimumStock;
                  return (
                    <TableRow key={material.id}>
                      <TableCell className="max-w-[230px] whitespace-normal">
                        <p className="text-[13px] font-bold text-slate-900">{material.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {material.code}
                          {material.grade ? ` · ${material.grade}` : ""}
                        </p>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        <p>{material.hsnCode ?? "No HSN"}</p>
                        <p className="font-semibold text-slate-500">{material.unit}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-slate-700">{material.gstRate}%</TableCell>
                      <TableCell className={cn("text-right font-semibold tabular-nums", low ? "text-rose-600" : "text-slate-800")}>
                        {formatQty(material.stockTotal)}
                        <p className="text-[10px] font-medium text-slate-400">{material.unit}</p>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-slate-500">{formatQty(material.minimumStock)}</TableCell>
                      {canSeeCost ? (
                        <TableCell className="text-right tabular-nums text-slate-600">
                          {material.purchasePrice !== null ? formatMoney(material.purchasePrice) : "—"}
                        </TableCell>
                      ) : null}
                      <TableCell className="text-right">
                        <p className="font-bold tabular-nums text-slate-900">
                          {material.sellingPrice !== null ? formatMoney(material.sellingPrice) : "Not set"}
                        </p>
                        {material.priceEffectiveFrom ? (
                          <p className="text-[10px] text-slate-400">w.e.f. {formatDateInput(material.priceEffectiveFrom)}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-[190px] whitespace-normal text-xs">
                        {material.scheduledChange ? (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
                            <p className="font-bold">Scheduled {formatDateInput(material.scheduledChange.effectiveFrom)}</p>
                            <p className="mt-0.5 text-[11px]">
                              Sell {formatMoney(material.scheduledChange.sellingPrice)}
                              {canSeeCost && material.scheduledChange.purchasePrice !== null
                                ? ` · Buy ${formatMoney(material.scheduledChange.purchasePrice)}`
                                : ""}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No pending change</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={material.isActive ? (low ? "warning" : "success") : "muted"}>
                          {material.isActive ? (low ? "Low stock" : "Active") : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          {canChangePrice ? (
                            <>
                              <Button type="button" size="sm" variant="accent" onClick={() => openPrice(material)}>
                                <IndianRupee className="h-3.5 w-3.5" /> Price
                              </Button>
                              <Button type="button" size="sm" variant="outline" onClick={() => openEdit(material)} aria-label={`Edit ${material.name}`}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          ) : null}
                          {canSeeCost ? (
                            <Button type="button" size="sm" variant="ghost" onClick={() => void loadHistory(material)} aria-label={`Price history for ${material.name}`}>
                              <History className="h-3.5 w-3.5" /> History
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {filtered.length === 0 && !loading ? <TableEmpty colSpan={10}>No materials found.</TableEmpty> : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Prices are effective-dated. Updating the price with today&apos;s date replaces the current price; a future date schedules the change.
        {!canSeeCost ? " Purchase prices and price history are hidden for your account." : ""}
      </p>

      {/* Material add/edit dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit material" : "Add material"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Update material master details. Use the Price action to change purchase or selling prices with an effective date."
                : "Define the material master. Opening prices are optional but required before the material can be billed."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{formError}</div> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="material-code">Material code *</Label>
                <Input id="material-code" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })} maxLength={60} placeholder="e.g. CU-BAR-01" className="uppercase" autoFocus required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-name">Material name *</Label>
                <Input id="material-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={200} placeholder="e.g. Copper Ingot" required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-grade">Grade / specification</Label>
                <Input id="material-grade" value={form.grade} onChange={(event) => setForm({ ...form, grade: event.target.value })} maxLength={120} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-hsn">HSN / ACS code</Label>
                <Input id="material-hsn" value={form.hsnCode} onChange={(event) => setForm({ ...form, hsnCode: event.target.value })} maxLength={20} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-unit">Unit *</Label>
                <Select id="material-unit" value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}>
                  {unitOptions.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-gst">Default GST rate *</Label>
                <Select id="material-gst" value={form.gstRate} onChange={(event) => setForm({ ...form, gstRate: event.target.value })}>
                  {gstOptions.map((rate) => <option key={rate} value={String(rate)}>{rate}%</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="material-min">Minimum stock level</Label>
                <Input id="material-min" type="number" min="0" step="0.001" value={form.minimumStock} onChange={(event) => setForm({ ...form, minimumStock: event.target.value })} />
              </div>
            </div>

            {!editing ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Opening price (optional)</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Enter both prices to make the material billable immediately. The opening price can be effective today or a future date.
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="opening-purchase">Purchase price (₹)</Label>
                    <Input id="opening-purchase" type="number" min="0" step="0.01" value={form.initialPurchasePrice} onChange={(event) => setForm({ ...form, initialPurchasePrice: event.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="opening-selling">Selling price (₹)</Label>
                    <Input id="opening-selling" type="number" min="0" step="0.01" value={form.initialSellingPrice} onChange={(event) => setForm({ ...form, initialSellingPrice: event.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="opening-date">Effective from</Label>
                    <Input id="opening-date" type="date" value={form.initialEffectiveFrom} onChange={(event) => setForm({ ...form, initialEffectiveFrom: event.target.value })} />
                  </div>
                </div>
              </div>
            ) : null}

            {editing ? (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700">
                <Checkbox checked={form.isActive} onCheckedChange={(value) => setForm({ ...form, isActive: value === true })} />
                Material is active (inactive materials cannot be added to new bills)
              </label>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Add material"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Price update dialog */}
      <Dialog open={priceMaterial !== null} onOpenChange={(open) => { if (!open && !priceSaving) setPriceMaterial(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update material price</DialogTitle>
            <DialogDescription>
              {priceMaterial ? `${priceMaterial.name} · ${priceMaterial.code}` : ""}
            </DialogDescription>
          </DialogHeader>
          {priceMaterial ? (
            <form onSubmit={handlePriceSubmit} className="space-y-4" noValidate>
              {priceError ? <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{priceError}</div> : null}
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3.5 text-xs">
                <div>
                  <p className="font-bold uppercase tracking-wide text-slate-400">Current purchase</p>
                  <p className="mt-1 text-sm font-bold tabular-nums text-slate-800">
                    {priceMaterial.purchasePrice !== null ? formatMoney(priceMaterial.purchasePrice) : "—"}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wide text-slate-400">Current selling</p>
                  <p className="mt-1 text-sm font-bold tabular-nums text-slate-800">
                    {priceMaterial.sellingPrice !== null ? formatMoney(priceMaterial.sellingPrice) : "—"}
                  </p>
                </div>
                {priceMaterial.scheduledChange ? (
                  <div className="col-span-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-amber-900">
                    A change is already scheduled for {formatDateInput(priceMaterial.scheduledChange.effectiveFrom)} at{" "}
                    {formatMoney(priceMaterial.scheduledChange.sellingPrice)} selling
                    {priceMaterial.scheduledChange.purchasePrice !== null
                      ? ` / ${formatMoney(priceMaterial.scheduledChange.purchasePrice)} purchase`
                      : ""}
                    . Pick a date on or after it; the same date revises that scheduled price.
                  </div>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="price-purchase">New purchase price (₹) *</Label>
                  <Input id="price-purchase" type="number" min="0" step="0.01" value={priceForm.purchasePrice} onChange={(event) => setPriceForm({ ...priceForm, purchasePrice: event.target.value })} autoFocus required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="price-selling">New selling price (₹) *</Label>
                  <Input id="price-selling" type="number" min="0" step="0.01" value={priceForm.sellingPrice} onChange={(event) => setPriceForm({ ...priceForm, sellingPrice: event.target.value })} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="price-date">Effective from *</Label>
                  <Input
                    id="price-date"
                    type="date"
                    value={priceForm.effectiveFrom}
                    min={todayDate()}
                    onChange={(event) => setPriceForm({ ...priceForm, effectiveFrom: event.target.value })}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="price-reason">Reason / note</Label>
                  <Input id="price-reason" value={priceForm.reason} onChange={(event) => setPriceForm({ ...priceForm, reason: event.target.value })} maxLength={500} placeholder="e.g. Supplier revision" />
                </div>
              </div>
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-relaxed text-sky-900">
                {priceForm.effectiveFrom > todayDate()
                  ? "This date is in the future, so the change will be scheduled. Bills dated before it continue using the old price."
                  : "This change takes effect today. Finalized invoices are never changed; only future billing and drafts use the new price."}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setPriceMaterial(null)} disabled={priceSaving}>Cancel</Button>
                <Button type="submit" variant="accent" disabled={priceSaving}>
                  {priceSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {priceForm.effectiveFrom > todayDate() ? "Schedule price" : "Update price"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* History dialog */}
      <Dialog open={historyMaterial !== null} onOpenChange={(open) => { if (!open) setHistoryMaterial(null); }}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Price history</DialogTitle>
            <DialogDescription>{historyMaterial ? `${historyMaterial.name} · ${historyMaterial.code}` : ""}</DialogDescription>
          </DialogHeader>
          {historyLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading price history...
            </div>
          ) : historyError ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{historyError}</div>
          ) : history.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">No price changes recorded yet.</p>
          ) : (
            <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200">
              <Table className="min-w-[760px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Effective from</TableHead>
                    <TableHead className="text-right">Purchase (old → new)</TableHead>
                    <TableHead className="text-right">Selling (old → new)</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Changed by</TableHead>
                    <TableHead>Recorded</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="whitespace-nowrap font-semibold text-slate-800">{formatDate(row.effectiveFrom)}</TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <span className="text-slate-400">{row.oldPurchasePrice !== null ? formatNumber(row.oldPurchasePrice) : "—"}</span>
                        <span className="mx-1.5 text-slate-300">→</span>
                        <span className="font-bold text-slate-800">{formatMoney(row.newPurchasePrice)}</span>
                      </TableCell>
                      <TableCell className="text-right text-xs tabular-nums">
                        <span className="text-slate-400">{row.oldSellingPrice !== null ? formatNumber(row.oldSellingPrice) : "—"}</span>
                        <span className="mx-1.5 text-slate-300">→</span>
                        <span className="font-bold text-slate-800">{formatMoney(row.newSellingPrice)}</span>
                      </TableCell>
                      <TableCell className="max-w-[160px] whitespace-normal text-xs text-slate-600">{row.reason ?? "—"}</TableCell>
                      <TableCell className="text-xs text-slate-600">{row.changedByName}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(row.changedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
