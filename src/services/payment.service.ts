import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput, getFinancialYear, parseDateInput } from "@/lib/dates";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { paymentSchema } from "@/lib/validation";
import { decNum } from "@/services/pricing.service";
import { formatDocumentNumber, nextSequence } from "@/services/sequence.service";
import { getSettingsInTx } from "@/services/settings.service";
import { mapPayments, paymentInclude } from "@/services/customers.service";
import type { PaymentDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

type AllocationPlan = { invoiceId: string; invoiceNumber: string | null; amount: Prisma.Decimal };

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Records a receipt (customer payment) or supplier payment.
 *
 * Customer payments may carry explicit allocations to outstanding invoices.
 * Without explicit allocations the amount is auto-allocated FIFO to the oldest
 * outstanding invoices; any remainder is kept as an unallocated customer
 * advance. Invoice rows for the customer are locked FOR UPDATE so concurrent
 * payments can never over-allocate an invoice.
 */
export async function recordPayment(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<PaymentDTO> {
  if (!hasPermission(actor, "canRecordPayment")) {
    throw new ApiError(403, "You do not have permission to record payments.");
  }
  const input = paymentSchema.parse(rawInput);
  const paymentDate = parseDateInput(input.paymentDate);
  const amount = roundMoney(new Prisma.Decimal(input.amount));
  if (amount.lte(0)) throw new ApiError(422, "Payment amount must be greater than zero.");

  const paymentId = await prisma.$transaction(async (tx) => {
    const settings = await getSettingsInTx(tx);
    let partyName = "";
    const plan: AllocationPlan[] = [];

    if (input.partyType === "CUSTOMER") {
      const customer = await tx.customer.findUnique({ where: { id: input.partyId } });
      if (!customer) throw new ApiError(404, "Customer not found.");
      if (!customer.isActive) throw new ApiError(422, "This customer is inactive.");
      partyName = customer.name;

      // Lock all open invoices for this customer for the duration of the transaction.
      await tx.$queryRaw`SELECT id FROM invoices WHERE customer_id = ${input.partyId}::uuid AND status IN ('FINALIZED', 'PARTIALLY_PAID') FOR UPDATE`;

      const openInvoices = await tx.invoice.findMany({
        where: {
          customerId: input.partyId,
          status: { in: ["FINALIZED", "PARTIALLY_PAID"] },
        },
        orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }],
      });
      const openMap = new Map(openInvoices.map((inv) => [inv.id, inv]));

      const requested = input.allocations ?? [];
      if (requested.length > 0) {
        const seen = new Set<string>();
        let requestedTotal = new Prisma.Decimal(0);
        for (const allocation of requested) {
          if (seen.has(allocation.invoiceId)) {
            throw new ApiError(422, "The same invoice was selected more than once in the allocations.");
          }
          seen.add(allocation.invoiceId);
          const invoice = openMap.get(allocation.invoiceId);
          if (!invoice) {
            throw new ApiError(422, "One of the selected invoices is not an outstanding invoice for this customer.");
          }
          const allocAmount = roundMoney(new Prisma.Decimal(allocation.amount));
          if (allocAmount.gt(new Prisma.Decimal(invoice.outstandingAmount.toString()))) {
            throw new ApiError(
              422,
              `Allocation exceeds the outstanding balance of invoice ${invoice.invoiceNumber ?? "Draft"}.`,
            );
          }
          requestedTotal = requestedTotal.plus(allocAmount);
          plan.push({ invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, amount: allocAmount });
        }
        if (requestedTotal.gt(amount)) {
          throw new ApiError(422, "The total allocated amount cannot exceed the payment amount.");
        }
      } else {
        // FIFO auto-allocation.
        let remaining = amount;
        for (const invoice of openInvoices) {
          if (remaining.lte(0)) break;
          const outstanding = new Prisma.Decimal(invoice.outstandingAmount.toString());
          if (outstanding.lte(0)) continue;
          const alloc = roundMoney(Prisma.Decimal.min(remaining, outstanding));
          if (alloc.lte(0)) continue;
          plan.push({ invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, amount: alloc });
          remaining = remaining.minus(alloc);
        }
      }
    } else {
      if (input.allocations && input.allocations.length > 0) {
        throw new ApiError(422, "Supplier payments cannot be allocated to sales invoices.");
      }
      const supplier = await tx.supplier.findUnique({ where: { id: input.partyId } });
      if (!supplier) throw new ApiError(404, "Supplier not found.");
      if (!supplier.isActive) throw new ApiError(422, "This supplier is inactive.");
      partyName = supplier.name;
    }

    const financialYear = getFinancialYear(paymentDate, settings.fyStartMonth);
    const sequence = await nextSequence(tx, "RCPT", financialYear);
    const receiptNumber = formatDocumentNumber("RCPT", financialYear, sequence);

    const payment = await tx.payment.create({
      data: {
        receiptNumber,
        partyType: input.partyType,
        partyId: input.partyId,
        amount,
        paymentMethod: input.paymentMethod,
        transactionReference: input.transactionReference ?? null,
        paymentDate,
        notes: input.notes ?? null,
        createdBy: actor.id,
      },
    });

    let allocatedTotal = new Prisma.Decimal(0);
    for (const entry of plan) {
      const locked = await tx.invoice.findUniqueOrThrow({ where: { id: entry.invoiceId } });
      const paid = roundMoney(new Prisma.Decimal(locked.paidAmount.toString()).plus(entry.amount));
      const outstanding = roundMoney(new Prisma.Decimal(locked.outstandingAmount.toString()).minus(entry.amount));
      if (outstanding.lt(0)) {
        throw new ApiError(409, "Allocation exceeds the current outstanding balance. Please refresh and try again.");
      }
      await tx.paymentAllocation.create({
        data: { paymentId: payment.id, invoiceId: entry.invoiceId, allocatedAmount: entry.amount },
      });
      await tx.invoice.update({
        where: { id: entry.invoiceId },
        data: {
          paidAmount: paid,
          outstandingAmount: outstanding,
          status: outstanding.isZero() ? "PAID" : "PARTIALLY_PAID",
        },
      });
      allocatedTotal = allocatedTotal.plus(entry.amount);
    }

    await writeAudit(tx, {
      userId: actor.id,
      action: "PAYMENT_RECORDED",
      entityType: "Payment",
      entityId: payment.id,
      newValue: {
        receiptNumber,
        partyType: input.partyType,
        partyId: input.partyId,
        partyName,
        amount: amount.toFixed(2),
        paymentMethod: input.paymentMethod,
        paymentDate: formatDateInput(paymentDate),
        transactionReference: input.transactionReference ?? null,
        allocations: plan.map((p) => ({ invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber, amount: p.amount.toFixed(2) })),
        unallocatedAmount: roundMoney(amount.minus(allocatedTotal)).toFixed(2),
      },
      ipAddress: ipAddress ?? null,
    });

    return payment.id;
  });

  const row = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId }, include: paymentInclude });
  const [dto] = await mapPayments([row]);
  return dto;
}

