import { Prisma, type Customer } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput } from "@/lib/dates";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { resolveStateUpdate } from "@/lib/state";
import { customerSchema, customerUpdateSchema } from "@/lib/validation";
import { decNum } from "@/services/pricing.service";
import type {
  CustomerDTO,
  CustomerDetailDTO,
  CustomerOptionDTO,
  CustomerPriceDTO,
  InvoiceSummaryDTO,
  PaymentDTO,
} from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

export const ACTIVE_INVOICE_STATUSES = ["FINALIZED", "PARTIALLY_PAID", "PAID"] as const;

type CustomerStats = {
  invoiceCount?: number;
  totalBusiness?: number;
  outstanding?: number;
  advance?: number;
};

export function toCustomerDTO(customer: Customer, stats: CustomerStats = {}): CustomerDTO {
  return {
    id: customer.id,
    name: customer.name,
    companyName: customer.companyName,
    phone: customer.phone,
    email: customer.email,
    gstin: customer.gstin,
    billingAddress: customer.billingAddress,
    shippingAddress: customer.shippingAddress,
    state: customer.state,
    stateCode: customer.stateCode,
    creditLimit: decNum(customer.creditLimit),
    isActive: customer.isActive,
    createdAt: customer.createdAt.toISOString(),
    ...stats,
  };
}

export const invoiceSummaryInclude = {
  customer: { select: { name: true, companyName: true, gstin: true, phone: true } },
  creator: { select: { name: true } },
} satisfies Prisma.InvoiceInclude;

export type InvoiceForSummary = Prisma.InvoiceGetPayload<{ include: typeof invoiceSummaryInclude }>;

export function toInvoiceSummaryDTO(inv: InvoiceForSummary): InvoiceSummaryDTO {
  return {
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    financialYear: inv.financialYear,
    customerId: inv.customerId,
    customerName: inv.customer.name,
    customerCompanyName: inv.customer.companyName,
    customerGstin: inv.customer.gstin,
    customerPhone: inv.customer.phone,
    invoiceDate: formatDateInput(inv.invoiceDate),
    dueDate: inv.dueDate ? formatDateInput(inv.dueDate) : null,
    supplyType: inv.supplyType,
    taxableAmount: decNum(inv.taxableAmount),
    discountTotal: decNum(inv.discountTotal),
    cgstAmount: decNum(inv.cgstAmount),
    sgstAmount: decNum(inv.sgstAmount),
    igstAmount: decNum(inv.igstAmount),
    taxTotal: decNum(inv.taxTotal),
    grandTotal: decNum(inv.grandTotal),
    paidAmount: decNum(inv.paidAmount),
    outstandingAmount: decNum(inv.outstandingAmount),
    status: inv.status,
    createdBy: inv.createdBy,
    createdByName: inv.creator.name,
    finalizedAt: inv.finalizedAt ? inv.finalizedAt.toISOString() : null,
    cancelledAt: inv.cancelledAt ? inv.cancelledAt.toISOString() : null,
    createdAt: inv.createdAt.toISOString(),
  };
}

export async function mapPayments(
  payments: Array<
    Prisma.PaymentGetPayload<{
      include: {
        creator: { select: { name: true } };
        allocations: { include: { invoice: { select: { invoiceNumber: true } } } };
      };
    }>
  >,
): Promise<PaymentDTO[]> {
  const customerIds = Array.from(new Set(payments.filter((p) => p.partyType === "CUSTOMER").map((p) => p.partyId)));
  const supplierIds = Array.from(new Set(payments.filter((p) => p.partyType === "SUPPLIER").map((p) => p.partyId)));
  const [customers, suppliers] = await Promise.all([
    customerIds.length ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } }) : [],
    supplierIds.length ? prisma.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true } }) : [],
  ]);
  const nameMap = new Map<string, string>();
  customers.forEach((c) => nameMap.set(`CUSTOMER:${c.id}`, c.name));
  suppliers.forEach((s) => nameMap.set(`SUPPLIER:${s.id}`, s.name));

  return payments.map((p) => {
    const amount = decNum(p.amount);
    const allocated = p.allocations.reduce((acc, a) => acc + decNum(a.allocatedAmount), 0);
    return {
      id: p.id,
      receiptNumber: p.receiptNumber,
      partyType: p.partyType,
      partyId: p.partyId,
      partyName: nameMap.get(`${p.partyType}:${p.partyId}`) ?? "Unknown party",
      amount,
      paymentMethod: p.paymentMethod,
      transactionReference: p.transactionReference,
      paymentDate: formatDateInput(p.paymentDate),
      notes: p.notes,
      createdByName: p.creator.name,
      createdAt: p.createdAt.toISOString(),
      allocations: p.allocations.map((a) => ({
        invoiceId: a.invoiceId,
        invoiceNumber: a.invoice.invoiceNumber,
        amount: decNum(a.allocatedAmount),
      })),
      unallocatedAmount: Math.round((amount - allocated) * 100) / 100,
    };
  });
}

