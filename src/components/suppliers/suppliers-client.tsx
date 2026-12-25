"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Plus, RefreshCw, Search, Truck, UserPlus, Wallet } from "lucide-react";
import { toast } from "sonner";
import type { SupplierDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatMoney } from "@/lib/format";
import { INDIAN_STATES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type SupplierForm = {
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  gstin: string;
  address: string;
  state: string;
  stateCode: string;
  isActive: boolean;
};

const EMPTY_FORM: SupplierForm = {
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  gstin: "",
  address: "",
  state: "",
  stateCode: "",
  isActive: true,
};

function formFromSupplier(supplier: SupplierDTO): SupplierForm {
  return {
    name: supplier.name,
    contactPerson: supplier.contactPerson ?? "",
    phone: supplier.phone ?? "",
    email: supplier.email ?? "",
    gstin: supplier.gstin ?? "",
    address: supplier.address ?? "",
    state: supplier.state ?? "",
    stateCode: supplier.stateCode ?? "",
    isActive: supplier.isActive,
  };
}

export function SuppliersClient({
  canManage,
  canRecordPayment,
  canManagePurchases,
}: {
  canManage: boolean;
  canRecordPayment: boolean;
  canManagePurchases: boolean;
}) {
  const [suppliers, setSuppliers] = useState<SupplierDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierDTO | null>(null);
  const [form, setForm] = useState<SupplierForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ suppliers: SupplierDTO[] }>("/api/suppliers?includeInactive=1");
      setSuppliers(data.suppliers);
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
    return suppliers.filter((supplier) => {
      if (!showInactive && !supplier.isActive) return false;
      if (!needle) return true;
      return (
        supplier.name.toLowerCase().includes(needle) ||
        (supplier.contactPerson ?? "").toLowerCase().includes(needle) ||
        (supplier.phone ?? "").toLowerCase().includes(needle) ||
        (supplier.gstin ?? "").toLowerCase().includes(needle)
      );
    });
  }, [suppliers, search, showInactive]);

  const stats = useMemo(() => {
    const active = suppliers.filter((supplier) => supplier.isActive);
    return {
      active: active.length,
      purchases: active.reduce((sum, supplier) => sum + (supplier.totalPurchases ?? 0), 0),
      paid: active.reduce((sum, supplier) => sum + (supplier.totalPaid ?? 0), 0),
    };
  }, [suppliers]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(supplier: SupplierDTO) {
    if (!canManage) return;
    setEditing(supplier);
    setForm(formFromSupplier(supplier));
    setFormError(null);
    setFormOpen(true);
  }

  const stateOptions = useMemo(() => {
    const names = INDIAN_STATES.map((entry) => entry.name);
    if (form.state && !names.includes(form.state)) return [form.state, ...names];
    return names;
  }, [form.state]);

  function setState(name: string) {
    const match = INDIAN_STATES.find((entry) => entry.name === name);
    setForm((previous) => ({ ...previous, state: name, stateCode: match?.code ?? previous.stateCode }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!form.name.trim()) {
      setFormError("Supplier name is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        gstin: form.gstin.trim(),
        address: form.address,
        state: form.state.trim(),
        stateCode: form.stateCode.trim(),
        isActive: form.isActive,
      };
      if (editing) {
        await apiRequest(`/api/suppliers/${editing.id}`, { method: "PUT", body: payload });
        toast.success("Supplier updated.");
      } else {
        await apiRequest("/api/suppliers", { method: "POST", body: payload });
        toast.success("Supplier added.");
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Master data"
        title="Suppliers"
        description="Purchase parties, GST details and payment history. Supplier state decides IGST vs CGST/SGST on purchases."
        actions={
          canManage ? (
            <Button type="button" variant="accent" onClick={openCreate}>
              <UserPlus className="h-4 w-4" /> Add supplier
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Active suppliers" value={String(stats.active)} hint={`${suppliers.length} total supplier records`} icon={Truck} tone="navy" />
        <KpiCard label="Total purchases" value={formatMoney(stats.purchases)} hint="Recorded purchases incl. GST" icon={Truck} tone="amber" />
        <KpiCard label="Paid to suppliers" value={formatMoney(stats.paid)} hint="Supplier payments recorded" icon={Wallet} tone="emerald" />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search supplier, contact, GSTIN"
                className="h-9 pl-9"
                aria-label="Search suppliers"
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

          {loading && suppliers.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading suppliers...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Truck}
                title={suppliers.length === 0 ? "No suppliers yet" : "No suppliers match your search"}
                description={
                  suppliers.length === 0
                    ? canManage
                      ? "Add the businesses you buy material from so purchases and supplier payments can be recorded."
                      : "Suppliers added by the team will appear here."
                    : "Try another name, contact or GSTIN."
                }
                action={
                  canManage && suppliers.length === 0 ? (
                    <Button type="button" variant="accent" onClick={openCreate}>
                      <Plus className="h-4 w-4" /> Add supplier
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[900px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>GSTIN / State</TableHead>
                  <TableHead className="text-right">Purchases</TableHead>
                  <TableHead className="text-right">Purchase value</TableHead>
                  <TableHead className="text-right">Paid</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((supplier) => (
                  <TableRow key={supplier.id}>
                    <TableCell>
                      <p className="font-semibold text-slate-900">{supplier.name}</p>
                      <p className="text-xs text-slate-500">{supplier.contactPerson ?? "—"}</p>
                    </TableCell>
                    <TableCell className="text-xs text-slate-600">
                      <p>{supplier.phone ?? "—"}</p>
                      <p className="text-slate-400">{supplier.email ?? ""}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-700">{supplier.gstin ?? "Unregistered"}</p>
                      <p className="text-slate-500">{supplier.state ?? "—"}{supplier.stateCode ? ` (${supplier.stateCode})` : ""}</p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-600">{supplier.purchaseCount ?? 0}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums text-slate-800">{formatMoney(supplier.totalPurchases ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700">{formatMoney(supplier.totalPaid ?? 0)}</TableCell>
                    <TableCell><Badge variant={supplier.isActive ? "success" : "muted"}>{supplier.isActive ? "Active" : "Inactive"}</Badge></TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1.5">
                        {canRecordPayment && supplier.isActive ? (
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/payments?partyType=SUPPLIER&supplierId=${supplier.id}&pay=true`}>
                              <Wallet className="h-3.5 w-3.5" /> Pay
                            </Link>
                          </Button>
                        ) : null}
                        {canManagePurchases && supplier.isActive ? (
                          <Button asChild size="sm" variant="ghost">
                            <Link href={`/purchases?supplierId=${supplier.id}`}>Purchase</Link>
                          </Button>
                        ) : null}
                        {canManage ? (
                          <Button type="button" size="sm" variant="ghost" onClick={() => openEdit(supplier)} aria-label={`Edit ${supplier.name}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit supplier" : "Add supplier"}</DialogTitle>
            <DialogDescription>
              Supplier GSTIN and state are used when recording purchases and their input tax split.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{formError}</div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="supplier-name">Supplier name *</Label>
                <Input id="supplier-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={200} autoFocus required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier-contact">Contact person</Label>
                <Input id="supplier-contact" value={form.contactPerson} onChange={(event) => setForm({ ...form, contactPerson: event.target.value })} maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier-phone">Phone</Label>
                <Input id="supplier-phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={40} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier-email">Email</Label>
                <Input id="supplier-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="supplier-gstin">GSTIN</Label>
                <Input
                  id="supplier-gstin"
                  value={form.gstin}
                  onChange={(event) => setForm({ ...form, gstin: event.target.value.toUpperCase() })}
                  maxLength={15}
                  placeholder="33ABCDE1234F1Z5"
                  className="uppercase"
                />
              </div>
              <div className="grid grid-cols-[1fr_90px] gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="supplier-state">State</Label>
                  <Select id="supplier-state" value={form.state} onChange={(event) => setState(event.target.value)}>
                    <option value="">Select state</option>
                    {stateOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="supplier-state-code">Code</Label>
                  <Input
                    id="supplier-state-code"
                    value={form.stateCode}
                    onChange={(event) => setForm({ ...form, stateCode: event.target.value.replace(/\D/g, "").slice(0, 2) })}
                    placeholder="33"
                    inputMode="numeric"
                    maxLength={2}
                  />
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="supplier-address">Address</Label>
                <Textarea id="supplier-address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} maxLength={1500} />
              </div>
            </div>
            {editing ? (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700">
                <Checkbox checked={form.isActive} onCheckedChange={(value) => setForm({ ...form, isActive: value === true })} />
                Supplier is active (inactive suppliers cannot receive new purchases)
              </label>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Add supplier"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
