"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  ExternalLink,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  UploadCloud,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ExpenseDTO } from "@/types";
import { apiRequest, errorMessage, uploadFile } from "@/lib/client";
import { formatDateInput, formatDateTime, formatMoney, todayDate } from "@/lib/format";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethodValue,
} from "@/lib/constants";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { KpiCard } from "@/components/kpi-card";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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

const ALLOWED_RECEIPT_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

export function ExpensesClient({ canManage }: { canManage: boolean }) {
  const [expenses, setExpenses] = useState<ExpenseDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [expenseCategory, setExpenseCategory] = useState(DEFAULT_EXPENSE_CATEGORIES[0] ?? "");
  const [customCategory, setCustomCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayDate());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodValue>("CASH");
  const [receiptKey, setReceiptKey] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (from && to && from > to) {
      setError("The 'from' date must be on or before the 'to' date.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const query = params.toString();
      const data = await apiRequest<{ expenses: ExpenseDTO[] }>(
        `/api/expenses${query ? `?${query}` : ""}`,
      );
      setExpenses(data.expenses);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  const categoryOptions = useMemo(() => {
    const values = new Set<string>(DEFAULT_EXPENSE_CATEGORIES);
    for (const expense of expenses) values.add(expense.expenseCategory);
    return Array.from(values);
  }, [expenses]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return expenses.filter((expense) => {
      if (categoryFilter !== "ALL" && expense.expenseCategory !== categoryFilter) return false;
      if (!needle) return true;
      return (
        expense.expenseCategory.toLowerCase().includes(needle) ||
        expense.description.toLowerCase().includes(needle) ||
        (PAYMENT_METHOD_LABELS[expense.paymentMethod] ?? expense.paymentMethod)
          .toLowerCase()
          .includes(needle) ||
        expense.createdByName.toLowerCase().includes(needle) ||
        (expense.receiptName ?? "").toLowerCase().includes(needle)
      );
    });
  }, [expenses, search, categoryFilter]);

  const stats = useMemo(() => {
    const total = filtered.reduce((sum, expense) => sum + expense.amount, 0);
    const byCategory = new Map<string, number>();
    for (const expense of filtered) {
      byCategory.set(expense.expenseCategory, (byCategory.get(expense.expenseCategory) ?? 0) + expense.amount);
    }
    const top = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1])[0];
    const monthPrefix = todayDate().slice(0, 7);
    const thisMonth = filtered
      .filter((expense) => expense.expenseDate.startsWith(monthPrefix))
      .reduce((sum, expense) => sum + expense.amount, 0);
    return {
      total,
      count: filtered.length,
      topCategory: top ? top[0] : null,
      topAmount: top ? top[1] : 0,
      thisMonth,
      withReceipts: filtered.filter((expense) => Boolean(expense.receiptKey)).length,
    };
  }, [filtered]);

  function openForm() {
    if (!canManage) return;
    setExpenseCategory(DEFAULT_EXPENSE_CATEGORIES[0] ?? "");
    setCustomCategory("");
    setDescription("");
    setAmount("");
    setExpenseDate(todayDate());
    setPaymentMethod("CASH");
    setReceiptKey("");
    setReceiptName("");
    setFormError(null);
    setFormOpen(true);
  }

  async function handleReceiptFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFormError(null);
    if (!ALLOWED_RECEIPT_TYPES.includes(file.type)) {
      setFormError("Receipt must be a PDF, PNG, JPG or WEBP file.");
      event.target.value = "";
      return;
    }
    if (file.size > MAX_RECEIPT_BYTES) {
      setFormError("Receipt is too large. Maximum allowed size is 10 MB.");
      event.target.value = "";
      return;
    }
    setReceiptUploading(true);
    try {
      const uploaded = await uploadFile("receipts", file);
      setReceiptKey(uploaded.key);
      setReceiptName(uploaded.name);
      toast.success("Receipt uploaded.");
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setReceiptUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || receiptUploading) return;
    setFormError(null);
    const category = expenseCategory === "__CUSTOM__" ? customCategory.trim() : expenseCategory.trim();
    if (!category) return setFormError("Choose or enter an expense category.");
    if (category.length > 80) return setFormError("Category must be at most 80 characters.");
    if (!description.trim()) return setFormError("Enter a description for this expense.");
    const numericAmount = Number(amount);
    if (amount.trim() === "" || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return setFormError("Enter an amount greater than zero.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate)) return setFormError("Choose a valid expense date.");

    setSaving(true);
    try {
      await apiRequest<{ expense: ExpenseDTO }>("/api/expenses", {
        method: "POST",
        body: {
          expenseCategory: category,
          description: description.trim(),
          amount: numericAmount,
          expenseDate,
          paymentMethod,
          ...(receiptKey ? { receiptKey, receiptName: receiptName || "Receipt" } : {}),
        },
      });
      toast.success("Expense recorded.");
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(expense: ExpenseDTO) {
    if (!canManage || deletingId) return;
    const confirmed = window.confirm(
      `Delete this expense of ${formatMoney(expense.amount)} (${expense.expenseCategory}) dated ${formatDateInput(expense.expenseDate)}? This cannot be undone.`,
    );
    if (!confirmed) return;
    setDeletingId(expense.id);
    try {
      await apiRequest(`/api/expenses/${expense.id}`, { method: "DELETE" });
      toast.success("Expense deleted.");
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const rangeInvalid = Boolean(from && to && from > to);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Operations"
        title="Business Expenses"
        description="Record operating outgoings such as freight, rent, salaries and utilities with optional receipts. Expenses are deducted from gross profit in financial reports."
        actions={
          canManage ? (
            <Button type="button" variant="accent" onClick={openForm}>
              <Plus className="h-4 w-4" /> Record expense
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Expenses in view"
          value={formatMoney(stats.total)}
          hint={`${stats.count} entr${stats.count === 1 ? "y" : "ies"} matching filters`}
          icon={TrendingDown}
          tone="rose"
        />
        <KpiCard
          label="This month"
          value={formatMoney(stats.thisMonth)}
          hint="Expenses dated in the current month"
          icon={CalendarDays}
          tone="amber"
        />
        <KpiCard
          label="Top category"
          value={stats.topCategory ?? "—"}
          hint={stats.topCategory ? `${formatMoney(stats.topAmount)} in current view` : "No expenses to summarise"}
          icon={Wallet}
          tone="navy"
        />
        <KpiCard
          label="Receipts attached"
          value={String(stats.withReceipts)}
          hint={`of ${stats.count} expense${stats.count === 1 ? "" : "s"} in view`}
          icon={Paperclip}
          tone="emerald"
        />
      </div>

      {!canManage ? (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs leading-relaxed text-sky-900">
          You have read-only access to expenses. Recording or deleting expenses requires the &ldquo;Manage
          expenses&rdquo; permission.
        </div>
      ) : null}

      <Card>
        <CardContent className="p-0">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search category, description, receipt"
                  className="h-9 pl-9"
                  aria-label="Search expenses"
                />
              </div>
              <Select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className="h-9 w-[190px] text-xs"
                aria-label="Filter by category"
              >
                <option value="ALL">All categories</option>
                {categoryOptions.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-9 w-[142px] text-xs"
                aria-label="From date"
                title="From date"
              />
              <span className="text-xs text-slate-400">to</span>
              <Input
                type="date"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="h-9 w-[142px] text-xs"
                aria-label="To date"
                title="To date"
              />
              {(from || to || categoryFilter !== "ALL") ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFrom("");
                    setTo("");
                    setCategoryFilter("ALL");
                  }}
                >
                  <X className="h-3.5 w-3.5" /> Clear
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void load()}
                disabled={loading || rangeInvalid}
                aria-label="Refresh expenses"
              >
                <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              </Button>
            </div>
          </div>

          {rangeInvalid ? (
            <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700">
              The &ldquo;from&rdquo; date is after the &ldquo;to&rdquo; date. Adjust the range to load expenses.
            </div>
          ) : null}

          {error ? (
            <div className="p-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                <span>{error}</span>
                <Button size="sm" variant="outline" onClick={() => void load()} disabled={rangeInvalid}>
                  Retry
                </Button>
              </div>
            </div>
          ) : null}

          {loading && expenses.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading expenses...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={Receipt}
                title={expenses.length === 0 ? "No expenses recorded" : "No expenses match these filters"}
                description={
                  expenses.length === 0
                    ? canManage
                      ? "Record operating costs like freight, rent or salaries. Attach a receipt PDF or photo for your records."
                      : "Expenses recorded by the team will appear here."
                    : "Try clearing the search, category or date-range filters."
                }
                action={
                  expenses.length === 0 && canManage ? (
                    <Button type="button" variant="accent" onClick={openForm}>
                      <Plus className="h-4 w-4" /> Record expense
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table className="min-w-[1040px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead>Receipt</TableHead>
                  <TableHead>Recorded by</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((expense) => (
                  <TableRow key={expense.id}>
                    <TableCell className="whitespace-nowrap text-slate-600">
                      {formatDateInput(expense.expenseDate)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="navy">{expense.expenseCategory}</Badge>
                    </TableCell>
                    <TableCell className="max-w-[300px] whitespace-normal">
                      <p className="text-[13px] font-medium leading-snug text-slate-800">{expense.description}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-slate-600">
                      {PAYMENT_METHOD_LABELS[expense.paymentMethod] ?? expense.paymentMethod}
                    </TableCell>
                    <TableCell>
                      {expense.receiptKey ? (
                        <a
                          href={`/api/files?key=${encodeURIComponent(expense.receiptKey)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                          title={expense.receiptName ?? "View receipt"}
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span className="max-w-[160px] truncate">{expense.receiptName ?? "View receipt"}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-xs text-slate-400">None</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">
                      <p>{expense.createdByName}</p>
                      <p className="text-[10px] text-slate-400">{formatDateTime(expense.createdAt)}</p>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right font-bold tabular-nums text-slate-900">
                      {formatMoney(expense.amount)}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          onClick={() => void handleDelete(expense)}
                          disabled={deletingId !== null}
                        >
                          {deletingId === expense.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          Delete
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
                {filtered.length === 0 && !loading ? (
                  <TableEmpty colSpan={canManage ? 8 : 7}>No expenses match the current filters.</TableEmpty>
                ) : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Showing {filtered.length} of {expenses.length} expense{expenses.length === 1 ? "" : "s"} loaded
        {from || to
          ? ` for ${from ? formatDateInput(from) : "the beginning"} to ${to ? formatDateInput(to) : "today"}`
          : ""}
        . Expense amounts are operating costs and are reported separately from material purchases and GST.
      </p>

      {/* Record expense dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => { if (!saving && !receiptUploading) setFormOpen(open); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Record expense</DialogTitle>
            <DialogDescription>
              Add an operating expense. Attach a bill or receipt (PDF or photo) to keep supporting documents with the entry.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {formError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {formError}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="expense-category">Category *</Label>
                <Select
                  id="expense-category"
                  value={expenseCategory}
                  onChange={(event) => setExpenseCategory(event.target.value)}
                  disabled={saving}
                >
                  {DEFAULT_EXPENSE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                  <option value="__CUSTOM__">Other (custom category)…</option>
                </Select>
                {expenseCategory === "__CUSTOM__" ? (
                  <Input
                    value={customCategory}
                    onChange={(event) => setCustomCategory(event.target.value)}
                    placeholder="Enter category name"
                    maxLength={80}
                    disabled={saving}
                    aria-label="Custom category"
                    className="mt-1.5"
                  />
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-date">Expense date *</Label>
                <Input
                  id="expense-date"
                  type="date"
                  value={expenseDate}
                  onChange={(event) => setExpenseDate(event.target.value)}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="expense-description">Description *</Label>
                <Textarea
                  id="expense-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="e.g. Lorry freight for Chennai delivery"
                  maxLength={400}
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-amount">Amount (₹) *</Label>
                <Input
                  id="expense-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  disabled={saving}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-method">Paid via *</Label>
                <Select
                  id="expense-method"
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value as PaymentMethodValue)}
                  disabled={saving}
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="expense-receipt">Receipt / bill (optional)</Label>
                {receiptKey ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    <span className="flex min-w-0 items-center gap-2">
                      <Paperclip className="h-3.5 w-3.5 shrink-0" />
                      <a
                        href={`/api/files?key=${encodeURIComponent(receiptKey)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate font-bold hover:underline"
                      >
                        {receiptName || "Uploaded receipt"}
                      </a>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptKey("");
                        setReceiptName("");
                      }}
                      disabled={saving}
                      className="inline-flex items-center gap-1 font-bold text-emerald-800 hover:underline disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3.5 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50",
                          (saving || receiptUploading) && "pointer-events-none opacity-50",
                        )}
                      >
                        {receiptUploading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <UploadCloud className="h-3.5 w-3.5" />
                        )}
                        {receiptUploading ? "Uploading..." : "Upload receipt"}
                        <input
                          ref={fileInputRef}
                          id="expense-receipt"
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
                          className="sr-only"
                          onChange={(event) => void handleReceiptFile(event)}
                          disabled={saving || receiptUploading}
                        />
                      </label>
                      <span className="text-[11px] leading-relaxed text-slate-500">
                        PDF, PNG, JPG or WEBP · up to 10 MB · stored privately
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving || receiptUploading}
              >
                Cancel
              </Button>
              <Button type="submit" variant="accent" disabled={saving || receiptUploading}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
                Save expense
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
