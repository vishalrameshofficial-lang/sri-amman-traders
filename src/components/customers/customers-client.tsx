"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BadgeIndianRupee,
  Building2,
  Eye,
  FilePlus2,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CustomerDTO,
  CustomerDetailDTO,
  CustomerPriceDTO,
  MaterialDTO,
  PaymentDTO,
  InvoiceSummaryDTO,
} from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatDateInput, formatMoney } from "@/lib/format";
import { INDIAN_STATES, PAYMENT_METHOD_LABELS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { InvoiceStatusBadge } from "@/components/status-badge";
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
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type CustomerForm = {
  name: string;
  companyName: string;
  phone: string;
  email: string;
  gstin: string;
  billingAddress: string;
  shippingAddress: string;
  state: string;
  stateCode: string;
  creditLimit: string;
  isActive: boolean;
};

const EMPTY_FORM: CustomerForm = {
  name: "",
  companyName: "",
  phone: "",
  email: "",
  gstin: "",
  billingAddress: "",
  shippingAddress: "",
  state: "",
  stateCode: "",
  creditLimit: "0",
  isActive: true,
};

function formFromCustomer(customer: CustomerDTO): CustomerForm {
  return {
    name: customer.name,
    companyName: customer.companyName ?? "",
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    gstin: customer.gstin ?? "",
    billingAddress: customer.billingAddress ?? "",
    shippingAddress: customer.shippingAddress ?? "",
    state: customer.state ?? "",
    stateCode: customer.stateCode ?? "",
    creditLimit: String(customer.creditLimit ?? 0),
    isActive: customer.isActive,
  };
}

function FieldError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return <p className="text-xs font-medium text-rose-600">{children}</p>;
}

