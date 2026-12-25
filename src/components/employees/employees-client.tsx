"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Info,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import type { EmployeeDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import {
  EMPLOYEE_DEFAULT_PERMISSIONS,
  PERMISSION_KEYS,
  PERMISSION_META,
  type PermissionKey,
  type PermissionMeta,
  type PermissionSet,
} from "@/lib/permissions";
import { formatDateInput, formatDateTime } from "@/lib/format";
import { cn, initials } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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

const SHORT_PERMISSION_LABELS: Record<PermissionKey, string> = {
  canCreateInvoice: "Billing",
  canViewMaterials: "Materials",
  canChangePrice: "Prices",
  canChangeGst: "GST override",
  canManageCustomers: "Customers",
  canRecordPayment: "Payments",
  canViewProfit: "Profit & reports",
  canManageInventory: "Inventory",
  canManagePurchases: "Purchases",
  canManageSuppliers: "Suppliers",
  canManageExpenses: "Expenses",
  canManageEmployees: "Employees",
};

const PERMISSION_GROUPS: Array<{ group: string; items: PermissionMeta[] }> = (() => {
  const groups: Array<{ group: string; items: PermissionMeta[] }> = [];
  for (const meta of PERMISSION_META) {
    let group = groups.find((entry) => entry.group === meta.group);
    if (!group) {
      group = { group: meta.group, items: [] };
      groups.push(group);
    }
    group.items.push(meta);
  }
  return groups;
})();

function clonePermissions(source: PermissionSet): PermissionSet {
  return PERMISSION_KEYS.reduce<PermissionSet>((acc, key) => {
    acc[key] = source[key];
    return acc;
  }, {} as PermissionSet);
}

function permissionsEqual(a: PermissionSet, b: PermissionSet): boolean {
  return PERMISSION_KEYS.every((key) => a[key] === b[key]);
}

function validatePasswordClient(password: string): string | null {
  if (password.length < 10) return "Password must be at least 10 characters long.";
  if (password.length > 128) return "Password must be at most 128 characters long.";
  if (!/[a-z]/.test(password)) return "Password must include a lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Password must include an uppercase letter.";
  if (!/[0-9]/.test(password)) return "Password must include a number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Password must include a special character.";
  return null;
}

type StatusFilter = "ALL" | "ACTIVE" | "INACTIVE";

