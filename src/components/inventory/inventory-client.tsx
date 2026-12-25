"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Download,
  History,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { StockMovementDTO, StockRowDTO, WarehouseDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatDateInput, formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

const MOVEMENT_LABELS: Record<string, string> = {
  OPENING: "Opening stock",
  PURCHASE_IN: "Purchase inward",
  PURCHASE_RETURN: "Purchase return",
  SALE_OUT: "Sale outward",
  SALE_RETURN: "Sale return",
  ADJUSTMENT_IN: "Adjustment (+)",
  ADJUSTMENT_OUT: "Adjustment (−)",
};

const MOVEMENT_VARIANTS: Record<string, BadgeProps["variant"]> = {
  OPENING: "navy",
  PURCHASE_IN: "success",
  PURCHASE_RETURN: "warning",
  SALE_OUT: "info",
  SALE_RETURN: "accent",
  ADJUSTMENT_IN: "success",
  ADJUSTMENT_OUT: "destructive",
};

export function InventoryClient({
  canAdjust,
  canManageWarehouses,
}: {
  canAdjust: boolean;
  canManageWarehouses: boolean;
}) {
  const [stock, setStock] = useState<StockRowDTO[]>([]);
  const [movements, setMovements] = useState<StockMovementDTO[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [movementSearch, setMovementSearch] = useState("");

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustMaterialId, setAdjustMaterialId] = useState("");
  const [adjustWarehouseId, setAdjustWarehouseId] = useState("");
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [inventoryData, warehouseData] = await Promise.all([
        apiRequest<{ stock: StockRowDTO[]; movements: StockMovementDTO[] }>("/api/inventory"),
        apiRequest<{ warehouses: WarehouseDTO[] }>("/api/warehouses"),
      ]);
      setStock(inventoryData.stock);
      setMovements(inventoryData.movements);
      setWarehouses(warehouseData.warehouses);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeWarehouses = useMemo(() => warehouses.filter((warehouse) => warehouse.isActive), [warehouses]);

  const filteredStock = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return stock.filter((row) => {
      if (lowOnly && !row.isLowStock) return false;
      if (!needle) return true;
      return (
        row.name.toLowerCase().includes(needle) ||
        row.code.toLowerCase().includes(needle) ||
        (row.grade ?? "").toLowerCase().includes(needle)
      );
    });
  }, [stock, search, lowOnly]);

  const filteredMovements = useMemo(() => {
    const needle = movementSearch.trim().toLowerCase();
    if (!needle) return movements;
    return movements.filter((m) => {
      return (
        m.materialName.toLowerCase().includes(needle) ||
        m.materialCode.toLowerCase().includes(needle) ||
        m.warehouseName.toLowerCase().includes(needle) ||
        (MOVEMENT_LABELS[m.movementType] ?? m.movementType).toLowerCase().includes(needle) ||
        (m.referenceNo ?? "").toLowerCase().includes(needle) ||
        (m.notes ?? "").toLowerCase().includes(needle) ||
        m.createdByName.toLowerCase().includes(needle)
      );
    });
  }, [movements, movementSearch]);

  const stats = useMemo(() => {
    const active = stock.filter((row) => row.isActive);
    const low = active.filter((row) => row.isLowStock);
    const withStock = active.filter((row) => row.totalAvailable > 0);
    const quantityTotal = active.reduce((sum, row) => sum + row.totalAvailable, 0);
    return {
      active: active.length,
      low: low.length,
      withStock: withStock.length,
      quantityTotal,
      warehouses: activeWarehouses.length,
    };
  }, [stock, activeWarehouses]);

  const hasMovementCosts = useMemo(() => movements.some((movement) => movement.unitCost !== null), [movements]);

  const adjustMaterial = useMemo(
    () => stock.find((row) => row.materialId === adjustMaterialId) ?? null,
    [stock, adjustMaterialId],
  );
  const currentWarehouseQty = useMemo(() => {
    if (!adjustMaterial) return 0;
    return adjustMaterial.warehouses.find((w) => w.warehouseId === adjustWarehouseId)?.available ?? 0;
  }, [adjustMaterial, adjustWarehouseId]);
  const parsedDelta = Number(adjustQty);
  const projectedQty =
    adjustQty.trim() !== "" && Number.isFinite(parsedDelta) ? currentWarehouseQty + parsedDelta : currentWarehouseQty;
  const projectedNegative = projectedQty < -1e-9;

  function openAdjust(row?: StockRowDTO) {
    if (!canAdjust) return;
    const initialMaterialId = row?.materialId ?? stock.find((r) => r.isActive)?.materialId ?? stock[0]?.materialId ?? "";
    const defaultWarehouse =
      activeWarehouses.find((w) => w.isDefault) ?? activeWarehouses[0] ?? warehouses[0];
    setAdjustMaterialId(initialMaterialId);
    setAdjustWarehouseId(defaultWarehouse?.id ?? "");
    setAdjustQty("");
    setAdjustReason("");
    setAdjustError(null);
    setAdjustOpen(true);
  }

  async function handleAdjust(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (adjustSaving) return;
    setAdjustError(null);
    if (!adjustMaterialId) return setAdjustError("Select a material.");
    if (!adjustWarehouseId) return setAdjustError("Select a warehouse.");
    const delta = Number(adjustQty);
    if (adjustQty.trim() === "" || !Number.isFinite(delta) || delta === 0) {
      return setAdjustError("Enter a non-zero adjustment quantity. Use a negative number to reduce stock.");
    }
    if (projectedNegative) {
      return setAdjustError(
        `This would make stock negative. Only ${formatQty(currentWarehouseQty)} is available in the selected warehouse.`,
      );
    }
    if (adjustReason.trim().length < 3) return setAdjustError("Enter a reason (at least 3 characters).");
    setAdjustSaving(true);
    try {
      await apiRequest("/api/inventory/adjust", {
        method: "POST",
        body: {
          materialId: adjustMaterialId,
          warehouseId: adjustWarehouseId,
          quantityDelta: delta,
          reason: adjustReason.trim(),
        },
      });
      toast.success("Stock adjusted and movement recorded.");
      setAdjustOpen(false);
      await load();
    } catch (err) {
      setAdjustError(errorMessage(err));
    } finally {
      setAdjustSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Inventory & Stock"
        description="Warehouse-wise availability, low-stock alerts, physical adjustments and the complete stock movement register."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/api/reports/export?type=stock&format=xlsx">
                <Download className="h-4 w-4" /> Export stock
              </a>
            </Button>
            {canManageWarehouses ? (
              <Button asChild variant="outline">
                <Link href="/settings#warehouses">
                  <Settings2 className="h-4 w-4" /> Manage warehouses
                </Link>
              </Button>
            ) : null}
            {canAdjust ? (
              <Button type="button" variant="accent" onClick={() => openAdjust()}>
                <SlidersHorizontal className="h-4 w-4" /> Adjust stock
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Materials tracked" value={String(stats.active)} hint={`${stats.withStock} with stock on hand`} icon={Boxes} tone="navy" />
        <KpiCard label="Low stock alerts" value={String(stats.low)} hint="At or below minimum stock level" icon={AlertTriangle} tone={stats.low > 0 ? "rose" : "emerald"} />
        <KpiCard label="Warehouses" value={String(stats.warehouses)} hint="Active stocking locations" icon={WarehouseIcon} tone="amber" />
        <KpiCard label="Movements shown" value={String(filteredMovements.length)} hint="Latest stock in/out entries" icon={History} tone="slate" />
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>Retry</Button>
        </div>
      ) : null}

      {!canAdjust ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-900">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
          <span>You have read-only access to inventory. Stock adjustments require the &ldquo;Adjust inventory&rdquo; permission.</span>
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Stock on hand</CardTitle>
            <CardDescription>Warehouse-wise balance for every material. Stock is deducted only when an invoice is finalized.</CardDescription>
          </div>
          <Badge variant="outline">{filteredStock.length} of {stock.length} materials</Badge>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          <div className="flex flex-col gap-3 border-y border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search material, code, grade"
                className="h-9 pl-9"
                aria-label="Search stock"
              />
            </div>
            <div className="flex items-center gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                <Checkbox checked={lowOnly} onCheckedChange={(value) => setLowOnly(value === true)} />
                Low stock only
              </label>
              <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
              </Button>
            </div>
          </div>

          {loading && stock.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading inventory...
            </div>
          ) : filteredStock.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Boxes}
                title={stock.length === 0 ? "No materials to track yet" : "No stock rows match your filters"}
                description={
                  stock.length === 0
                    ? "Add materials and set opening stock through purchases or adjustments, and stock balances will appear here."
                    : "Clear the search or the low-stock filter to see all materials."
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1040px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Material</TableHead>
                  <TableHead>Warehouse availability</TableHead>
                  <TableHead className="text-right">Total available</TableHead>
                  <TableHead className="text-right">Minimum</TableHead>
                  <TableHead>Status</TableHead>
                  {canAdjust ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredStock.map((row) => (
                  <TableRow key={row.materialId}>
                    <TableCell className="min-w-[200px] whitespace-normal">
                      <p className="text-[13px] font-bold text-slate-900">{row.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {row.code}
                        {row.grade ? ` · ${row.grade}` : ""} · {row.unit}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {row.warehouses
                          .filter((w) => w.available !== 0 || w.available === 0)
                          .map((w) => (
                            <span
                              key={w.warehouseId}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]",
                                w.available > 0
                                  ? "border-slate-200 bg-white text-slate-700"
                                  : "border-slate-100 bg-slate-50 text-slate-400",
                              )}
                            >
                              <span className="max-w-[130px] truncate font-semibold">{w.warehouseName}</span>
                              <span className="tabular-nums">{formatQty(w.available)}</span>
                            </span>
                          ))}
                      </div>
                    </TableCell>
                    <TableCell className={cn("text-right font-bold tabular-nums", row.isLowStock ? "text-rose-600" : "text-slate-900")}>
                      {formatQty(row.totalAvailable)} <span className="text-[11px] font-medium text-slate-400">{row.unit}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-500">{formatQty(row.minimumStock)}</TableCell>
                    <TableCell>
                      {!row.isActive ? (
                        <Badge variant="muted">Inactive</Badge>
                      ) : row.isLowStock ? (
                        <Badge variant="destructive">Low stock</Badge>
                      ) : (
                        <Badge variant="success">In stock</Badge>
                      )}
                    </TableCell>
                    {canAdjust ? (
                      <TableCell className="text-right">
                        {row.isActive ? (
                          <Button type="button" size="sm" variant="outline" onClick={() => openAdjust(row)}>
                            <SlidersHorizontal className="h-3.5 w-3.5" /> Adjust
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle>Stock movement register</CardTitle>
            <CardDescription>Every inward, outward and adjustment entry with its source document and user.</CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={movementSearch}
              onChange={(event) => setMovementSearch(event.target.value)}
              placeholder="Search movements"
              className="h-9 pl-9"
              aria-label="Search stock movements"
            />
          </div>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {loading && movements.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading movements...
            </div>
          ) : filteredMovements.length === 0 ? (
            <div className="px-5 pb-6">
              <EmptyState
                icon={History}
                title="No stock movements yet"
                description="Stock movements appear here when purchases are recorded, invoices are finalized or adjustments are posted."
                className="py-10"
              />
            </div>
          ) : (
            <Table className="min-w-[980px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Material</TableHead>
                  <TableHead>Warehouse</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  {hasMovementCosts ? <TableHead className="text-right">Unit cost</TableHead> : null}
                  <TableHead>Reference</TableHead>
                  <TableHead>By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMovements.map((movement) => {
                  const positive = movement.quantity > 0;
                  return (
                    <TableRow key={movement.id}>
                      <TableCell className="whitespace-nowrap text-xs text-slate-500">{formatDateTime(movement.createdAt)}</TableCell>
                      <TableCell>
                        <p className="text-[13px] font-semibold text-slate-800">{movement.materialName}</p>
                        <p className="text-[11px] text-slate-400">{movement.materialCode}</p>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600">{movement.warehouseName}</TableCell>
                      <TableCell>
                        <Badge variant={MOVEMENT_VARIANTS[movement.movementType] ?? "muted"}>
                          {positive ? <ArrowDownToLine className="h-3 w-3" /> : <ArrowUpFromLine className="h-3 w-3" />}
                          {MOVEMENT_LABELS[movement.movementType] ?? movement.movementType}
                        </Badge>
                      </TableCell>
                      <TableCell className={cn("whitespace-nowrap text-right font-bold tabular-nums", positive ? "text-emerald-700" : "text-rose-600")}>
                        {positive ? "+" : ""}
                        {formatQty(movement.quantity)} <span className="text-[11px] font-medium text-slate-400">{movement.unit}</span>
                      </TableCell>
                      {hasMovementCosts ? (
                        <TableCell className="text-right tabular-nums text-slate-600">
                          {movement.unitCost !== null ? formatMoney(movement.unitCost) : "—"}
                        </TableCell>
                      ) : null}
                      <TableCell className="max-w-[220px] whitespace-normal text-xs text-slate-600">
                        {movement.referenceNo ? <p className="font-semibold text-slate-800">{movement.referenceNo}</p> : null}
                        <p className={cn(movement.referenceNo ? "text-[11px] text-slate-500" : "text-slate-400")}>
                          {movement.notes ?? (movement.referenceNo ? "" : "—")}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">{movement.createdByName}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Stock adjustment dialog */}
      <Dialog open={adjustOpen} onOpenChange={(open) => { if (!adjustSaving) setAdjustOpen(open); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust stock</DialogTitle>
            <DialogDescription>
              Post a physical count correction or write-off. A positive quantity adds stock; a negative quantity reduces it. Every adjustment is audited.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAdjust} className="space-y-4" noValidate>
            {adjustError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{adjustError}</div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="adjust-material">Material *</Label>
              <Select
                id="adjust-material"
                value={adjustMaterialId}
                onChange={(event) => setAdjustMaterialId(event.target.value)}
                disabled={adjustSaving}
              >
                <option value="">Select material</option>
                {stock.map((row) => (
                  <option key={row.materialId} value={row.materialId} disabled={!row.isActive}>
                    {row.name}
                    {row.grade ? ` (${row.grade})` : ""} · {row.code} · {row.unit}
                    {!row.isActive ? " · inactive" : ""}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adjust-warehouse">Warehouse *</Label>
              <Select
                id="adjust-warehouse"
                value={adjustWarehouseId}
                onChange={(event) => setAdjustWarehouseId(event.target.value)}
                disabled={adjustSaving || activeWarehouses.length === 0}
              >
                <option value="">Select warehouse</option>
                {activeWarehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                    {warehouse.isDefault ? " (default)" : ""}
                    {warehouse.location ? ` · ${warehouse.location}` : ""}
                  </option>
                ))}
              </Select>
            </div>
            {adjustMaterial ? (
              <div className="grid gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs sm:grid-cols-3">
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">Current stock</p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-800">{formatQty(currentWarehouseQty)} {adjustMaterial.unit}</p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">Adjustment</p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-800">
                    {adjustQty.trim() !== "" && Number.isFinite(parsedDelta) ? `${parsedDelta > 0 ? "+" : ""}${formatQty(parsedDelta)}` : "—"}{" "}
                    {adjustMaterial.unit}
                  </p>
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wider text-slate-400">After adjustment</p>
                  <p className={cn("mt-0.5 text-sm font-bold tabular-nums", projectedNegative ? "text-rose-600" : "text-emerald-700")}>
                    {formatQty(projectedQty)} {adjustMaterial.unit}
                  </p>
                </div>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="adjust-qty">Quantity change *</Label>
              <Input
                id="adjust-qty"
                type="number"
                step="0.001"
                value={adjustQty}
                onChange={(event) => setAdjustQty(event.target.value)}
                placeholder="e.g. 25 to add, -3.5 to reduce"
                disabled={adjustSaving}
                autoFocus
              />
              <p className="text-[11px] text-slate-500">Use a negative value to reduce stock. Stock cannot go below zero.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adjust-reason">Reason *</Label>
              <Textarea
                id="adjust-reason"
                value={adjustReason}
                onChange={(event) => setAdjustReason(event.target.value)}
                placeholder="e.g. Physical stock count variance / damage write-off"
                maxLength={300}
                disabled={adjustSaving}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdjustOpen(false)} disabled={adjustSaving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={adjustSaving || activeWarehouses.length === 0}>
                {adjustSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <SlidersHorizontal className="h-4 w-4" />}
                Post adjustment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Opening stock is recorded when materials are created with an opening quantity, through purchases, or via adjustments.{" "}
        {hasMovementCosts ? "Unit costs are shown because your account can view cost prices." : "Unit costs are hidden for your account."}
      </p>
    </div>
  );
}