export function CustomersClient({
  canManage,
  canChangePrice,
  canRecordPayment,
  canCreateInvoice,
  canViewProfit,
}: {
  canManage: boolean;
  canChangePrice: boolean;
  canRecordPayment: boolean;
  canCreateInvoice: boolean;
  canViewProfit: boolean;
}) {
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerDTO | null>(null);
  const [form, setForm] = useState<CustomerForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetailDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ customers: CustomerDTO[] }>("/api/customers?includeInactive=1");
      setCustomers(data.customers);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const data = await apiRequest<{ detail: CustomerDetailDTO }>(`/api/customers/${id}`);
      setDetail(data.detail);
    } catch (err) {
      setDetailError(errorMessage(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (detailId) {
      setDetail(null);
      void loadDetail(detailId);
    } else {
      setDetail(null);
    }
  }, [detailId, loadDetail]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return customers.filter((customer) => {
      if (!showInactive && !customer.isActive) return false;
      if (!needle) return true;
      return (
        customer.name.toLowerCase().includes(needle) ||
        (customer.companyName ?? "").toLowerCase().includes(needle) ||
        (customer.phone ?? "").toLowerCase().includes(needle) ||
        (customer.gstin ?? "").toLowerCase().includes(needle) ||
        (customer.state ?? "").toLowerCase().includes(needle)
      );
    });
  }, [customers, search, showInactive]);

  const stats = useMemo(() => {
    const active = customers.filter((customer) => customer.isActive);
    return {
      active: active.length,
      outstanding: active.reduce((sum, customer) => sum + (customer.outstanding ?? 0), 0),
      advance: active.reduce((sum, customer) => sum + (customer.advance ?? 0), 0),
      business: active.reduce((sum, customer) => sum + (customer.totalBusiness ?? 0), 0),
    };
  }, [customers]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(customer: CustomerDTO) {
    if (!canManage) return;
    setEditing(customer);
    setForm(formFromCustomer(customer));
    setFormError(null);
    setFormOpen(true);
  }

  function setState(name: string) {
    const match = INDIAN_STATES.find((entry) => entry.name === name);
    setForm((previous) => ({ ...previous, state: name, stateCode: match?.code ?? previous.stateCode }));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!form.name.trim()) {
      setFormError("Customer name is required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        companyName: form.companyName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        gstin: form.gstin.trim(),
        billingAddress: form.billingAddress,
        shippingAddress: form.shippingAddress,
        state: form.state.trim(),
        stateCode: form.stateCode.trim(),
        creditLimit: form.creditLimit === "" ? 0 : Number(form.creditLimit),
        isActive: form.isActive,
      };
      if (editing) {
        await apiRequest(`/api/customers/${editing.id}`, { method: "PUT", body: payload });
        toast.success("Customer updated.");
      } else {
        await apiRequest("/api/customers", { method: "POST", body: payload });
        toast.success("Customer added.");
      }
      setFormOpen(false);
      await load();
      if (detailId) void loadDetail(detailId);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const stateOptions = useMemo(() => {
    const names = INDIAN_STATES.map((entry) => entry.name);
    if (form.state && !names.includes(form.state)) return [form.state, ...names];
    return names;
  }, [form.state]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Master data"
        title="Customers"
        description="Customer accounts, GST details, credit limits, agreed customer prices and collection history."
        actions={
          canManage ? (
            <Button type="button" variant="accent" onClick={openCreate}>
              <UserPlus className="h-4 w-4" /> Add customer
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active customers" value={String(stats.active)} hint={`${customers.length} total accounts`} icon={Users} tone="navy" />
        <KpiCard label="Outstanding receivables" value={formatMoney(stats.outstanding)} hint="Unpaid balance across active customers" icon={BadgeIndianRupee} tone="rose" />
        <KpiCard label="Customer advances" value={formatMoney(stats.advance)} hint="Unallocated receipts held on account" icon={Wallet} tone="emerald" />
        <KpiCard label="Total business" value={formatMoney(stats.business)} hint="Active invoices incl. GST" icon={Building2} tone="amber" />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, company, phone, GSTIN"
                className="h-9 pl-9"
                aria-label="Search customers"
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

          {loading && customers.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading customers...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Users}
                title={customers.length === 0 ? "No customers yet" : "No customers match your search"}
                description={
                  customers.length === 0
                    ? canManage
                      ? "Add your first customer to start creating GST invoices."
                      : "Customers added by the team will appear here."
                    : "Try a different name, phone number or GSTIN."
                }
                action={
                  canManage && customers.length === 0 ? (
                    <Button type="button" variant="accent" onClick={openCreate}>
                      <Plus className="h-4 w-4" /> Add customer
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[980px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Contact</TableHead>
                  <TableHead>GSTIN / State</TableHead>
                  <TableHead className="text-right">Credit limit</TableHead>
                  <TableHead className="text-right">Outstanding</TableHead>
                  <TableHead className="text-right">Advance</TableHead>
                  <TableHead className="text-right">Business</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((customer) => (
                  <TableRow key={customer.id}>
                    <TableCell className="max-w-[230px]">
                      <p className="truncate font-semibold text-slate-900">{customer.name}</p>
                      <p className="truncate text-xs text-slate-500">{customer.companyName ?? "—"}</p>
                    </TableCell>
                    <TableCell className="max-w-[180px] text-xs text-slate-600">
                      <p className="truncate">{customer.phone ?? "—"}</p>
                      <p className="truncate text-slate-400">{customer.email ?? ""}</p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-slate-700">{customer.gstin ?? "Unregistered"}</p>
                      <p className="text-slate-500">
                        {customer.state ?? "—"}
                        {customer.stateCode ? ` (${customer.stateCode})` : ""}
                      </p>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-slate-600">
                      {customer.creditLimit > 0 ? formatMoney(customer.creditLimit) : "Not enforced"}
                    </TableCell>
                    <TableCell className={cn("text-right font-semibold tabular-nums", (customer.outstanding ?? 0) > 0 ? "text-rose-600" : "text-slate-500")}>
                      {formatMoney(customer.outstanding ?? 0)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-700">{formatMoney(customer.advance ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums text-slate-700">{formatMoney(customer.totalBusiness ?? 0)}</TableCell>
                    <TableCell>
                      <Badge variant={customer.isActive ? "success" : "muted"}>{customer.isActive ? "Active" : "Inactive"}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1.5">
                        <Button type="button" size="sm" variant="outline" onClick={() => setDetailId(customer.id)}>
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                        {canManage ? (
                          <Button type="button" size="sm" variant="ghost" onClick={() => openEdit(customer)} aria-label={`Edit ${customer.name}`}>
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

      {/* Add / edit customer dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit customer" : "Add customer"}</DialogTitle>
            <DialogDescription>
              GSTIN and state determine whether CGST + SGST or IGST applies on invoices. Credit limit of 0 means not enforced.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">{formError}</div>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="customer-name">Customer name *</Label>
                <Input id="customer-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={200} autoFocus required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-company">Company / trade name</Label>
                <Input id="customer-company" value={form.companyName} onChange={(event) => setForm({ ...form, companyName: event.target.value })} maxLength={200} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-phone">Phone</Label>
                <Input id="customer-phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} maxLength={40} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-email">Email</Label>
                <Input id="customer-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} maxLength={160} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-gstin">GSTIN</Label>
                <Input
                  id="customer-gstin"
                  value={form.gstin}
                  onChange={(event) => setForm({ ...form, gstin: event.target.value.toUpperCase() })}
                  maxLength={15}
                  placeholder="33ABCDE1234F1Z5"
                  className="uppercase"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-credit">Credit limit (₹)</Label>
                <Input
                  id="customer-credit"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={form.creditLimit}
                  onChange={(event) => setForm({ ...form, creditLimit: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-state">State</Label>
                <Select id="customer-state" value={form.state} onChange={(event) => setState(event.target.value)}>
                  <option value="">Select state</option>
                  {stateOptions.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="customer-state-code">GST state code</Label>
                <Input
                  id="customer-state-code"
                  value={form.stateCode}
                  onChange={(event) => setForm({ ...form, stateCode: event.target.value.replace(/\D/g, "").slice(0, 2) })}
                  placeholder="e.g. 33"
                  inputMode="numeric"
                  maxLength={2}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="customer-billing">Billing address</Label>
                <Textarea id="customer-billing" value={form.billingAddress} onChange={(event) => setForm({ ...form, billingAddress: event.target.value })} maxLength={1500} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="customer-shipping">Shipping address</Label>
                <Textarea id="customer-shipping" value={form.shippingAddress} onChange={(event) => setForm({ ...form, shippingAddress: event.target.value })} maxLength={1500} />
              </div>
            </div>
            {editing ? (
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700">
                <Checkbox checked={form.isActive} onCheckedChange={(value) => setForm({ ...form, isActive: value === true })} />
                Customer is active (inactive customers cannot be billed)
              </label>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save changes" : "Add customer"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Customer detail dialog */}
      <CustomerDetailDialog
        detailId={detailId}
        onClose={() => setDetailId(null)}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onRetry={() => detailId && void loadDetail(detailId)}
        canManage={canManage}
        canChangePrice={canChangePrice}
        canRecordPayment={canRecordPayment}
        canCreateInvoice={canCreateInvoice}
        canViewProfit={canViewProfit}
        onEdit={(customer) => {
          setDetailId(null);
          openEdit(customer);
        }}
        onChanged={() => {
          void load();
          if (detailId) void loadDetail(detailId);
        }}
      />
    </div>
  );
}

function CustomerDetailDialog({
  detailId,
  onClose,
  detail,
  loading,
  error,
  onRetry,
  canManage,
  canChangePrice,
  canRecordPayment,
  canCreateInvoice,
  canViewProfit,
  onEdit,
  onChanged,
}: {
  detailId: string | null;
  onClose: () => void;
  detail: CustomerDetailDTO | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  canManage: boolean;
  canChangePrice: boolean;
  canRecordPayment: boolean;
  canCreateInvoice: boolean;
  canViewProfit: boolean;
  onEdit: (customer: CustomerDTO) => void;
  onChanged: () => void;
}) {
  const [prices, setPrices] = useState<CustomerPriceDTO[]>([]);
  const [materials, setMaterials] = useState<MaterialDTO[]>([]);
  const [priceMaterialId, setPriceMaterialId] = useState("");
  const [agreedPrice, setAgreedPrice] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [priceSaving, setPriceSaving] = useState(false);
  const [priceError, setPriceError] = useState<string | null>(null);
  useEffect(() => {
    setPrices(detail?.prices ?? []);
  }, [detail]);
  useEffect(() => {
    if (!detailId || !canChangePrice) return;
    apiRequest<{ materials: MaterialDTO[] }>("/api/materials")
      .then((data) => setMaterials(data.materials.filter((material) => material.isActive)))
      .catch(() => setMaterials([]));
  }, [detailId, canChangePrice]);

  async function addPrice(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detailId || priceSaving) return;
    setPriceError(null);
    if (!priceMaterialId) return setPriceError("Select a material.");
    if (!agreedPrice || Number(agreedPrice) <= 0) return setPriceError("Enter an agreed price greater than zero.");
    setPriceSaving(true);
    try {
      await apiRequest(`/api/customers/${detailId}/prices`, {
        method: "POST",
        body: {
          materialId: priceMaterialId,
          agreedPrice: Number(agreedPrice),
          validFrom: validFrom || undefined,
          validUntil: validUntil || undefined,
        },
      });
      toast.success("Customer-specific price saved.");
      setPriceMaterialId("");
      setAgreedPrice("");
      setValidFrom("");
      setValidUntil("");
      onChanged();
    } catch (err) {
      setPriceError(errorMessage(err));
    } finally {
      setPriceSaving(false);
    }
  }

  async function removePrice(price: CustomerPriceDTO) {
    if (!detailId) return;
    if (!window.confirm(`Remove the agreed price of ${formatMoney(price.agreedPrice)} for ${price.materialName}?`)) return;
    try {
      await apiRequest(`/api/customers/${detailId}/prices/${price.id}`, { method: "DELETE" });
      setPrices((previous) => previous.filter((entry) => entry.id !== price.id));
      toast.success("Customer price removed.");
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const customer = detail?.customer;
  const stats = detail?.stats;

  return (
    <Dialog open={detailId !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{customer ? customer.name : "Customer details"}</DialogTitle>
          <DialogDescription>
            {customer?.companyName ? `${customer.companyName} · ` : ""}
            Customer ledger, agreed prices, invoices and receipts.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading customer...
          </div>
        ) : error ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <span>{error}</span>
            <Button type="button" size="sm" variant="outline" onClick={onRetry}>Retry</Button>
          </div>
        ) : detail && customer && stats ? (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total business</p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900">{formatMoney(stats.totalBusiness)}</p>
                <p className="text-[11px] text-slate-500">{stats.invoiceCount} invoice{stats.invoiceCount === 1 ? "" : "s"}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Outstanding</p>
                <p className={cn("mt-1 text-lg font-extrabold tabular-nums", stats.outstanding > 0 ? "text-rose-600" : "text-emerald-700")}>{formatMoney(stats.outstanding)}</p>
                <p className="text-[11px] text-slate-500">Net receivable {formatMoney(stats.netReceivable)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Advance held</p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-emerald-700">{formatMoney(stats.advance)}</p>
                <p className="text-[11px] text-slate-500">Unallocated receipts</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Credit limit</p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900">{customer.creditLimit > 0 ? formatMoney(customer.creditLimit) : "Not enforced"}</p>
                <p className="text-[11px] text-slate-500">Paid {formatMoney(stats.paidAmount)}</p>
              </div>
            </div>

            <div className="grid gap-4 rounded-xl border border-slate-200 p-4 md:grid-cols-2">
              <div className="space-y-2 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={customer.isActive ? "success" : "muted"}>{customer.isActive ? "Active" : "Inactive"}</Badge>
                  {customer.gstin ? <Badge variant="outline">GSTIN {customer.gstin}</Badge> : <Badge variant="outline">Unregistered</Badge>}
                  <Badge variant="outline">{customer.state ?? "State not set"}{customer.stateCode ? ` · ${customer.stateCode}` : ""}</Badge>
                </div>
                <div className="space-y-1.5 text-xs leading-relaxed text-slate-600">
                  {customer.phone ? <p className="flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-slate-400" /> {customer.phone}{customer.email ? ` · ${customer.email}` : ""}</p> : customer.email ? <p>{customer.email}</p> : null}
                  {customer.billingAddress ? (
                    <p className="flex gap-1.5"><Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="whitespace-pre-line">{customer.billingAddress}</span></p>
                  ) : null}
                  {customer.shippingAddress ? (
                    <p className="flex gap-1.5"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /><span className="whitespace-pre-line">{customer.shippingAddress}</span></p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {canManage ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => onEdit(customer)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit customer
                    </Button>
                  ) : null}
                  {canCreateInvoice && customer.isActive ? (
                    <Button asChild size="sm" variant="accent">
                      <Link href={`/billing/new?customerId=${customer.id}`}> <FilePlus2 className="h-3.5 w-3.5" /> New invoice</Link>
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Quick ledger notes</p>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-600">
                  <li>• Customer-specific prices override the list price for the selected material while valid.</li>
                  <li>• Receipts are automatically allocated oldest-first unless you choose invoices while recording payment.</li>
                  <li>• Unallocated receipts are held as customer advance and reduce net receivable.</li>
                </ul>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800">Agreed customer prices</h3>
                {!canChangePrice ? <span className="text-[11px] text-slate-500">View only · price changes need price permission</span> : null}
              </div>
              {prices.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-xs text-slate-500">
                  No customer-specific prices. Standard effective-dated list prices apply.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <Table className="min-w-[640px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Material</TableHead>
                        <TableHead className="text-right">Agreed price</TableHead>
                        <TableHead>Valid from</TableHead>
                        <TableHead>Valid until</TableHead>
                        <TableHead>Set by</TableHead>
                        {canChangePrice ? <TableHead className="text-right">Action</TableHead> : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {prices.map((price) => (
                        <TableRow key={price.id}>
                          <TableCell>
                            <p className="font-semibold text-slate-800">{price.materialName}</p>
                            <p className="text-[11px] text-slate-500">{price.materialCode} · per {price.unit}</p>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">{formatMoney(price.agreedPrice)}</TableCell>
                          <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(price.validFrom)}</TableCell>
                          <TableCell className="whitespace-nowrap text-slate-600">{price.validUntil ? formatDateInput(price.validUntil) : "Open-ended"}</TableCell>
                          <TableCell className="text-xs text-slate-500">{price.createdByName}</TableCell>
                          {canChangePrice ? (
                            <TableCell className="text-right">
                              <button type="button" onClick={() => void removePrice(price)} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label="Remove price">
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {canChangePrice ? (
                <form onSubmit={addPrice} className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600"><Tag className="h-3.5 w-3.5 text-amber-600" /> Add customer price</p>
                  {priceError ? <p className="mb-2 rounded-md bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">{priceError}</p> : null}
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                    <Select value={priceMaterialId} onChange={(event) => setPriceMaterialId(event.target.value)} className="h-9 text-xs lg:col-span-2" aria-label="Material">
                      <option value="">Select material</option>
                      {materials.map((material) => (
                        <option key={material.id} value={material.id}>{material.name}{material.grade ? ` (${material.grade})` : ""} · {material.code}</option>
                      ))}
                    </Select>
                    <Input type="number" min="0.01" step="0.01" placeholder="Agreed price ₹" value={agreedPrice} onChange={(event) => setAgreedPrice(event.target.value)} className="h-9 text-xs" aria-label="Agreed price" />
                    <Input type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="h-9 text-xs" aria-label="Valid from" title="Valid from (defaults to today)" />
                    <Input type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} className="h-9 text-xs" aria-label="Valid until" title="Valid until (optional)" />
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <p className="text-[11px] text-slate-500">Leave dates blank to start today with no end date.</p>
                    <Button type="submit" size="sm" variant="accent" disabled={priceSaving}>
                      {priceSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Save price
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold text-slate-800">Invoices</h3>
              {detail.invoices.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-xs text-slate-500">No invoices for this customer yet.</p>
              ) : (
                <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                  <Table className="min-w-[720px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Grand total</TableHead>
                        <TableHead className="text-right">Paid</TableHead>
                        <TableHead className="text-right">Outstanding</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.invoices.map((invoice: InvoiceSummaryDTO) => (
                        <TableRow key={invoice.id}>
                          <TableCell>
                            <Link href={`/billing/${invoice.id}`} className="font-semibold text-primary hover:underline" onClick={onClose}>
                              {invoice.invoiceNumber ?? "Draft"}
                            </Link>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(invoice.invoiceDate)}</TableCell>
                          <TableCell><InvoiceStatusBadge status={invoice.status} /></TableCell>
                          <TableCell className="text-right tabular-nums">{formatMoney(invoice.grandTotal)}</TableCell>
                          <TableCell className="text-right tabular-nums text-slate-600">{formatMoney(invoice.paidAmount)}</TableCell>
                          <TableCell className={cn("text-right font-semibold tabular-nums", invoice.outstandingAmount > 0 && invoice.status !== "DRAFT" && invoice.status !== "CANCELLED" ? "text-rose-600" : "text-slate-500")}>
                            {invoice.status === "DRAFT" || invoice.status === "CANCELLED" ? "—" : formatMoney(invoice.outstandingAmount)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold text-slate-800">Payments received</h3>
              {detail.payments.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-xs text-slate-500">No payments recorded from this customer yet.</p>
              ) : (
                <div className="max-h-56 overflow-auto rounded-lg border border-slate-200">
                  <Table className="min-w-[680px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Receipt</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Method</TableHead>
                        <TableHead>Reference</TableHead>
                        <TableHead className="text-right">Amount</TableHead>
                        <TableHead className="text-right">Unallocated</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detail.payments.map((payment: PaymentDTO) => (
                        <TableRow key={payment.id}>
                          <TableCell className="font-semibold text-slate-800">{payment.receiptNumber}</TableCell>
                          <TableCell className="whitespace-nowrap text-slate-600">{formatDateInput(payment.paymentDate)}</TableCell>
                          <TableCell>{PAYMENT_METHOD_LABELS[payment.paymentMethod] ?? payment.paymentMethod}</TableCell>
                          <TableCell className="text-slate-500">{payment.transactionReference ?? "—"}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">{formatMoney(payment.amount)}</TableCell>
                          <TableCell className="text-right tabular-nums text-emerald-700">{formatMoney(payment.unallocatedAmount)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {(canRecordPayment || canViewProfit) && customer.isActive ? (
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/payments?customerId=${customer.id}&pay=true`} onClick={onClose}>
                      <Wallet className="h-3.5 w-3.5" /> Record payment
                    </Link>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