export const paymentInclude = {
  creator: { select: { name: true } },
  allocations: { include: { invoice: { select: { invoiceNumber: true } } } },
} satisfies Prisma.PaymentInclude;

function paymentIncludeForCustomer() {
  return {
    creator: { select: { name: true } },
    allocations: { include: { invoice: { select: { invoiceNumber: true } } } },
  } satisfies Prisma.PaymentInclude;
}

export async function listCustomers(options: { includeInactive?: boolean } = {}): Promise<CustomerDTO[]> {
  const customers = await prisma.customer.findMany({
    where: options.includeInactive ? undefined : { isActive: true },
    include: {
      invoices: {
        select: { status: true, grandTotal: true, outstandingAmount: true },
        where: { status: { in: [...ACTIVE_INVOICE_STATUSES] } },
      },
    },
    orderBy: { name: "asc" },
  });
  const payments = await prisma.payment.findMany({
    where: { partyType: "CUSTOMER" },
    select: { partyId: true, amount: true, allocations: { select: { allocatedAmount: true } } },
  });
  const paymentByCustomer = new Map<string, { paid: number; allocated: number }>();
  for (const p of payments) {
    const entry = paymentByCustomer.get(p.partyId) ?? { paid: 0, allocated: 0 };
    entry.paid += decNum(p.amount);
    entry.allocated += p.allocations.reduce((acc, a) => acc + decNum(a.allocatedAmount), 0);
    paymentByCustomer.set(p.partyId, entry);
  }

  return customers.map((c) => {
    const totalBusiness = c.invoices.reduce((acc, inv) => acc + decNum(inv.grandTotal), 0);
    const outstanding = c.invoices.reduce((acc, inv) => acc + decNum(inv.outstandingAmount), 0);
    const p = paymentByCustomer.get(c.id);
    const advance = p ? Math.max(0, p.paid - p.allocated) : 0;
    return toCustomerDTO(c, {
      invoiceCount: c.invoices.length,
      totalBusiness: Math.round(totalBusiness * 100) / 100,
      outstanding: Math.round(outstanding * 100) / 100,
      advance: Math.round(advance * 100) / 100,
    });
  });
}

export async function getCustomerOptions(): Promise<CustomerOptionDTO[]> {
  const customers = await prisma.customer.findMany({
    where: { isActive: true },
    include: {
      invoices: {
        where: { status: { in: ["FINALIZED", "PARTIALLY_PAID"] } },
        select: { outstandingAmount: true },
      },
    },
    orderBy: { name: "asc" },
  });
  return customers.map((c) => ({
    id: c.id,
    name: c.name,
    companyName: c.companyName,
    gstin: c.gstin,
    state: c.state,
    stateCode: c.stateCode,
    creditLimit: decNum(c.creditLimit),
    outstanding: Math.round(c.invoices.reduce((acc, inv) => acc + decNum(inv.outstandingAmount), 0) * 100) / 100,
  }));
}

export async function createCustomer(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<CustomerDTO> {
  if (!hasPermission(actor, "canManageCustomers")) {
    throw new ApiError(403, "You do not have permission to add customers.");
  }
  const input = customerSchema.parse(rawInput);
  const resolved = resolveStateUpdate({ state: input.state, stateCode: input.stateCode }, { state: null, stateCode: null });

  const created = await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        name: input.name,
        companyName: input.companyName ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        gstin: input.gstin ?? null,
        billingAddress: input.billingAddress ?? null,
        shippingAddress: input.shippingAddress ?? null,
        state: resolved?.state ?? null,
        stateCode: resolved?.stateCode ?? null,
        creditLimit: new Prisma.Decimal(input.creditLimit).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
        isActive: input.isActive ?? true,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "CUSTOMER_CREATED",
      entityType: "Customer",
      entityId: customer.id,
      newValue: { name: customer.name, companyName: customer.companyName, gstin: customer.gstin, state: customer.state, stateCode: customer.stateCode, creditLimit: customer.creditLimit.toString() },
      ipAddress: ipAddress ?? null,
    });
    return customer;
  });
  return toCustomerDTO(created);
}

