"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  FileText,
  Image as ImageIcon,
  Info,
  Landmark,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Star,
  Trash2,
  UploadCloud,
  Warehouse as WarehouseIcon,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { SettingsDTO, WarehouseDTO } from "@/types";
import { apiRequest, errorMessage, uploadFile } from "@/lib/client";
import { INDIAN_STATES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

type TabId = "company" | "bank" | "invoice" | "logo" | "warehouses";

const TABS: Array<{ id: TabId; label: string; icon: LucideIcon }> = [
  { id: "company", label: "Company Profile", icon: Building2 },
  { id: "bank", label: "Bank Details", icon: Landmark },
  { id: "invoice", label: "Invoice & Tax", icon: FileText },
  { id: "logo", label: "Logo", icon: ImageIcon },
  { id: "warehouses", label: "Warehouses", icon: WarehouseIcon },
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type FormState = {
  companyName: string;
  legalName: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  invoicePrefix: string;
  fyStartMonth: string;
  defaultGstRate: string;
  gstRates: string;
  logoKey: string;
  signatureName: string;
  termsAndConditions: string;
};

function toForm(settings: SettingsDTO): FormState {
  return {
    companyName: settings.companyName ?? "",
    legalName: settings.legalName ?? "",
    gstin: settings.gstin ?? "",
    pan: settings.pan ?? "",
    phone: settings.phone ?? "",
    email: settings.email ?? "",
    address: settings.address ?? "",
    city: settings.city ?? "",
    state: settings.state ?? "",
    stateCode: settings.stateCode ?? "",
    pincode: settings.pincode ?? "",
    bankName: settings.bankName ?? "",
    bankAccountNumber: settings.bankAccountNumber ?? "",
    bankIfsc: settings.bankIfsc ?? "",
    bankBranch: settings.bankBranch ?? "",
    invoicePrefix: settings.invoicePrefix ?? "",
    fyStartMonth: String(settings.fyStartMonth ?? 4),
    defaultGstRate: String(settings.defaultGstRate ?? 18),
    gstRates: settings.gstRates ?? "",
    logoKey: settings.logoKey ?? "",
    signatureName: settings.signatureName ?? "",
    termsAndConditions: settings.termsAndConditions ?? "",
  };
}

const EMPTY_FORM: FormState = {
  companyName: "",
  legalName: "",
  gstin: "",
  pan: "",
  phone: "",
  email: "",
  address: "",
  city: "",
  state: "",
  stateCode: "",
  pincode: "",
  bankName: "",
  bankAccountNumber: "",
  bankIfsc: "",
  bankBranch: "",
  invoicePrefix: "SAT",
  fyStartMonth: "4",
  defaultGstRate: "18",
  gstRates: "0,5,12,18,28",
  logoKey: "",
  signatureName: "",
  termsAndConditions: "",
};

const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_LOGO_BYTES = 10 * 1024 * 1024;

function FieldHint({ children }: { children: React.ReactNode }) {
  return <p className="text-[11px] leading-relaxed text-slate-500">{children}</p>;
}

export function SettingsClient() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>("company");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [initialForm, setInitialForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  // Warehouse management state
  const [warehouses, setWarehouses] = useState<WarehouseDTO[]>([]);
  const [warehouseLoading, setWarehouseLoading] = useState(false);
  const [warehouseError, setWarehouseError] = useState<string | null>(null);
  const [warehouseModalOpen, setWarehouseModalOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState<WarehouseDTO | null>(null);
  const [whName, setWhName] = useState("");
  const [whLocation, setWhLocation] = useState("");
  const [whActive, setWhActive] = useState(true);
  const [whDefault, setWhDefault] = useState(false);
  const [whSaving, setWhSaving] = useState(false);
  const [whError, setWhError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiRequest<{ settings: SettingsDTO }>("/api/settings");
      const next = toForm(data.settings);
      setForm(next);
      setInitialForm(next);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWarehouses = useCallback(async () => {
    setWarehouseLoading(true);
    setWarehouseError(null);
    try {
      const data = await apiRequest<{ warehouses: WarehouseDTO[] }>("/api/warehouses");
      setWarehouses(data.warehouses);
    } catch (err) {
      setWarehouseError(errorMessage(err));
    } finally {
      setWarehouseLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    if (window.location.hash === "#warehouses") setActiveTab("warehouses");
  }, [load]);

  useEffect(() => {
    if (activeTab === "warehouses") void loadWarehouses();
  }, [activeTab, loadWarehouses]);

  const dirty = useMemo(
    () => initialForm !== null && JSON.stringify(form) !== JSON.stringify(initialForm),
    [form, initialForm],
  );

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((previous) => ({ ...previous, [key]: value }));
  }

  const stateEntry = useMemo(
    () =>
      INDIAN_STATES.find((entry) => entry.code === form.stateCode) ??
      INDIAN_STATES.find((entry) => entry.name === form.state) ??
      null,
    [form.stateCode, form.state],
  );

  async function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFormError(null);
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      toast.error("Logo must be a PNG, JPG or WEBP image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("Logo is too large. Maximum allowed size is 10 MB.");
      return;
    }
    setLogoUploading(true);
    try {
      const uploaded = await uploadFile("company-assets", file);
      update("logoKey", uploaded.key);
      toast.success("Logo uploaded. Save settings to apply the change.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLogoUploading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!form.companyName.trim()) {
      setActiveTab("company");
      return setFormError("Company name is required.");
    }
    if (!form.invoicePrefix.trim()) {
      setActiveTab("invoice");
      return setFormError("Invoice prefix is required.");
    }
    if (!/^[A-Za-z0-9/-]+$/.test(form.invoicePrefix.trim())) {
      setActiveTab("invoice");
      return setFormError("Invoice prefix can only contain letters, numbers, / and -.");
    }
    if (form.invoicePrefix.trim().length > 12) {
      setActiveTab("invoice");
      return setFormError("Invoice prefix must be at most 12 characters.");
    }
    const gstRate = form.defaultGstRate.trim() === "" ? 18 : Number(form.defaultGstRate);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      setActiveTab("invoice");
      return setFormError("Default GST rate must be between 0 and 100.");
    }
    const fyMonth = Number(form.fyStartMonth);
    if (!Number.isInteger(fyMonth) || fyMonth < 1 || fyMonth > 12) {
      setActiveTab("invoice");
      return setFormError("Choose a valid financial year start month.");
    }
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setActiveTab("company");
      return setFormError("Enter a valid company email address or leave it blank.");
    }

    const payload = {
      companyName: form.companyName.trim(),
      legalName: form.legalName.trim() || null,
      gstin: form.gstin.trim() || null,
      pan: form.pan.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      city: form.city.trim() || null,
      state: form.state.trim() || null,
      stateCode: form.stateCode.trim() || null,
      pincode: form.pincode.trim() || null,
      bankName: form.bankName.trim() || null,
      bankAccountNumber: form.bankAccountNumber.trim() || null,
      bankIfsc: form.bankIfsc.trim() || null,
      bankBranch: form.bankBranch.trim() || null,
      invoicePrefix: form.invoicePrefix.trim(),
      fyStartMonth: fyMonth,
      defaultGstRate: gstRate,
      gstRates: form.gstRates.trim(),
      logoKey: form.logoKey,
      signatureName: form.signatureName.trim() || null,
      termsAndConditions: form.termsAndConditions.trim() || null,
    };

    setSaving(true);
    try {
      const data = await apiRequest<{ settings: SettingsDTO }>("/api/settings", {
        method: "PUT",
        body: payload,
      });
      const next = toForm(data.settings);
      setForm(next);
      setInitialForm(next);
      toast.success("Company settings saved.");
      router.refresh();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function openCreateWarehouse() {
    setEditingWarehouse(null);
    setWhName("");
    setWhLocation("");
    setWhActive(true);
    setWhDefault(false);
    setWhError(null);
    setWarehouseModalOpen(true);
  }

  function openEditWarehouse(warehouse: WarehouseDTO) {
    setEditingWarehouse(warehouse);
    setWhName(warehouse.name);
    setWhLocation(warehouse.location ?? "");
    setWhActive(warehouse.isActive);
    setWhDefault(warehouse.isDefault);
    setWhError(null);
    setWarehouseModalOpen(true);
  }

  async function handleWarehouseSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (whSaving) return;
    setWhError(null);
    if (!whName.trim()) return setWhError("Warehouse name is required.");
    if (whDefault && !whActive) return setWhError("An inactive warehouse cannot be the default.");
    const payload = {
      name: whName.trim(),
      location: whLocation.trim() || null,
      isActive: whActive,
      isDefault: whActive ? whDefault : false,
    };
    setWhSaving(true);
    try {
      if (editingWarehouse) {
        await apiRequest<{ warehouse: WarehouseDTO }>(`/api/warehouses/${editingWarehouse.id}`, {
          method: "PUT",
          body: payload,
        });
        toast.success(`Warehouse ${whName.trim()} updated.`);
      } else {
        await apiRequest<{ warehouse: WarehouseDTO }>("/api/warehouses", {
          method: "POST",
          body: payload,
        });
        toast.success(`Warehouse ${whName.trim()} created.`);
      }
      setWarehouseModalOpen(false);
      await loadWarehouses();
      router.refresh();
    } catch (err) {
      setWhError(errorMessage(err));
    } finally {
      setWhSaving(false);
    }
  }

  if (loading && !initialForm) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Insights & Admin"
          title="Company Settings"
          description="Manage company identity, tax registration, invoice defaults, branding and warehouses."
        />
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-24 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading company settings...
        </div>
      </div>
    );
  }

  if (loadError && !initialForm) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Insights & Admin"
          title="Company Settings"
          description="Manage company identity, tax registration, invoice defaults, branding and warehouses."
        />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const logoPreviewUrl = form.logoKey ? `/api/files?key=${encodeURIComponent(form.logoKey)}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights & Admin"
        title="Company Settings"
        description="Owner-only configuration for company identity, tax registration, invoice defaults, branding and warehouses. Changes are recorded in the audit log."
        actions={
          activeTab !== "warehouses" ? (
            <>
              {dirty ? <Badge variant="accent">Unsaved changes</Badge> : null}
              <Button
                type="submit"
                form="settings-form"
                variant="accent"
                disabled={saving || loading || !initialForm || !dirty}
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save settings
              </Button>
            </>
          ) : (
            <Button type="button" variant="accent" onClick={openCreateWarehouse}>
              <Plus className="h-4 w-4" /> Add warehouse
            </Button>
          )
        }
      />

      <div className="flex max-w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors",
                active
                  ? "bg-primary text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
              {tab.id === "warehouses" && warehouses.length > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                    active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-500",
                  )}
                >
                  {warehouses.length}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {activeTab !== "warehouses" ? (
        <form id="settings-form" onSubmit={handleSubmit} noValidate className="space-y-5">
          {formError ? (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {formError}
            </div>
          ) : null}

          {activeTab === "company" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-primary" /> Company profile
                </CardTitle>
                <CardDescription>
                  Legal identity and contact details printed on tax invoices and reports.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-company-name">Company name (trading) *</Label>
                    <Input
                      id="settings-company-name"
                      value={form.companyName}
                      onChange={(event) => update("companyName", event.target.value)}
                      maxLength={200}
                      disabled={saving}
                      placeholder="SRI AMMAN TRADERS"
                    />
                    <FieldHint>Used in the sidebar, invoice header and reports.</FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-legal-name">Legal / registered name</Label>
                    <Input
                      id="settings-legal-name"
                      value={form.legalName}
                      onChange={(event) => update("legalName", event.target.value)}
                      maxLength={200}
                      disabled={saving}
                      placeholder="Optional"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-gstin">GSTIN</Label>
                    <Input
                      id="settings-gstin"
                      value={form.gstin}
                      onChange={(event) => update("gstin", event.target.value.toUpperCase())}
                      maxLength={15}
                      disabled={saving}
                      placeholder="e.g. 33ABCDE1234F1Z5"
                      className="font-mono uppercase"
                    />
                    <FieldHint>15-character GSTIN. Validated on save; required for GST-compliant invoice PDFs.</FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-pan">PAN</Label>
                    <Input
                      id="settings-pan"
                      value={form.pan}
                      onChange={(event) => update("pan", event.target.value.toUpperCase())}
                      maxLength={20}
                      disabled={saving}
                      placeholder="e.g. ABCDE1234F"
                      className="font-mono uppercase"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-phone">Phone</Label>
                    <Input
                      id="settings-phone"
                      value={form.phone}
                      onChange={(event) => update("phone", event.target.value)}
                      maxLength={40}
                      disabled={saving}
                      placeholder="+91 ..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-email">Email</Label>
                    <Input
                      id="settings-email"
                      type="email"
                      value={form.email}
                      onChange={(event) => update("email", event.target.value)}
                      maxLength={160}
                      disabled={saving}
                      placeholder="accounts@sriamman.com"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="settings-address">Registered / billing address</Label>
                    <Textarea
                      id="settings-address"
                      value={form.address}
                      onChange={(event) => update("address", event.target.value)}
                      maxLength={1500}
                      disabled={saving}
                      placeholder="Street, area, landmark"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-city">City / town</Label>
                    <Input
                      id="settings-city"
                      value={form.city}
                      onChange={(event) => update("city", event.target.value)}
                      maxLength={100}
                      disabled={saving}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-pincode">PIN code</Label>
                    <Input
                      id="settings-pincode"
                      value={form.pincode}
                      onChange={(event) => update("pincode", event.target.value)}
                      maxLength={16}
                      disabled={saving}
                      placeholder="e.g. 600001"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-state">State (place of business)</Label>
                    <Select
                      id="settings-state"
                      value={stateEntry?.code ?? ""}
                      onChange={(event) => {
                        const found = INDIAN_STATES.find((entry) => entry.code === event.target.value);
                        if (found) {
                          setForm((previous) => ({
                            ...previous,
                            state: found.name,
                            stateCode: found.code,
                          }));
                        } else {
                          setForm((previous) => ({ ...previous, state: "", stateCode: "" }));
                        }
                      }}
                      disabled={saving}
                    >
                      <option value="">Select state</option>
                      {INDIAN_STATES.map((entry) => (
                        <option key={entry.code} value={entry.code}>
                          {entry.name} ({entry.code})
                        </option>
                      ))}
                    </Select>
                    <FieldHint>Determines whether a sale is intra-state (CGST + SGST) or inter-state (IGST).</FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-state-code">GST state code</Label>
                    <Input
                      id="settings-state-code"
                      value={form.stateCode}
                      readOnly
                      disabled
                      placeholder="Auto-filled"
                      className="font-mono"
                    />
                    <FieldHint>Auto-filled from the selected state. First two digits of your GSTIN.</FieldHint>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {activeTab === "bank" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-primary" /> Bank details
                </CardTitle>
                <CardDescription>
                  Printed in the payment details block of finalized tax invoice PDFs.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-bank-name">Bank name</Label>
                    <Input
                      id="settings-bank-name"
                      value={form.bankName}
                      onChange={(event) => update("bankName", event.target.value)}
                      maxLength={160}
                      disabled={saving}
                      placeholder="e.g. State Bank of India"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-bank-branch">Branch</Label>
                    <Input
                      id="settings-bank-branch"
                      value={form.bankBranch}
                      onChange={(event) => update("bankBranch", event.target.value)}
                      maxLength={160}
                      disabled={saving}
                      placeholder="e.g. George Town, Chennai"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-bank-account">Account number</Label>
                    <Input
                      id="settings-bank-account"
                      value={form.bankAccountNumber}
                      onChange={(event) => update("bankAccountNumber", event.target.value)}
                      maxLength={40}
                      disabled={saving}
                      placeholder="Current account number"
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-bank-ifsc">IFSC code</Label>
                    <Input
                      id="settings-bank-ifsc"
                      value={form.bankIfsc}
                      onChange={(event) => update("bankIfsc", event.target.value.toUpperCase())}
                      maxLength={20}
                      disabled={saving}
                      placeholder="e.g. SBIN0001234"
                      className="font-mono uppercase"
                    />
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs leading-relaxed text-sky-900">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                  <span>
                    All bank fields are optional. Leave them blank to omit the bank details block from invoice PDFs.
                    Details already printed on finalized invoices remain unchanged until the invoice is regenerated.
                  </span>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {activeTab === "invoice" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" /> Invoice &amp; tax defaults
                </CardTitle>
                <CardDescription>
                  Invoice numbering, financial year and GST defaults used across billing and PDFs.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-invoice-prefix">Invoice prefix *</Label>
                    <Input
                      id="settings-invoice-prefix"
                      value={form.invoicePrefix}
                      onChange={(event) => update("invoicePrefix", event.target.value.toUpperCase())}
                      maxLength={12}
                      disabled={saving}
                      placeholder="SAT"
                      className="font-mono uppercase"
                    />
                    <FieldHint>
                      Starts every invoice number (e.g. {form.invoicePrefix.trim() || "SAT"}/2526/0001). Up to 12
                      characters: letters, numbers, / and -.
                    </FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-fy-start">Financial year starts in *</Label>
                    <Select
                      id="settings-fy-start"
                      value={form.fyStartMonth}
                      onChange={(event) => update("fyStartMonth", event.target.value)}
                      disabled={saving}
                    >
                      {MONTH_NAMES.map((month, index) => (
                        <option key={month} value={String(index + 1)}>
                          {month}
                        </option>
                      ))}
                    </Select>
                    <FieldHint>
                      April (4) is the standard Indian financial year. The start month determines how each invoice
                      number&rsquo;s financial year is derived.
                    </FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-default-gst">Default GST rate (%)</Label>
                    <Input
                      id="settings-default-gst"
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.defaultGstRate}
                      onChange={(event) => update("defaultGstRate", event.target.value)}
                      disabled={saving}
                    />
                    <FieldHint>Fallback rate when a material has no specific GST rate configured.</FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="settings-gst-rates">Available GST rates (%)</Label>
                    <Input
                      id="settings-gst-rates"
                      value={form.gstRates}
                      onChange={(event) => update("gstRates", event.target.value)}
                      maxLength={120}
                      disabled={saving}
                      placeholder="0,5,12,18,28"
                      className="font-mono"
                    />
                    <FieldHint>
                      Comma-separated percentages shown in billing. Example: 0,5,12,18,28. Max 12 rates.
                    </FieldHint>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="settings-signature">Authorised signatory name</Label>
                    <Input
                      id="settings-signature"
                      value={form.signatureName}
                      onChange={(event) => update("signatureName", event.target.value)}
                      maxLength={160}
                      disabled={saving}
                      placeholder="e.g. S. Amman Kumar, Proprietor"
                    />
                    <FieldHint>Printed below the signature line on invoice PDFs. The signature image is not stored.</FieldHint>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="settings-terms">Terms &amp; conditions</Label>
                    <Textarea
                      id="settings-terms"
                      value={form.termsAndConditions}
                      onChange={(event) => update("termsAndConditions", event.target.value)}
                      maxLength={2000}
                      disabled={saving}
                      placeholder="e.g. Goods once sold will not be taken back. Interest @18% p.a. on delayed payments. Subject to Chennai jurisdiction."
                      className="min-h-[110px]"
                    />
                    <FieldHint>Printed in the footer of invoice PDFs. Maximum 2000 characters.</FieldHint>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {activeTab === "logo" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-primary" /> Company logo
                </CardTitle>
                <CardDescription>
                  Upload a brand logo as a private company asset. PNG, JPG or WEBP up to 10 MB.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-slate-50/70 p-5 sm:flex-row sm:items-center">
                  <div className="flex h-28 w-full max-w-[240px] items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                    {logoPreviewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logoPreviewUrl}
                        alt="Company logo preview"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400">
                        <Building2 className="h-8 w-8" />
                        <span className="text-[11px] font-semibold">No logo uploaded</span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-3">
                    <div>
                      <p className="text-sm font-bold text-slate-800">
                        {form.logoKey ? "Current logo" : "Upload company logo"}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                        {form.logoKey
                          ? "The logo is stored in the private company-assets bucket and served only to signed-in users. It is printed in the header of A4 invoice PDFs when it is a PNG or JPG image. Save settings to apply."
                          : "Choose a clear horizontal logo (PNG, JPG or WEBP). It is stored privately, shown in the header of A4 invoice PDFs for PNG/JPG images, and cannot be accessed without signing in."}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={cn(
                          "inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50",
                          (saving || logoUploading) && "pointer-events-none opacity-50",
                        )}
                      >
                        {logoUploading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="h-3.5 w-3.5" />
                        )}
                        {logoUploading ? "Uploading..." : form.logoKey ? "Replace logo" : "Upload logo"}
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(event) => void handleLogoUpload(event)}
                          disabled={saving || logoUploading}
                        />
                      </label>
                      {form.logoKey ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          onClick={() => {
                            update("logoKey", "");
                            toast.info("Logo removed. Save settings to apply.");
                          }}
                          disabled={saving || logoUploading}
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove logo
                        </Button>
                      ) : null}
                    </div>
                    {dirty ? (
                      <p className="text-[11px] font-semibold text-amber-700">
                        You have unsaved changes — click &ldquo;Save settings&rdquo; to apply.
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>
                    The logo is kept as a private company asset and appears in the header of tax invoice PDFs when it is a
                    PNG or JPG image. Company name, address, GSTIN, bank details, signature name and terms from the other
                    tabs are also printed on invoice PDFs.
                  </span>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {dirty ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  if (initialForm) {
                    setForm(initialForm);
                    setFormError(null);
                  }
                }}
                disabled={saving}
              >
                Discard changes
              </Button>
            ) : null}
            <Button type="submit" variant="accent" disabled={saving || loading || !initialForm || !dirty}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save settings
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <WarehouseIcon className="h-4 w-4 text-primary" /> Warehouses
                </CardTitle>
                <CardDescription>
                  Stock is tracked per warehouse. The default warehouse is preselected when recording purchases and
                  stock adjustments. At least one active warehouse is always required.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() => void loadWarehouses()}
                  disabled={warehouseLoading}
                  aria-label="Refresh warehouses"
                >
                  <RefreshCw className={cn("h-4 w-4", warehouseLoading && "animate-spin")} />
                </Button>
                <Button type="button" variant="accent" size="sm" onClick={openCreateWarehouse}>
                  <Plus className="h-3.5 w-3.5" /> Add warehouse
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {warehouseError ? (
                <div className="p-4">
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    <span>{warehouseError}</span>
                    <Button size="sm" variant="outline" onClick={() => void loadWarehouses()}>
                      Retry
                    </Button>
                  </div>
                </div>
              ) : null}
              {warehouseLoading && warehouses.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading warehouses...
                </div>
              ) : warehouses.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={WarehouseIcon}
                    title="No warehouses yet"
                    description="A default warehouse is created automatically when stock is first received. You can also add one here."
                    action={
                      <Button type="button" variant="accent" onClick={openCreateWarehouse}>
                        <Plus className="h-4 w-4" /> Add warehouse
                      </Button>
                    }
                  />
                </div>
              ) : (
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Warehouse</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Default</TableHead>
                      <TableHead className="pr-5 text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {warehouses.map((warehouse) => (
                      <TableRow key={warehouse.id}>
                        <TableCell className="pl-5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{warehouse.name}</span>
                            {warehouse.isDefault ? (
                              <Badge variant="navy">
                                <Star className="h-3 w-3" /> Default
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-[260px] whitespace-normal text-xs text-slate-600">
                          {warehouse.location ? (
                            <span className="inline-flex items-start gap-1.5">
                              <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                              {warehouse.location}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not specified</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={warehouse.isActive ? "success" : "muted"}>
                            {warehouse.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {warehouse.isDefault ? (
                            <span className="text-xs font-semibold text-primary">Yes</span>
                          ) : (
                            <span className="text-xs text-slate-400">No</span>
                          )}
                        </TableCell>
                        <TableCell className="pr-5 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openEditWarehouse(warehouse)}
                          >
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {warehouses.length === 0 && !warehouseLoading ? (
                      <TableEmpty colSpan={5}>No warehouses configured.</TableEmpty>
                    ) : null}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <span>
              <strong>Warehouse rules:</strong> only one warehouse can be the default. To make another warehouse
              default, edit it and tick &ldquo;Default warehouse&rdquo;. You cannot deactivate the default warehouse or
              the last active warehouse — first set a different active default, then deactivate this one. Existing
              stock movements keep their original warehouse.
            </span>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setActiveTab("company")}
            >
              Back to company profile
            </Button>
          </div>
        </div>
      )}

      {/* Warehouse create / edit dialog */}
      <Dialog
        open={warehouseModalOpen}
        onOpenChange={(open) => {
          if (!whSaving) setWarehouseModalOpen(open);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingWarehouse ? "Edit warehouse" : "Add warehouse"}</DialogTitle>
            <DialogDescription>
              {editingWarehouse
                ? "Update warehouse name, location, active status or default status. Stock balances are unaffected."
                : "Create a new stocking location. The first warehouse automatically becomes the default."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleWarehouseSubmit} className="space-y-4" noValidate>
            {whError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {whError}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="warehouse-name">Warehouse name *</Label>
              <Input
                id="warehouse-name"
                value={whName}
                onChange={(event) => setWhName(event.target.value)}
                maxLength={160}
                placeholder="e.g. Main Warehouse / Guindy Godown"
                disabled={whSaving}
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="warehouse-location">Location</Label>
              <Input
                id="warehouse-location"
                value={whLocation}
                onChange={(event) => setWhLocation(event.target.value)}
                maxLength={255}
                placeholder="Optional address or area"
                disabled={whSaving}
              />
            </div>
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5">
                <Checkbox
                  checked={whActive}
                  onCheckedChange={(value) => {
                    const checked = value === true;
                    setWhActive(checked);
                    if (!checked) setWhDefault(false);
                  }}
                  disabled={whSaving || (editingWarehouse?.isDefault && editingWarehouse.isActive)}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-xs font-bold text-slate-800">Active warehouse</span>
                  <span className="block text-[11px] leading-snug text-slate-500">
                    Inactive warehouses cannot receive new stock or be selected for purchases.
                    {editingWarehouse?.isDefault && editingWarehouse.isActive
                      ? " The current default warehouse cannot be deactivated directly — make another warehouse default first."
                      : ""}
                  </span>
                </span>
              </label>
              <label
                className={cn(
                  "flex items-start gap-2.5",
                  whActive ? "cursor-pointer" : "cursor-not-allowed opacity-60",
                )}
              >
                <Checkbox
                  checked={whDefault}
                  onCheckedChange={(value) => setWhDefault(value === true)}
                  disabled={whSaving || !whActive}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-xs font-bold text-slate-800">Default warehouse</span>
                  <span className="block text-[11px] leading-snug text-slate-500">
                    Preselected for purchases and stock adjustments. Setting this unsets any previous default
                    warehouse.
                  </span>
                </span>
              </label>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setWarehouseModalOpen(false)}
                disabled={whSaving}
              >
                Cancel
              </Button>
              <Button type="submit" variant="accent" disabled={whSaving}>
                {whSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : editingWarehouse ? (
                  <Save className="h-4 w-4" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {editingWarehouse ? "Save warehouse" : "Create warehouse"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