export async function listPayments(options: {
  partyType?: "CUSTOMER" | "SUPPLIER";
  partyId?: string;
  from?: Date;
  to?: Date;
  limit?: number;
} = {}): Promise<PaymentDTO[]> {
  const rows = await prisma.payment.findMany({
    where: {
      ...(options.partyType ? { partyType: options.partyType } : {}),
      ...(options.partyId ? { partyId: options.partyId } : {}),
      ...(options.from || options.to
        ? {
            paymentDate: {
              ...(options.from ? { gte: options.from } : {}),
              ...(options.to ? { lte: options.to } : {}),
            },
          }
        : {}),
    },
    include: paymentInclude,
    orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
    take: options.limit ?? 500,
  });
  return mapPayments(rows);
}

/** Open invoices for a customer, used by the payment allocation UI. */
export async function listOutstandingInvoicesForCustomer(customerId: string) {
  const invoices = await prisma.invoice.findMany({
    where: { customerId, status: { in: ["FINALIZED", "PARTIALLY_PAID"] } },
    select: {
      id: true,
      invoiceNumber: true,
      invoiceDate: true,
      grandTotal: true,
      paidAmount: true,
      outstandingAmount: true,
    },
    orderBy: [{ invoiceDate: "asc" }, { createdAt: "asc" }],
  });
  return invoices.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    invoiceDate: formatDateInput(inv.invoiceDate),
    grandTotal: decNum(inv.grandTotal),
    paidAmount: decNum(inv.paidAmount),
    outstandingAmount: decNum(inv.outstandingAmount),
  }));
}