export async function updateCustomer(
  actor: Actor,
  id: string,
  rawInput: unknown,
  ipAddress?: string | null,
): Promise<CustomerDTO> {
  if (!hasPermission(actor, "canManageCustomers")) {
    throw new ApiError(403, "You do not have permission to edit customers.");
  }
  const input = customerUpdateSchema.parse(rawInput);
  if (Object.keys(input).length === 0) throw new ApiError(422, "No changes were provided.");

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Customer not found.");
    const resolved = resolveStateUpdate(
      { state: input.state, stateCode: input.stateCode },
      { state: existing.state, stateCode: existing.stateCode },
    );

    const row = await tx.customer.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.companyName !== undefined ? { companyName: input.companyName } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
        ...(input.billingAddress !== undefined ? { billingAddress: input.billingAddress } : {}),
        ...(input.shippingAddress !== undefined ? { shippingAddress: input.shippingAddress } : {}),
        ...(resolved ? { state: resolved.state, stateCode: resolved.stateCode } : {}),
        ...(input.creditLimit !== undefined
          ? { creditLimit: new Prisma.Decimal(input.creditLimit).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    await writeAudit(tx, {
      userId: actor.id,
      action: "CUSTOMER_UPDATED",
      entityType: "Customer",
      entityId: id,
      oldValue: { name: existing.name, companyName: existing.companyName, phone: existing.phone, gstin: existing.gstin, state: existing.state, stateCode: existing.stateCode, creditLimit: existing.creditLimit.toString(), isActive: existing.isActive },
      newValue: { name: row.name, companyName: row.companyName, phone: row.phone, gstin: row.gstin, state: row.state, stateCode: row.stateCode, creditLimit: row.creditLimit.toString(), isActive: row.isActive },
      ipAddress: ipAddress ?? null,
    });
    return row;
  });
  return toCustomerDTO(updated);
}

export async function getCustomerDetail(id: string): Promise<CustomerDetailDTO> {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      prices: {
        include: { material: { select: { name: true, code: true, unit: true } }, user: { select: { name: true } } },
        orderBy: [{ validFrom: "desc" }, { createdAt: "desc" }],
      },
      invoices: {
        include: invoiceSummaryInclude,
        orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
      },
    },
  });
  if (!customer) throw new ApiError(404, "Customer not found.");

  const paymentRows = await prisma.payment.findMany({
    where: { partyType: "CUSTOMER", partyId: id },
    include: paymentIncludeForCustomer(),
    orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
  });

  const invoices = customer.invoices.map(toInvoiceSummaryDTO);
  const payments = await mapPayments(paymentRows);
  const prices: CustomerPriceDTO[] = customer.prices.map((p) => ({
    id: p.id,
    customerId: p.customerId,
    materialId: p.materialId,
    materialName: p.material.name,
    materialCode: p.material.code,
    unit: p.material.unit,
    agreedPrice: decNum(p.agreedPrice),
    validFrom: formatDateInput(p.validFrom),
    validUntil: p.validUntil ? formatDateInput(p.validUntil) : null,
    createdByName: p.user.name,
    createdAt: p.createdAt.toISOString(),
  }));

  const activeInvoices = invoices.filter((i) => i.status !== "DRAFT" && i.status !== "CANCELLED");
  const totalBusiness = activeInvoices.reduce((acc, i) => acc + i.grandTotal, 0);
  const outstanding = activeInvoices.reduce((acc, i) => acc + i.outstandingAmount, 0);
  const paidAmount = activeInvoices.reduce((acc, i) => acc + i.paidAmount, 0);
  const totalPaid = payments.reduce((acc, p) => acc + p.amount, 0);
  const totalAllocated = payments.reduce((acc, p) => acc + p.allocations.reduce((a, alloc) => a + alloc.amount, 0), 0);
  const advance = Math.max(0, totalPaid - totalAllocated);

  return {
    customer: toCustomerDTO(customer, {
      invoiceCount: activeInvoices.length,
      totalBusiness,
      outstanding,
      advance,
    }),
    invoices,
    payments,
    prices,
    stats: {
      totalBusiness: Math.round(totalBusiness * 100) / 100,
      outstanding: Math.round(outstanding * 100) / 100,
      advance: Math.round(advance * 100) / 100,
      netReceivable: Math.round((outstanding - advance) * 100) / 100,
      invoiceCount: activeInvoices.length,
      paidAmount: Math.round(paidAmount * 100) / 100,
    },
  };
}
