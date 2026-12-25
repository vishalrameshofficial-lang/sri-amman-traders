"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Filter,
  Loader2,
  RefreshCw,
  ScrollText,
  Search,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { AuditLogDTO } from "@/types";
import { apiRequest, errorMessage } from "@/lib/client";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const ENTITY_TYPE_LABELS: Record<string, string> = {
  CompanySettings: "Company Settings",
  Customer: "Customer",
  CustomerPrice: "Customer Price",
  Expense: "Expense",
  File: "File / Upload",
  Invoice: "Invoice",
  Material: "Material",
  MaterialPrice: "Material Price",
  Payment: "Payment",
  Purchase: "Purchase",
  StockBalance: "Stock / Inventory",
  Supplier: "Supplier",
  User: "User / Employee",
  Warehouse: "Warehouse",
};

const ENTITY_TYPES = Object.keys(ENTITY_TYPE_LABELS).sort((a, b) =>
  ENTITY_TYPE_LABELS[a].localeCompare(ENTITY_TYPE_LABELS[b]),
);

const LIMIT_OPTIONS = [50, 100, 200, 300, 500];

function actionVariant(action: string): BadgeProps["variant"] {
  if (/(CANCELLED|DELETED|FAILED|DEACTIVATED)/.test(action)) return "destructive";
  if (/(FINALIZED|RECORDED|CREATED|SUCCESS)/.test(action)) return "success";
  if (/(UPDATED|ADJUSTED|SET|SCHEDULED|UPLOADED)/.test(action)) return "info";
  if (/(LOGIN|LOGOUT)/.test(action)) return "outline";
  return "muted";
}

function prettyJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function changedSummary(log: AuditLogDTO): string {
  const before = asRecord(log.oldValue);
  const after = asRecord(log.newValue);
  if (!before && !after) return "Event recorded";
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  if (keys.length === 0) return "Event recorded";
  const changed = keys.filter(
    (key) => JSON.stringify(before?.[key] ?? null) !== JSON.stringify(after?.[key] ?? null),
  );
  const list = changed.length > 0 ? changed : keys;
  const shown = list.slice(0, 3).join(", ");
  return list.length > 3 ? `${shown} +${list.length - 3} more` : shown;
}

type AppliedFilters = { limit: number; entityType: string; action: string };