export function EmployeesClient({
  actorRole,
  currentUserId,
  allowedPermissionKeys,
}: {
  actorRole: "OWNER" | "EMPLOYEE";
  currentUserId: string;
  allowedPermissionKeys: PermissionKey[];
}) {
  const [employees, setEmployees] = useState<EmployeeDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeDTO | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [permissions, setPermissions] = useState<PermissionSet>(() => clonePermissions(EMPLOYEE_DEFAULT_PERMISSIONS));
  const [initialPermissions, setInitialPermissions] = useState<PermissionSet>(() =>
    clonePermissions(EMPLOYEE_DEFAULT_PERMISSIONS),
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const allowedSet = useMemo(() => new Set<PermissionKey>(allowedPermissionKeys), [allowedPermissionKeys]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ employees: EmployeeDTO[] }>("/api/employees");
      setEmployees(data.employees);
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
    return employees.filter((employee) => {
      if (statusFilter === "ACTIVE" && !employee.isActive) return false;
      if (statusFilter === "INACTIVE" && employee.isActive) return false;
      if (!needle) return true;
      return (
        employee.name.toLowerCase().includes(needle) ||
        employee.email.toLowerCase().includes(needle) ||
        employee.role.toLowerCase().includes(needle)
      );
    });
  }, [employees, search, statusFilter]);

  const stats = useMemo(() => {
    const team = employees.filter((employee) => employee.role === "EMPLOYEE");
    const active = employees.filter((employee) => employee.isActive);
    const owners = employees.filter((employee) => employee.role === "OWNER").length;
    return {
      total: employees.length,
      teamCount: team.length,
      owners,
      active: active.length,
      inactive: employees.length - active.length,
      profitAccess: active.filter(
        (employee) => employee.role === "OWNER" || employee.permissions.canViewProfit,
      ).length,
    };
  }, [employees]);

  const counts = useMemo(() => {
    const active = employees.filter((employee) => employee.isActive).length;
    return { ALL: employees.length, ACTIVE: active, INACTIVE: employees.length - active };
  }, [employees]);

  // As an employee manager, permissions you lack cannot be granted (server enforced).
  const permissionLockedForEdit = useMemo(() => {
    if (actorRole !== "EMPLOYEE" || !editing) return false;
    return PERMISSION_KEYS.some((key) => initialPermissions[key] && !allowedSet.has(key));
  }, [actorRole, editing, initialPermissions, allowedSet]);

  function openCreate() {
    const base = clonePermissions(EMPLOYEE_DEFAULT_PERMISSIONS);
    if (actorRole === "EMPLOYEE") {
      for (const key of PERMISSION_KEYS) {
        if (!allowedSet.has(key)) base[key] = false;
      }
    }
    setEditing(null);
    setName("");
    setEmail("");
    setPassword("");
    setIsActive(true);
    setPermissions(base);
    setInitialPermissions(clonePermissions(base));
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(employee: EmployeeDTO) {
    if (employee.role === "OWNER") return;
    if (actorRole === "EMPLOYEE" && employee.id === currentUserId) return;
    const copy = clonePermissions(employee.permissions);
    setEditing(employee);
    setName(employee.name);
    setEmail(employee.email);
    setPassword("");
    setIsActive(employee.isActive);
    setPermissions(copy);
    setInitialPermissions(clonePermissions(copy));
    setFormError(null);
    setFormOpen(true);
  }

  function togglePermission(key: PermissionKey, checked: boolean) {
    setPermissions((previous) => ({ ...previous, [key]: checked }));
  }

  function selectAllPermissions() {
    setPermissions((previous) => {
      const next = clonePermissions(previous);
      for (const key of PERMISSION_KEYS) {
        next[key] = actorRole === "EMPLOYEE" ? allowedSet.has(key) : true;
      }
      return next;
    });
  }

  function resetDefaultPermissions() {
    const base = clonePermissions(EMPLOYEE_DEFAULT_PERMISSIONS);
    if (actorRole === "EMPLOYEE") {
      for (const key of PERMISSION_KEYS) {
        if (!allowedSet.has(key)) base[key] = false;
      }
    }
    setPermissions(base);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    if (!name.trim()) return setFormError("Enter the employee's full name.");
    if (!email.trim()) return setFormError("Enter the employee's email address.");
    if (!editing) {
      if (!password) return setFormError("Set an initial password for the employee account.");
      const passwordProblem = validatePasswordClient(password);
      if (passwordProblem) return setFormError(passwordProblem);
    } else if (password) {
      const passwordProblem = validatePasswordClient(password);
      if (passwordProblem) return setFormError(passwordProblem);
    }

    setSaving(true);
    try {
      if (editing) {
        const permissionsChanged = !permissionsEqual(permissions, initialPermissions);
        const includePermissions =
          !permissionLockedForEdit && (actorRole === "OWNER" || permissionsChanged);
        const payload: Record<string, unknown> = {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          isActive,
        };
        if (password) payload.password = password;
        if (includePermissions) payload.permissions = permissions;
        await apiRequest<{ employee: EmployeeDTO }>(`/api/employees/${editing.id}`, {
          method: "PUT",
          body: payload,
        });
        toast.success(`Employee ${name.trim()} updated.`);
      } else {
        await apiRequest<{ employee: EmployeeDTO }>("/api/employees", {
          method: "POST",
          body: {
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
            permissions,
          },
        });
        toast.success(`Employee ${name.trim()} created.`);
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const permissionsDirty = !permissionsEqual(permissions, initialPermissions);
  const grantedCount = PERMISSION_KEYS.filter((key) => permissions[key]).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights & Admin"
        title="Employees & Permissions"
        description="Create employee logins and control exactly what each person can do. Owners always have full access; employees start with safe defaults and only the permissions you enable."
        actions={
          <Button type="button" variant="accent" onClick={openCreate}>
            <UserPlus className="h-4 w-4" /> Add employee
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Accounts"
          value={String(stats.total)}
          hint={`${stats.teamCount} employee${stats.teamCount === 1 ? "" : "s"} · ${stats.owners} owner`}
          icon={Users}
          tone="navy"
        />
        <KpiCard
          label="Active accounts"
          value={String(stats.active)}
          hint="Can sign in with their credentials"
          icon={UserCheck}
          tone="emerald"
        />
        <KpiCard
          label="Inactive accounts"
          value={String(stats.inactive)}
          hint="Sign-in blocked; sessions revoked"
          icon={UserX}
          tone={stats.inactive > 0 ? "rose" : "slate"}
        />
        <KpiCard
          label="Profit & report access"
          value={String(stats.profitAccess)}
          hint="Active accounts that can view costs, profit and reports"
          icon={ShieldCheck}
          tone="amber"
        />
      </div>

      {actorRole === "EMPLOYEE" ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-900">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
          <span>
            You can manage employee accounts because you hold the &ldquo;Manage employees&rdquo; permission. You cannot
            grant permissions you do not hold, modify the owner account, or change your own account. Password resets and
            deactivation end the employee&rsquo;s sessions immediately.
          </span>
        </div>
      ) : null}

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {(["ALL", "ACTIVE", "INACTIVE"] as StatusFilter[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors",
                    statusFilter === tab
                      ? "bg-primary text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900",
                  )}
                >
                  {tab === "ALL" ? "All accounts" : tab === "ACTIVE" ? "Active" : "Inactive"}
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                      statusFilter === tab ? "bg-white/15 text-white" : "bg-white text-slate-500",
                    )}
                  >
                    {counts[tab]}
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
                  placeholder="Search name or email"
                  className="h-9 pl-9"
                  aria-label="Search employees"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void load()}
                disabled={loading}
                aria-label="Refresh employees"
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </div>
          </div>

          {error ? (
            <div className="p-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                <span>{error}</span>
                <Button size="sm" variant="outline" onClick={() => void load()}>
                  Retry
                </Button>
              </div>
            </div>
          ) : null}

          {loading && employees.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading employee accounts...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Users}
                title={employees.length === 0 ? "No employee accounts yet" : "No accounts match these filters"}
                description={
                  employees.length === 0
                    ? "Add an employee account with a secure password and choose the permissions they need."
                    : "Try clearing the search or switching the status tab."
                }
                action={
                  employees.length === 0 ? (
                    <Button type="button" variant="accent" onClick={openCreate}>
                      <UserPlus className="h-4 w-4" /> Add employee
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1080px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Permissions</TableHead>
                  <TableHead>Last sign-in</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((employee) => {
                  const isOwner = employee.role === "OWNER";
                  const isSelf = employee.id === currentUserId;
                  const selfBlocked = actorRole === "EMPLOYEE" && isSelf;
                  const granted = PERMISSION_KEYS.filter((key) => employee.permissions[key]);
                  return (
                    <TableRow key={employee.id}>
                      <TableCell className="min-w-[220px] whitespace-normal">
                        <div className="flex items-center gap-3">
                          <div
                            className={cn(
                              "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold",
                              isOwner ? "bg-primary text-white" : "bg-slate-100 text-slate-700",
                            )}
                          >
                            {initials(employee.name) || "U"}
                          </div>
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 text-[13px] font-bold text-slate-900">
                              <span className="truncate">{employee.name}</span>
                              {isSelf ? (
                                <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                  You
                                </Badge>
                              ) : null}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">{employee.email}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={isOwner ? "navy" : "muted"}>{isOwner ? "Owner" : "Employee"}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={employee.isActive ? "success" : "destructive"}>
                          {employee.isActive ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-[320px] whitespace-normal">
                        {isOwner ? (
                          <Badge variant="accent">Full access — all permissions</Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {granted.length === 0 ? (
                              <span className="text-[11px] text-slate-400">No permissions</span>
                            ) : (
                              granted.map((key) => (
                                <span
                                  key={key}
                                  className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                                >
                                  {SHORT_PERMISSION_LABELS[key]}
                                </span>
                              ))
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-600">
                        {employee.lastLoginAt ? formatDateTime(employee.lastLoginAt) : "Never"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-slate-500">
                        {formatDateInput(employee.createdAt.slice(0, 10))}
                      </TableCell>
                      <TableCell className="text-right">
                        {isOwner ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                            <Lock className="h-3 w-3" /> Protected
                          </span>
                        ) : selfBlocked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                            <Lock className="h-3 w-3" /> Own account
                          </span>
                        ) : (
                          <Button type="button" size="sm" variant="outline" onClick={() => openEdit(employee)}>
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Passwords are hashed with Argon2id and never stored in plain text. Deactivating an employee or resetting their
        password immediately revokes their sessions. All employee and permission changes are written to the audit log.
      </p>

      {/* Add / edit employee dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving) setFormOpen(open); }}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {editing ? <Pencil className="h-4 w-4 text-primary" /> : <UserPlus className="h-4 w-4 text-primary" />}
              {editing ? `Edit ${editing.name}` : "Add employee"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Update profile details, reset the password, or change what this employee can access."
                : "Create an employee login and choose their permissions. New employees start with the default employee permissions shown below."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {formError}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="employee-name">Full name *</Label>
                <Input
                  id="employee-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={160}
                  placeholder="e.g. Priya Raman"
                  disabled={saving}
                  autoFocus={!editing}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="employee-email">Email (login) *</Label>
                <Input
                  id="employee-email"
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  maxLength={255}
                  placeholder="name@company.com"
                  disabled={saving}
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="employee-password">
                  {editing ? "New password (leave blank to keep current)" : "Password *"}
                </Label>
                <Input
                  id="employee-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  maxLength={128}
                  placeholder={editing ? "Leave blank unless resetting" : "Set a strong initial password"}
                  disabled={saving}
                  autoComplete="new-password"
                />
                <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <KeyRound className="h-3 w-3 shrink-0" />
                  At least 10 characters with uppercase, lowercase, a number and a special character. Reset passwords
                  sign the employee out everywhere.
                </p>
              </div>
              {editing ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:col-span-2">
                  <div>
                    <p className="text-sm font-bold text-slate-800">Account is active</p>
                    <p className="text-[11px] text-slate-500">
                      Inactive employees cannot sign in. Deactivation immediately ends existing sessions.
                    </p>
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-700">
                    <Checkbox
                      checked={isActive}
                      onCheckedChange={(value) => setIsActive(value === true)}
                      disabled={saving}
                    />
                    {isActive ? "Active" : "Inactive"}
                  </label>
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <div>
                  <p className="text-sm font-bold text-slate-800">Permissions</p>
                  <p className="text-[11px] text-slate-500">
                    {grantedCount} of {PERMISSION_KEYS.length} enabled
                    {permissionsDirty ? " · unsaved changes" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={resetDefaultPermissions}
                    disabled={saving || permissionLockedForEdit}
                  >
                    Defaults
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={selectAllPermissions}
                    disabled={saving || permissionLockedForEdit}
                  >
                    {actorRole === "OWNER" ? "Select all" : "All I can grant"}
                  </Button>
                </div>
              </div>

              {permissionLockedForEdit ? (
                <div className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2.5 text-[11px] leading-relaxed text-amber-900">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    This employee already holds permissions your account does not have, so permissions cannot be changed
                    from your login. Profile and password changes are still allowed.
                  </span>
                </div>
              ) : actorRole === "EMPLOYEE" ? (
                <div className="flex items-start gap-2 border-b border-sky-100 bg-sky-50 px-4 py-2.5 text-[11px] leading-relaxed text-sky-900">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Permissions you do not hold are locked off. Ask the owner if this employee needs wider access.
                  </span>
                </div>
              ) : null}

              <div className="divide-y divide-slate-100">
                {PERMISSION_GROUPS.map((group) => (
                  <div key={group.group} className="px-4 py-3.5">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                      {group.group}
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {group.items.map((meta) => {
                        const key = meta.key;
                        const lockedByActor = actorRole === "EMPLOYEE" && !allowedSet.has(key);
                        const disabled = saving || permissionLockedForEdit || lockedByActor;
                        return (
                          <label
                            key={key}
                            className={cn(
                              "flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors",
                              permissions[key]
                                ? "border-primary/25 bg-primary/[0.035]"
                                : "border-slate-200 bg-white hover:bg-slate-50",
                              disabled && "cursor-not-allowed opacity-70",
                            )}
                          >
                            <Checkbox
                              checked={permissions[key]}
                              onCheckedChange={(value) => togglePermission(key, value === true)}
                              disabled={disabled}
                              className="mt-0.5"
                              aria-label={meta.label}
                            />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                                {meta.label}
                                {lockedByActor ? <Lock className="h-3 w-3 text-slate-400" /> : null}
                              </span>
                              <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                                {meta.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" variant="accent" disabled={saving}>
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : editing ? (
                  <Save className="h-4 w-4" />
                ) : (
                  <UserPlus className="h-4 w-4" />
                )}
                {editing ? "Save changes" : "Create employee"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
