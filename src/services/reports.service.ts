import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { formatDateInput, addDays, addMonths, eachMonth, monthRange, monthKey, startOfMonth, todayDate } from "@/lib/dates";
import { INVOICE_STATUS_LABELS, PAYMENT_METHOD_LABELS, type PaymentMethodValue } from "@/lib/constants";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { decNum } from "@/services/pricing.service";
import { listStockRows } from "@/services/inventory.service";
import { invoiceSummaryInclude, toInvoiceSummaryDTO } from "@/services/customers.service";
import { listExpenses } from "@/services/expense.service";
import type {
  DashboardDataDTO,
  MonthlyPointDTO,
  ProfitAndLossDTO,
  ReportDataDTO,
} from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

const ACTIVE_SQL = Prisma.sql`i.status IN ('FINALIZED', 'PARTIALLY_PAID', 'PAID')`;

function r2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function monthLabel(date: Date): string {
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

async function monthlySeries(from: Date, to: Date, includeProfit: boolean): Promise<MonthlyPointDTO[]> {
  const months = eachMonth(from, to);
  if (months.length === 0) return [];
  const rangeStart = formatDateInput(startOfMonth(from));
  const rangeEnd = formatDateInput(addMonths(startOfMonth(to), 1));

  const invoiceRows = await prisma.$queryRaw<
    Array<{ month: string; revenue: number; cogs: number; invoice_count: number }>
  >(Prisma.sql`
    SELECT to_char(date_trunc('month', i.invoice_date), 'YYYY-MM') AS month,
           COALESCE(SUM(i.taxable_amount), 0)::float8 AS revenue,
           COALESCE(SUM((
             SELECT COALESCE(SUM(ii.cost_amount), 0)
             FROM invoice_items ii WHERE ii.invoice_id = i.id
           )), 0)::float8 AS cogs,
           COUNT(*)::int AS invoice_count
    FROM invoices i
    WHERE ${ACTIVE_SQL} AND i.invoice_date >= ${rangeStart}::date AND i.invoice_date < ${rangeEnd}::date
    GROUP BY 1
  `);

  const paymentRows = await prisma.$queryRaw<Array<{ month: string; collections: number }>>(Prisma.sql`
    SELECT to_char(date_trunc('month', p.payment_date), 'YYYY-MM') AS month,
           COALESCE(SUM(p.amount), 0)::float8 AS collections
    FROM payments p
    WHERE p.party_type = 'CUSTOMER' AND p.payment_date >= ${rangeStart}::date AND p.payment_date < ${rangeEnd}::date
    GROUP BY 1
  `);

  const expenseRows = includeProfit
    ? await prisma.$queryRaw<Array<{ month: string; expenses: number }>>(Prisma.sql`
        SELECT to_char(date_trunc('month', e.expense_date), 'YYYY-MM') AS month,
               COALESCE(SUM(e.amount), 0)::float8 AS expenses
        FROM expenses e
        WHERE e.expense_date >= ${rangeStart}::date AND e.expense_date < ${rangeEnd}::date
        GROUP BY 1
      `)
    : [];

  const invoiceMap = new Map(invoiceRows.map((r) => [r.month, r]));
  const paymentMap = new Map(paymentRows.map((r) => [r.month, r]));
  const expenseMap = new Map(expenseRows.map((r) => [r.month, r]));

  return months.map((monthDate) => {
    const key = monthKey(monthDate);
    const inv = invoiceMap.get(key);
    const pay = paymentMap.get(key);
    const exp = expenseMap.get(key);
    const revenue = r2(inv?.revenue ?? 0);
    const cogs = inv?.cogs ?? 0;
    const grossProfit = includeProfit ? r2(revenue - cogs) : null;
    const expenses = includeProfit ? r2(exp?.expenses ?? 0) : null;
    return {
      month: key,
      label: monthLabel(monthDate),
      revenue,
      collections: r2(pay?.collections ?? 0),
      grossProfit,
      expenses,
      netProfit: includeProfit && grossProfit !== null && expenses !== null ? r2(grossProfit - expenses) : null,
    };
  });
}

export async function getDashboardData(actor: Actor): Promise<DashboardDataDTO> {
  const canViewProfit = hasPermission(actor, "canViewProfit");
  const today = todayDate();
  const { start: monthStart, endExclusive: monthEnd } = monthRange(today);
  const monthStartStr = formatDateInput(monthStart);
  const monthEndStr = formatDateInput(monthEnd);

  const [invoiceAgg, collectionAgg, outstandingAgg, expenseAgg, draftCount, customerCount, materialCount, lowStockRows, recentInvoices] =
    await Promise.all([
      prisma.$queryRaw<Array<{ revenue: number; cogs: number; invoice_count: number }>>(Prisma.sql`
        SELECT COALESCE(SUM(i.taxable_amount), 0)::float8 AS revenue,
               COALESCE(SUM((
                 SELECT COALESCE(SUM(ii.cost_amount), 0)
                 FROM invoice_items ii WHERE ii.invoice_id = i.id
               )), 0)::float8 AS cogs,
               COUNT(*)::int AS invoice_count
        FROM invoices i
        WHERE ${ACTIVE_SQL} AND i.invoice_date >= ${monthStartStr}::date AND i.invoice_date < ${monthEndStr}::date
      `),
      prisma.payment.aggregate({
        where: { partyType: "CUSTOMER", paymentDate: { gte: monthStart, lt: monthEnd } },
        _sum: { amount: true },
      }),
      prisma.invoice.aggregate({
        where: { status: { in: ["FINALIZED", "PARTIALLY_PAID"] } },
        _sum: { outstandingAmount: true },
      }),
      prisma.expense.aggregate({
        where: { expenseDate: { gte: monthStart, lt: monthEnd } },
        _sum: { amount: true },
      }),
      prisma.invoice.count({ where: { status: "DRAFT" } }),
      prisma.customer.count({ where: { isActive: true } }),
      prisma.material.count({ where: { isActive: true } }),
      listStockRows(),
      prisma.invoice.findMany({
        include: invoiceSummaryInclude,
        orderBy: [{ createdAt: "desc" }],
        take: 6,
      }),
    ]);

  const monthInv = invoiceAgg[0] ?? { revenue: 0, cogs: 0, invoice_count: 0 };
  const revenue = r2(monthInv.revenue ?? 0);
  const grossProfit = r2(revenue - (monthInv.cogs ?? 0));
  const collections = r2(decNum(collectionAgg._sum.amount));
  const expenses = r2(decNum(expenseAgg._sum.amount));
  const lowStock = lowStockRows.filter((row) => row.isLowStock);
  const seriesFrom = startOfMonth(addMonths(monthStart, -5));
  const series = await monthlySeries(seriesFrom, monthStart, canViewProfit);

  return {
    canViewProfit,
    monthLabel: monthLabel(monthStart),
    revenueThisMonth: revenue,
    collectionsThisMonth: collections,
    invoicesThisMonth: monthInv.invoice_count ?? 0,
    outstandingTotal: r2(decNum(outstandingAgg._sum.outstandingAmount)),
    grossProfitThisMonth: canViewProfit ? grossProfit : null,
    expensesThisMonth: canViewProfit ? expenses : null,
    netProfitThisMonth: canViewProfit ? r2(grossProfit - expenses) : null,
    customerCount,
    materialCount,
    lowStockCount: lowStock.length,
    draftCount,
    monthlySeries: series,
    recentInvoices: recentInvoices.map(toInvoiceSummaryDTO),
    lowStockItems: lowStock
      .sort((a, b) => a.totalAvailable - b.totalAvailable)
      .slice(0, 6)
      .map((row) => ({
        id: row.materialId,
        code: row.code,
        name: row.name,
        unit: row.unit,
        available: row.totalAvailable,
        minimumStock: row.minimumStock,
      })),
  };
}

export async function getProfitAndLoss(from: Date, to: Date): Promise<ProfitAndLossDTO> {
  const fromStr = formatDateInput(from);
  const toStr = formatDateInput(to);
  const endExclusiveStr = formatDateInput(addDays(to, 1));

  const [invoiceRows, collectionAgg, purchaseAgg, expenseGroups] = await Promise.all([
    prisma.$queryRaw<
      Array<{ revenue: number; cgst: number; sgst: number; igst: number; cogs: number; invoice_count: number }>
    >(Prisma.sql`
      SELECT COALESCE(SUM(i.taxable_amount), 0)::float8 AS revenue,
             COALESCE(SUM(i.cgst_amount), 0)::float8 AS cgst,
             COALESCE(SUM(i.sgst_amount), 0)::float8 AS sgst,
             COALESCE(SUM(i.igst_amount), 0)::float8 AS igst,
             COALESCE(SUM((
               SELECT COALESCE(SUM(ii.cost_amount), 0)
               FROM invoice_items ii WHERE ii.invoice_id = i.id
             )), 0)::float8 AS cogs,
             COUNT(*)::int AS invoice_count
      FROM invoices i
      WHERE ${ACTIVE_SQL} AND i.invoice_date >= ${fromStr}::date AND i.invoice_date < ${endExclusiveStr}::date
    `),
    prisma.payment.aggregate({
      where: { partyType: "CUSTOMER", paymentDate: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    prisma.purchase.aggregate({
      where: { status: "RECEIVED", purchaseDate: { gte: from, lte: to } },
      _sum: { grandTotal: true },
    }),
    prisma.expense.groupBy({
      by: ["expenseCategory"],
      where: { expenseDate: { gte: from, lte: to } },
      _sum: { amount: true },
      orderBy: { _sum: { amount: "desc" } },
    }),
  ]);

  const inv = invoiceRows[0] ?? { revenue: 0, cgst: 0, sgst: 0, igst: 0, cogs: 0, invoice_count: 0 };
  const revenue = r2(inv.revenue ?? 0);
  const cgst = r2(inv.cgst ?? 0);
  const sgst = r2(inv.sgst ?? 0);
  const igst = r2(inv.igst ?? 0);
  const gstCollected = r2(cgst + sgst + igst);
  const cogs = r2(inv.cogs ?? 0);
  const grossProfit = r2(revenue - cogs);
  const expensesByCategory = expenseGroups.map((g) => ({
    category: g.expenseCategory,
    amount: r2(decNum(g._sum.amount)),
  }));
  const totalExpenses = r2(expensesByCategory.reduce((acc, e) => acc + e.amount, 0));
  const netProfit = r2(grossProfit - totalExpenses);

  return {
    from: fromStr,
    to: toStr,
    revenue,
    cgst,
    sgst,
    igst,
    gstCollected,
    totalSales: r2(revenue + gstCollected),
    cogs,
    grossProfit,
    grossMarginPercent: revenue > 0 ? r2((grossProfit / revenue) * 100) : 0,
    expensesByCategory,
    totalExpenses,
    netProfit,
    netMarginPercent: revenue > 0 ? r2((netProfit / revenue) * 100) : 0,
    collections: r2(decNum(collectionAgg._sum.amount)),
    purchases: r2(decNum(purchaseAgg._sum.grandTotal)),
    invoiceCount: inv.invoice_count ?? 0,
  };
}

export async function getReceivablesTotal(): Promise<number> {
  const agg = await prisma.invoice.aggregate({
    where: { status: { in: ["FINALIZED", "PARTIALLY_PAID"] } },
    _sum: { outstandingAmount: true },
  });
  return r2(decNum(agg._sum.outstandingAmount));
}

/** Full P&L + analytics report for the reports page and Excel export. */
export async function getReportData(actor: Actor, from: Date, to: Date): Promise<ReportDataDTO> {
  if (!hasPermission(actor, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view financial reports.");
  }
  if (from > to) throw new ApiError(422, "The 'from' date must be on or before the 'to' date.");
  const fromStr = formatDateInput(from);
  const toStr = formatDateInput(to);
  const endExclusiveStr = formatDateInput(addDays(to, 1));

  const [pnl, monthly, receivablesTotal, gstRows, customerGroups, materialRows, invoiceRows, expenseRows, paymentGroups] =
    await Promise.all([
      getProfitAndLoss(from, to),
      monthlySeries(from, to, true),
      getReceivablesTotal(),
      prisma.$queryRaw<
        Array<{ rate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }>
      >(Prisma.sql`
        SELECT ii.gst_percentage::float8 AS rate,
               COALESCE(SUM(ii.taxable_amount), 0)::float8 AS taxable,
               COALESCE(SUM(ii.cgst_amount), 0)::float8 AS cgst,
               COALESCE(SUM(ii.sgst_amount), 0)::float8 AS sgst,
               COALESCE(SUM(ii.igst_amount), 0)::float8 AS igst,
               COALESCE(SUM(ii.cgst_amount + ii.sgst_amount + ii.igst_amount), 0)::float8 AS tax
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        WHERE ${ACTIVE_SQL} AND i.invoice_date >= ${fromStr}::date AND i.invoice_date < ${endExclusiveStr}::date
        GROUP BY ii.gst_percentage
        ORDER BY ii.gst_percentage
      `),
      prisma.invoice.groupBy({
        by: ["customerId"],
        where: {
          status: { in: ["FINALIZED", "PARTIALLY_PAID", "PAID"] },
          invoiceDate: { gte: from, lte: to },
        },
        _sum: { taxableAmount: true, grandTotal: true },
        orderBy: { _sum: { taxableAmount: "desc" } },
        take: 5,
      }),
      prisma.$queryRaw<
        Array<{ materialId: string; name: string; unit: string; quantity: number; revenue: number; cost: number }>
      >(Prisma.sql`
        SELECT ii.material_id AS "materialId", m.name, m.unit,
               COALESCE(SUM(ii.quantity), 0)::float8 AS quantity,
               COALESCE(SUM(ii.taxable_amount), 0)::float8 AS revenue,
               COALESCE(SUM(ii.cost_amount), 0)::float8 AS cost
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        JOIN materials m ON m.id = ii.material_id
        WHERE ${ACTIVE_SQL} AND i.invoice_date >= ${fromStr}::date AND i.invoice_date < ${endExclusiveStr}::date
        GROUP BY ii.material_id, m.name, m.unit
        ORDER BY revenue DESC
        LIMIT 8
      `),
      prisma.invoice.findMany({
        where: {
          status: { in: ["FINALIZED", "PARTIALLY_PAID", "PAID"] },
          invoiceDate: { gte: from, lte: to },
        },
        include: invoiceSummaryInclude,
        orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
      }),
      listExpenses({ from, to, limit: 500 }),
      prisma.payment.groupBy({
        by: ["paymentMethod"],
        where: { partyType: "CUSTOMER", paymentDate: { gte: from, lte: to } },
        _sum: { amount: true },
      }),
    ]);

  const customerNames = customerGroups.length
    ? await prisma.customer.findMany({
        where: { id: { in: customerGroups.map((c) => c.customerId) } },
        select: { id: true, name: true },
      })
    : [];
  const nameMap = new Map(customerNames.map((c) => [c.id, c.name]));
  const outstandingByCustomer = customerGroups.length
    ? await prisma.invoice.groupBy({
        by: ["customerId"],
        where: {
          customerId: { in: customerGroups.map((c) => c.customerId) },
          status: { in: ["FINALIZED", "PARTIALLY_PAID"] },
        },
        _sum: { outstandingAmount: true },
      })
    : [];
  const outstandingMap = new Map(outstandingByCustomer.map((o) => [o.customerId, decNum(o._sum.outstandingAmount)]));

  return {
    from: fromStr,
    to: toStr,
    pnl,
    monthly,
    receivablesTotal,
    gstSummary: gstRows.map((row) => ({
      rate: row.rate,
      taxableValue: r2(row.taxable),
      cgst: r2(row.cgst),
      sgst: r2(row.sgst),
      igst: r2(row.igst),
      tax: r2(row.tax),
    })),
    topCustomers: customerGroups.map((c) => ({
      customerId: c.customerId,
      name: nameMap.get(c.customerId) ?? "Unknown",
      revenue: r2(decNum(c._sum.taxableAmount)),
      outstanding: r2(outstandingMap.get(c.customerId) ?? 0),
    })),
    topMaterials: materialRows.map((m) => ({
      materialId: m.materialId,
      name: m.name,
      unit: m.unit,
      quantity: r2(m.quantity),
      revenue: r2(m.revenue),
      profit: r2(m.revenue - m.cost),
    })),
    invoices: invoiceRows.map(toInvoiceSummaryDTO),
    expenseRows,
    paymentsTotalByMethod: paymentGroups
      .map((g) => ({
        method: PAYMENT_METHOD_LABELS[g.paymentMethod as PaymentMethodValue] ?? g.paymentMethod,
        amount: r2(decNum(g._sum.amount)),
      }))
      .sort((a, b) => b.amount - a.amount),
  };
}

export function defaultReportRange(): { from: Date; to: Date } {
  const today = todayDate();
  const month = today.getUTCMonth() + 1;
  const year = today.getUTCFullYear();
  // Indian financial year starts in April.
  const fyStartYear = month >= 4 ? year : year - 1;
  const from = new Date(Date.UTC(fyStartYear, 3, 1));
  return { from, to: today };
}