export function AuditClient() {
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [limitInput, setLimitInput] = useState("200");
  const [entityTypeInput, setEntityTypeInput] = useState("");
  const [actionInput, setActionInput] = useState("");
  const [applied, setApplied] = useState<AppliedFilters>({ limit: 200, entityType: "", action: "" });
  const [search, setSearch] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(applied.limit));
      if (applied.entityType) params.set("entityType", applied.entityType);
      if (applied.action) params.set("action", applied.action);
      const data = await apiRequest<{ logs: AuditLogDTO[] }>(`/api/audit?${params.toString()}`);
      setLogs(data.logs);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [applied]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return logs;
    return logs.filter(
      (log) =>
        log.action.toLowerCase().includes(needle) ||
        log.entityType.toLowerCase().includes(needle) ||
        (ENTITY_TYPE_LABELS[log.entityType] ?? "").toLowerCase().includes(needle) ||
        (log.entityId ?? "").toLowerCase().includes(needle) ||
        (log.userName ?? "system").toLowerCase().includes(needle),
    );
  }, [logs, search]);

  const stats = useMemo(() => {
    const actors = new Set<string>();
    const entities = new Set<string>();
    for (const log of filtered) {
      actors.add(log.userName ?? "System");
      entities.add(log.entityType);
    }
    return {
      count: filtered.length,
      totalLoaded: logs.length,
      actors: actors.size,
      entities: entities.size,
      latest: filtered[0]?.createdAt ?? null,
    };
  }, [filtered, logs.length]);

  const filtersActive = Boolean(applied.entityType || applied.action);
  const hasUnapplied =
    Number(limitInput) !== applied.limit ||
    entityTypeInput !== applied.entityType ||
    actionInput.trim() !== applied.action;

  function handleApply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setExpandedId(null);
    setApplied({
      limit: Number(limitInput) || 200,
      entityType: entityTypeInput,
      action: actionInput.trim(),
    });
  }

  function handleClear() {
    setLimitInput("200");
    setEntityTypeInput("");
    setActionInput("");
    setSearch("");
    setExpandedId(null);
    setApplied({ limit: 200, entityType: "", action: "" });
  }

  async function copyJson(value: unknown, label: string) {
    try {
      await navigator.clipboard.writeText(prettyJson(value));
      toast.success(`${label} copied as JSON.`);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights & Admin"
        title="Audit Log"
        description="An append-only trail of important actions across the ERP — who did what, when, and the before/after values for each change."
        actions={
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setExpandedId(null);
              void load();
            }}
            disabled={loading}
          >
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} /> Refresh
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Events shown"
          value={String(stats.count)}
          hint={
            stats.totalLoaded !== stats.count
              ? `${stats.totalLoaded} loaded before local search`
              : `Latest ${applied.limit} events limit`
          }
          icon={ScrollText}
          tone="navy"
        />
        <KpiCard
          label="Actors"
          value={String(stats.actors)}
          hint="Distinct users in the current view"
          icon={Users}
          tone="amber"
        />
        <KpiCard
          label="Entity types"
          value={String(stats.entities)}
          hint="Areas of the system touched"
          icon={Database}
          tone="sky"
        />
        <KpiCard
          label="Latest event"
          value={stats.latest ? formatRelative(stats.latest) : "—"}
          hint={stats.latest ? formatDateTime(stats.latest) : "No events recorded yet"}
          icon={Clock}
          tone="emerald"
        />
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-500">
        <ScrollText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
        <span>
          Audit entries are written inside the same database transaction as the action they describe — if the action
          rolls back, so does its log. Logins, invoice finalization and cancellation, price changes, stock adjustments,
          payments, expenses, employee changes and settings updates are all recorded. Logs cannot be edited or deleted
          from the application.
        </span>
      </div>

      <Card>
        <CardContent className="p-0">
          <form onSubmit={handleApply} className="border-b border-slate-100 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-[150px] space-y-1">
                <Label htmlFor="audit-entity" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Entity type
                </Label>
                <Select
                  id="audit-entity"
                  value={entityTypeInput}
                  onChange={(event) => setEntityTypeInput(event.target.value)}
                  className="h-9 text-xs"
                  disabled={loading}
                >
                  <option value="">All entities</option>
                  {ENTITY_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {ENTITY_TYPE_LABELS[type] ?? type}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="min-w-[200px] flex-1 space-y-1 sm:max-w-xs">
                <Label htmlFor="audit-action" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Action contains
                </Label>
                <Input
                  id="audit-action"
                  value={actionInput}
                  onChange={(event) => setActionInput(event.target.value)}
                  placeholder="e.g. INVOICE_FINALIZED, LOGIN, PRICE"
                  maxLength={80}
                  className="h-9 text-xs"
                  disabled={loading}
                />
              </div>
              <div className="w-[120px] space-y-1">
                <Label htmlFor="audit-limit" className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Show latest
                </Label>
                <Select
                  id="audit-limit"
                  value={limitInput}
                  onChange={(event) => setLimitInput(event.target.value)}
                  className="h-9 text-xs"
                  disabled={loading}
                >
                  {LIMIT_OPTIONS.map((value) => (
                    <option key={value} value={String(value)}>
                      {value} events
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="submit" size="sm" variant="default" className="h-9" disabled={loading}>
                {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Filter className="h-3.5 w-3.5" />}
                Apply filters
              </Button>
              {filtersActive || hasUnapplied || search ? (
                <Button type="button" size="sm" variant="ghost" className="h-9" onClick={handleClear} disabled={loading}>
                  <X className="h-3.5 w-3.5" /> Clear
                </Button>
              ) : null}
            </div>
            {filtersActive ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span className="font-bold uppercase tracking-wider text-slate-400">Active:</span>
                {applied.entityType ? (
                  <Badge variant="navy">Entity: {ENTITY_TYPE_LABELS[applied.entityType] ?? applied.entityType}</Badge>
                ) : null}
                {applied.action ? <Badge variant="info">Action contains: {applied.action}</Badge> : null}
                <Badge variant="outline">Latest {applied.limit}</Badge>
              </div>
            ) : null}
          </form>

          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter loaded events by user, entity id or action"
                className="h-9 pl-9 text-xs"
                aria-label="Filter loaded audit events"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Showing {filtered.length} of {logs.length} loaded event{logs.length === 1 ? "" : "s"} · newest first.
              Older events may exist beyond the selected limit.
            </p>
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

          {loading && logs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading audit events...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={ScrollText}
                title={logs.length === 0 ? "No audit events found" : "No events match these filters"}
                description={
                  logs.length === 0
                    ? filtersActive
                      ? "Try clearing the entity or action filters to view more events."
                      : "Actions performed in the ERP will be recorded here automatically."
                    : "Try changing the local search, entity type or action filter."
                }
                action={
                  filtersActive || search ? (
                    <Button type="button" variant="outline" onClick={handleClear}>
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1040px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 pl-4" />
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead className="pr-5">Changed fields</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((log) => {
                  const expanded = expandedId === log.id;
                  return (
                    <FragmentRow
                      key={log.id}
                      log={log}
                      expanded={expanded}
                      onToggle={() => setExpandedId(expanded ? null : log.id)}
                      onCopy={copyJson}
                    />
                  );
                })}
                {filtered.length === 0 && !loading ? (
                  <TableEmpty colSpan={6}>No audit events match the current filters.</TableEmpty>
                ) : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Audit log access is restricted to the owner. Event payloads may contain commercial information such as purchase
        costs and profit figures — handle exports and screenshots accordingly.
      </p>
    </div>
  );
}

function FragmentRow({
  log,
  expanded,
  onToggle,
  onCopy,
}: {
  log: AuditLogDTO;
  expanded: boolean;
  onToggle: () => void;
  onCopy: (value: unknown, label: string) => Promise<void>;
}) {
  return (
    <>
      <TableRow className={cn(expanded && "border-b-0 bg-slate-50/60 hover:bg-slate-50/60")}>
        <TableCell className="pl-4">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse audit event details" : "Expand audit event details"}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        </TableCell>
        <TableCell className="whitespace-nowrap">
          <p className="text-xs font-semibold text-slate-700">{formatDateTime(log.createdAt)}</p>
          <p className="text-[10px] text-slate-400">{formatRelative(log.createdAt)}</p>
        </TableCell>
        <TableCell>
          <p className="text-[13px] font-semibold text-slate-800">{log.userName ?? "System"}</p>
          <p className="max-w-[150px] truncate text-[10px] text-slate-400" title={log.userId ?? undefined}>
            {log.userId ?? "No actor"}
          </p>
        </TableCell>
        <TableCell>
          <Badge variant={actionVariant(log.action)} className="font-mono text-[10px] tracking-tight">
            {log.action}
          </Badge>
        </TableCell>
        <TableCell>
          <p className="text-xs font-semibold text-slate-700">
            {ENTITY_TYPE_LABELS[log.entityType] ?? log.entityType}
          </p>
          <p className="max-w-[170px] truncate font-mono text-[10px] text-slate-400" title={log.entityId ?? undefined}>
            {log.entityId ?? "—"}
          </p>
        </TableCell>
        <TableCell className="max-w-[240px] whitespace-normal text-xs text-slate-500">
          {changedSummary(log)}
        </TableCell>
      </TableRow>
      {expanded ? (
        <TableRow className="bg-slate-50/60 hover:bg-slate-50/60">
          <TableCell colSpan={6} className="px-4 pb-4 pt-0">
            <div className="ml-8 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  Log <span className="font-mono text-slate-600">{log.id}</span> · Entity{" "}
                  <span className="font-semibold text-slate-700">{log.entityType}</span>
                  {log.entityId ? (
                    <>
                      {" "}
                      · ID <span className="font-mono text-slate-600">{log.entityId}</span>
                    </>
                  ) : null}
                </span>
                <span>{formatDateTime(log.createdAt)}</span>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Before</span>
                    <button
                      type="button"
                      onClick={() => void onCopy(log.oldValue, "Before value")}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-bold text-slate-500 transition-colors hover:bg-white hover:text-slate-800"
                    >
                      <Copy className="h-3 w-3" /> Copy JSON
                    </button>
                  </div>
                  {log.oldValue === null || log.oldValue === undefined ? (
                    <p className="px-3 py-4 text-xs italic text-slate-400">No previous value recorded for this event.</p>
                  ) : (
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words bg-white px-3 py-3 font-mono text-[11px] leading-relaxed text-slate-700">
                      {prettyJson(log.oldValue)}
                    </pre>
                  )}
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">After</span>
                    <button
                      type="button"
                      onClick={() => void onCopy(log.newValue, "After value")}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-bold text-slate-500 transition-colors hover:bg-white hover:text-slate-800"
                    >
                      <Copy className="h-3 w-3" /> Copy JSON
                    </button>
                  </div>
                  {log.newValue === null || log.newValue === undefined ? (
                    <p className="px-3 py-4 text-xs italic text-slate-400">No new value recorded for this event.</p>
                  ) : (
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words bg-white px-3 py-3 font-mono text-[11px] leading-relaxed text-slate-700">
                      {prettyJson(log.newValue)}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
