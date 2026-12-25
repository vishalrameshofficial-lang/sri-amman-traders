import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput, getFinancialYear, parseDateInput, todayDate } from "@/lib/dates";
import { computeLine, computeTotals } from "@/lib/gst";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { invoiceCreateSchema, invoiceSchema } from "@/lib/validation";
import type {
  CatalogMaterialDTO,
  InvoiceDTO,
  InvoiceItemDTO,
  InvoicePaymentDTO,
  InvoiceStatusDTO,
  InvoiceSummaryDTO,
} from "@/types";
import { decNum, getCustomerPriceAt, getMaterialPriceAt, resolveOfficialPrice } from "@/services/pricing.service";
import { deductStockOrThrow, incrementStock, qty, recordStockMovement } from "@/services/inventory.service";
import { formatDocumentNumber, nextSequence } from "@/services/sequence.service";
import { getDefaultWarehouse, getSettingsInTx } from "@/services/settings.service";
import {
  ACTIVE_INVOICE_STATUSES,
  invoiceSummaryInclude,
  toInvoiceSummaryDTO,
  type InvoiceForSummary,
} from "@/services/customers.service";
import type { z } from "zod";

export type BillingActor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };
type Db = Prisma.TransactionClient;
type InvoiceInput = z.infer<typeof invoiceSchema>;
type Supply = "INTRA_STATE" | "INTER_STATE";

type LineData = {
  materialId: string;
  description: string;
  hsnCode: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount: number;
  gstPercentage: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
  unitCost: number;
  costAmount: number;
  priceOverridden: boolean;
  gstOverridden: boolean;
  sortOrder: number;
};

function materialDescription(material: { name: string; grade: string | null }): string {
  return material.grade ? `${material.name} (${material.grade})` : material.name;
}

export function supplyTypeForCustomer(
  customer: { stateCode: string | null },
  settings: { stateCode: string | null },
): Supply {
  if (customer.stateCode && settings.stateCode && customer.stateCode !== settings.stateCode) {
    return "INTER_STATE";
  }
  return "INTRA_STATE";
}

function toLineData(
  item: { quantity: number; unitPrice: number; discount: number; gstPercentage: number },
  material: { id: string; unit: string; hsnCode: string | null; description?: string },
  supplyType: Supply,
  overrides: { priceOverridden: boolean; gstOverridden: boolean },
  purchasePrice: Prisma.Decimal,
  index: number,
): LineData {
  let computed;
  try {
    computed = computeLine(
      {
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discount: item.discount,
        gstPercentage: item.gstPercentage,
      },
      supplyType,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid line values.";
    throw new ApiError(422, `Line ${index + 1}: ${message}`);
  }
  const costAmount = new Prisma.Decimal(computed.quantity)
    .times(purchasePrice)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    .toNumber();
  return {
    materialId: material.id,
    description: material.description ?? materialDescription({ name: "", grade: null }),
    hsnCode: material.hsnCode,
    quantity: computed.quantity,
    unit: material.unit,
    unitPrice: computed.unitPrice,
    discount: computed.discount,
    gstPercentage: computed.gstPercentage,
    taxableAmount: computed.taxableAmount,
    cgstAmount: computed.cgstAmount,
    sgstAmount: computed.sgstAmount,
    igstAmount: computed.igstAmount,
    lineTotal: computed.lineTotal,
    unitCost: decNum(purchasePrice),
    costAmount,
    priceOverridden: overrides.priceOverridden,
    gstOverridden: overrides.gstOverridden,
    sortOrder: index,
  };
}

function totalsFor(lines: LineData[]) {
  return computeTotals(
    lines.map((line) => ({
      ...line,
      grossAmount: line.taxableAmount + line.discount,
      taxAmount: line.cgstAmount + line.sgstAmount + line.igstAmount,
    })),
  );
}

/**
 * Validates user permissions and resolves prices / GST for every line of a
 * draft. Authoritative prices are effective-dated on the invoice date.
 *  - Overriding unit price requires `canChangePrice`.
 *  - Overriding GST percentage requires `canChangeGst`.
 *  - `priceOverridden` / `gstOverridden` flags are persisted so finalization
 *    only honours explicit overrides; otherwise the latest official values are
 *    re-resolved at finalization time.
 */
async function buildInvoicePayload(
  tx: Db,
  actor: BillingActor,
  customer: { id: string; name: string; stateCode: string | null },
  settings: { stateCode: string | null },
  invoiceDate: Date,
  items: InvoiceInput["items"],
) {
  const supplyType = supplyTypeForCustomer(customer, settings);
  const canChangePrice = hasPermission(actor, "canChangePrice");
  const canChangeGst = hasPermission(actor, "canChangeGst");

  const uniqueIds = Array.from(new Set(items.map((item) => item.materialId)));
  const materials = await tx.material.findMany({ where: { id: { in: uniqueIds } } });
  const materialMap = new Map(materials.map((m) => [m.id, m]));

  const lines: LineData[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const material = materialMap.get(item.materialId);
    if (!material) throw new ApiError(422, `Line ${index + 1}: material not found.`);
    if (!material.isActive) throw new ApiError(422, `Line ${index + 1}: ${material.name} is inactive and cannot be billed.`);

    const resolved = await resolveOfficialPrice(tx, material, customer.id, invoiceDate);
    const officialPrice = decNum(resolved.unitPrice);

    let unitPrice = officialPrice;
    let priceOverridden = false;
    if (item.unitPrice !== undefined) {
      const requested = new Prisma.Decimal(item.unitPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (!requested.equals(new Prisma.Decimal(officialPrice))) {
        if (!canChangePrice) {
          throw new ApiError(
            403,
            `You do not have permission to override the price for ${material.name} (official price ₹${officialPrice.toFixed(2)}).`,
          );
        }
        unitPrice = requested.toNumber();
        priceOverridden = true;
      }
    }

    const officialGst = decNum(material.gstRate);
    let gstPercentage = officialGst;
    let gstOverridden = false;
    if (item.gstPercentage !== undefined) {
      const requested = new Prisma.Decimal(item.gstPercentage).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (!requested.equals(new Prisma.Decimal(officialGst))) {
        if (!canChangeGst) {
          throw new ApiError(
            403,
            `You do not have permission to change GST for ${material.name} (default ${officialGst}%).`,
          );
        }
        gstPercentage = requested.toNumber();
        gstOverridden = true;
      }
    }

    const description = item.description?.trim() ? item.description.trim() : materialDescription(material);
    lines.push(
      toLineData(
        { quantity: item.quantity, unitPrice, discount: item.discount, gstPercentage },
        { id: material.id, unit: material.unit, hsnCode: material.hsnCode, description },
        supplyType,
        { priceOverridden, gstOverridden },
        resolved.purchasePrice,
        index,
      ),
    );
  }

  return { supplyType, lines, totals: totalsFor(lines) };
}

async function createDraftInTx(
  tx: Db,
  actor: BillingActor,
  input: InvoiceInput,
  ipAddress?: string | null,
): Promise<string> {
  if (!hasPermission(actor, "canCreateInvoice")) {
    throw new ApiError(403, "You do not have permission to create invoices.");
  }
  const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
  if (!customer) throw new ApiError(404, "Customer not found.");
  if (!customer.isActive) throw new ApiError(422, "This customer is inactive. Reactivate the customer before billing.");

  const invoiceDate = parseDateInput(input.invoiceDate);
  let dueDate: Date | null = null;
  if (input.dueDate) {
    dueDate = parseDateInput(input.dueDate);
    if (dueDate < invoiceDate) throw new ApiError(422, "Due date cannot be before the invoice date.");
  }
  const settings = await getSettingsInTx(tx);
  const payload = await buildInvoicePayload(tx, actor, customer, settings, invoiceDate, input.items);

  const invoice = await tx.invoice.create({
    data: {
      customerId: customer.id,
      invoiceDate,
      dueDate,
      transportName: input.transportName ?? null,
      vendorCode: input.vendorCode ?? null,
      placeOfSupply: input.placeOfSupply ?? customer.state ?? settings.state ?? null,
      supplyType: payload.supplyType,
      taxableAmount: payload.totals.taxableAmount,
      discountTotal: payload.totals.discountTotal,
      cgstAmount: payload.totals.cgstAmount,
      sgstAmount: payload.totals.sgstAmount,
      igstAmount: payload.totals.igstAmount,
      taxTotal: payload.totals.taxTotal,
      grandTotal: payload.totals.grandTotal,
      paidAmount: 0,
      outstandingAmount: 0,
      status: "DRAFT",
      notes: input.notes ?? null,
      createdBy: actor.id,
      items: { create: payload.lines },
    },
  });

  await writeAudit(tx, {
    userId: actor.id,
    action: "INVOICE_DRAFT_CREATED",
    entityType: "Invoice",
    entityId: invoice.id,
    newValue: {
      customerId: customer.id,
      customerName: customer.name,
      invoiceDate: input.invoiceDate,
      supplyType: payload.supplyType,
      grandTotal: payload.totals.grandTotal,
      taxableAmount: payload.totals.taxableAmount,
      itemCount: payload.lines.length,
    },
    ipAddress: ipAddress ?? null,
  });

  return invoice.id;
}

/**
 * Finalizes a draft inside an existing transaction. This is the critical
 * accounting transaction described in the architecture:
 *   1. verify permissions & state
 *   2. verify current prices / GST and calculate tax
 *   3. verify credit limit and stock availability
 *   4. atomically deduct stock and write stock movements
 *   5. allocate the invoice number from a row-locked sequence
 *   6. persist immutable snapshots + audit log
 * Any failure rolls the whole transaction back.
 */
async function finalizeInTx(
  tx: Db,
  actor: BillingActor,
  invoiceId: string,
  ipAddress?: string | null,
): Promise<string> {
  if (!hasPermission(actor, "canCreateInvoice")) {
    throw new ApiError(403, "You do not have permission to finalize invoices.");
  }
  const invoice = await tx.invoice.findUnique({
    where: { id: invoiceId },
    include: { customer: true, items: { orderBy: { sortOrder: "asc" } } },
  });
  if (!invoice) throw new ApiError(404, "Invoice not found.");
  if (invoice.status !== "DRAFT") {
    throw new ApiError(409, `This invoice is already ${invoice.status.toLowerCase().replace("_", " ")} and cannot be finalized again.`);
  }
  if (invoice.items.length === 0) throw new ApiError(422, "Add at least one item before finalizing the invoice.");
  if (!invoice.customer.isActive) {
    throw new ApiError(422, "This customer is inactive. Reactivate the customer before finalizing the invoice.");
  }

  const settings = await getSettingsInTx(tx);
  const customer = invoice.customer;
  const supplyType = supplyTypeForCustomer(customer, settings);
  const canChangePrice = hasPermission(actor, "canChangePrice");
  const canChangeGst = hasPermission(actor, "canChangeGst");

  const materialIds = Array.from(new Set(invoice.items.map((item) => item.materialId)));
  const materials = await tx.material.findMany({ where: { id: { in: materialIds } } });
  const materialMap = new Map(materials.map((m) => [m.id, m]));

  const lines: LineData[] = [];
  for (let index = 0; index < invoice.items.length; index += 1) {
    const item = invoice.items[index];
    const material = materialMap.get(item.materialId);
    if (!material) throw new ApiError(422, `Line ${index + 1}: material no longer exists.`);
    if (!material.isActive) throw new ApiError(422, `${material.name} is inactive. Remove it or reactivate it before finalizing.`);

    const resolved = await resolveOfficialPrice(tx, material, customer.id, invoice.invoiceDate);
    const officialPrice = decNum(resolved.unitPrice);
    const officialGst = decNum(material.gstRate);

    // Honour explicit overrides only while the actor still holds the permission.
    // Otherwise re-resolve to the authoritative effective price / material GST.
    const keepPriceOverride = item.priceOverridden && canChangePrice;
    const keepGstOverride = item.gstOverridden && canChangeGst;
    const unitPrice = keepPriceOverride ? decNum(item.unitPrice) : officialPrice;
    const gstPercentage = keepGstOverride ? decNum(item.gstPercentage) : officialGst;
    const priceOverridden = keepPriceOverride && !new Prisma.Decimal(unitPrice).equals(resolved.unitPrice);
    const gstOverridden = keepGstOverride && !new Prisma.Decimal(gstPercentage).equals(material.gstRate);

    const description = item.description?.trim() ? item.description.trim() : materialDescription(material);
    lines.push(
      toLineData(
        { quantity: decNum(item.quantity), unitPrice, discount: decNum(item.discount), gstPercentage },
        { id: material.id, unit: material.unit, hsnCode: material.hsnCode, description },
        supplyType,
        { priceOverridden, gstOverridden },
        resolved.purchasePrice,
        index,
      ),
    );
  }
  const totals = totalsFor(lines);

  // Credit limit check (only enforced when a positive limit is configured).
  const creditLimit = decNum(customer.creditLimit);
  if (creditLimit > 0) {
    const outstanding = await tx.invoice.aggregate({
      where: { customerId: customer.id, status: { in: ["FINALIZED", "PARTIALLY_PAID"] }, id: { not: invoice.id } },
      _sum: { outstandingAmount: true },
    });
    const current = new Prisma.Decimal(outstanding._sum.outstandingAmount?.toString() ?? "0");
    const projected = current.plus(totals.grandTotal);
    if (projected.gt(creditLimit)) {
      throw new ApiError(
        409,
        `Credit limit exceeded for ${customer.name}. Limit ₹${creditLimit.toFixed(2)}, current outstanding ₹${current.toFixed(2)}, this invoice ₹${totals.grandTotal.toFixed(2)}. Collect payment or raise the credit limit.`,
      );
    }
  }

  const warehouse = await getDefaultWarehouse(tx);
  const financialYear = getFinancialYear(invoice.invoiceDate, settings.fyStartMonth);
  const sequence = await nextSequence(tx, settings.invoicePrefix, financialYear);
  const invoiceNumber = formatDocumentNumber(settings.invoicePrefix, financialYear, sequence);

  // Deduct stock and write movements line by line; conditional UPDATE prevents
  // overselling under concurrent finalizations.
  for (const line of lines) {
    const quantity = qty(line.quantity);
    const remaining = await deductStockOrThrow(tx, line.materialId, warehouse.id, quantity, line.description, line.unit);
    await recordStockMovement(tx, {
      materialId: line.materialId,
      warehouseId: warehouse.id,
      movementType: "SALE_OUT",
      quantity: quantity.negated(),
      unitCost: new Prisma.Decimal(line.unitCost),
      referenceType: "INVOICE",
      referenceId: invoice.id,
      referenceNo: invoiceNumber,
      notes: `Sale to ${customer.name} (stock remaining ${remaining.toFixed(3)})`,
      createdBy: actor.id,
    });
  }

  // Replace draft lines with final immutable snapshots.
  await tx.invoiceItem.deleteMany({ where: { invoiceId: invoice.id } });
  await tx.invoiceItem.createMany({
    data: lines.map((line) => ({ ...line, invoiceId: invoice.id })),
  });

  const finalizedAt = new Date();
  await tx.invoice.update({
    where: { id: invoice.id },
    data: {
      invoiceNumber,
      financialYear,
      supplyType,
      placeOfSupply: invoice.placeOfSupply ?? customer.state ?? settings.state ?? null,
      taxableAmount: totals.taxableAmount,
      discountTotal: totals.discountTotal,
      cgstAmount: totals.cgstAmount,
      sgstAmount: totals.sgstAmount,
      igstAmount: totals.igstAmount,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      paidAmount: 0,
      outstandingAmount: totals.grandTotal,
      status: "FINALIZED",
      finalizedBy: actor.id,
      finalizedAt,
    },
  });

  await writeAudit(tx, {
    userId: actor.id,
    action: "INVOICE_FINALIZED",
    entityType: "Invoice",
    entityId: invoice.id,
    oldValue: {
      status: "DRAFT",
      grandTotal: decNum(invoice.grandTotal),
      itemCount: invoice.items.length,
    },
    newValue: {
      invoiceNumber,
      financialYear,
      status: "FINALIZED",
      warehouseId: warehouse.id,
      supplyType,
      taxableAmount: totals.taxableAmount,
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      outstandingAmount: totals.grandTotal,
      cogs: lines.reduce((acc, line) => acc + line.costAmount, 0),
    },
    ipAddress: ipAddress ?? null,
  });

  return invoice.id;
}

export async function createInvoice(actor: BillingActor, rawInput: unknown, ipAddress?: string | null): Promise<InvoiceDTO> {
  if (!hasPermission(actor, "canCreateInvoice")) {
    throw new ApiError(403, "You do not have permission to create invoices.");
  }
  const parsed = invoiceCreateSchema.parse(rawInput);
  const { finalize, ...input } = parsed;
  const id = await prisma.$transaction(async (tx) => {
    const draftId = await createDraftInTx(tx, actor, input, ipAddress);
    if (finalize) {
      await finalizeInTx(tx, actor, draftId, ipAddress);
    }
    return draftId;
  });
  return getInvoiceDTO(id);
}

export async function updateDraftInvoice(
  actor: BillingActor,
  invoiceId: string,
  rawInput: unknown,
  ipAddress?: string | null,
): Promise<InvoiceDTO> {
  if (!hasPermission(actor, "canCreateInvoice")) {
    throw new ApiError(403, "You do not have permission to edit invoices.");
  }
  const input = invoiceSchema.parse(rawInput);
  await prisma.$transaction(async (tx) => {
    const existing = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { customer: true, items: { orderBy: { sortOrder: "asc" } } },
    });
    if (!existing) throw new ApiError(404, "Invoice not found.");
    if (existing.status !== "DRAFT") {
      throw new ApiError(409, "Only draft invoices can be edited. Finalized invoices are immutable.");
    }
    const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
    if (!customer) throw new ApiError(404, "Customer not found.");
    if (!customer.isActive) throw new ApiError(422, "This customer is inactive. Reactivate the customer before billing.");

    const invoiceDate = parseDateInput(input.invoiceDate);
    let dueDate: Date | null = null;
    if (input.dueDate) {
      dueDate = parseDateInput(input.dueDate);
      if (dueDate < invoiceDate) throw new ApiError(422, "Due date cannot be before the invoice date.");
    }
    const settings = await getSettingsInTx(tx);
    const payload = await buildInvoicePayload(tx, actor, customer, settings, invoiceDate, input.items);

    await tx.invoiceItem.deleteMany({ where: { invoiceId } });
    await tx.invoice.update({
      where: { id: invoiceId },
      data: {
        customerId: customer.id,
        invoiceDate,
        dueDate,
        transportName: input.transportName ?? null,
        vendorCode: input.vendorCode ?? null,
        placeOfSupply: input.placeOfSupply ?? customer.state ?? settings.state ?? null,
        supplyType: payload.supplyType,
        taxableAmount: payload.totals.taxableAmount,
        discountTotal: payload.totals.discountTotal,
        cgstAmount: payload.totals.cgstAmount,
        sgstAmount: payload.totals.sgstAmount,
        igstAmount: payload.totals.igstAmount,
        taxTotal: payload.totals.taxTotal,
        grandTotal: payload.totals.grandTotal,
        outstandingAmount: 0,
        paidAmount: 0,
        notes: input.notes ?? null,
        items: { create: payload.lines },
      },
    });

    await writeAudit(tx, {
      userId: actor.id,
      action: "INVOICE_DRAFT_UPDATED",
      entityType: "Invoice",
      entityId: invoiceId,
      oldValue: {
        customerId: existing.customerId,
        invoiceDate: formatDateInput(existing.invoiceDate),
        grandTotal: decNum(existing.grandTotal),
        itemCount: existing.items.length,
      },
      newValue: {
        customerId: customer.id,
        invoiceDate: input.invoiceDate,
        grandTotal: payload.totals.grandTotal,
        itemCount: payload.lines.length,
      },
      ipAddress: ipAddress ?? null,
    });
  });
  return getInvoiceDTO(invoiceId);
}

export async function finalizeInvoice(actor: BillingActor, invoiceId: string, ipAddress?: string | null): Promise<InvoiceDTO> {
  await prisma.$transaction(async (tx) => {
    await finalizeInTx(tx, actor, invoiceId, ipAddress);
  });
  return getInvoiceDTO(invoiceId);
}

export async function deleteDraftInvoice(actor: BillingActor, invoiceId: string, ipAddress?: string | null): Promise<void> {
  if (!hasPermission(actor, "canCreateInvoice")) {
    throw new ApiError(403, "You do not have permission to delete draft invoices.");
  }
  await prisma.$transaction(async (tx) => {
    const existing = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!existing) throw new ApiError(404, "Invoice not found.");
    if (existing.status !== "DRAFT") {
      throw new ApiError(409, "Finalized invoices cannot be deleted. Ask the owner to cancel it instead.");
    }
    await tx.invoice.delete({ where: { id: invoiceId } });
    await writeAudit(tx, {
      userId: actor.id,
      action: "INVOICE_DRAFT_DELETED",
      entityType: "Invoice",
      entityId: invoiceId,
      oldValue: {
        status: "DRAFT",
        customerId: existing.customerId,
        invoiceDate: formatDateInput(existing.invoiceDate),
        grandTotal: decNum(existing.grandTotal),
      },
      ipAddress: ipAddress ?? null,
    });
  });
}

/**
 * Owner-only cancellation of a finalized invoice. Restores stock via reversing
 * stock movements, releases payment allocations (payments become customer
 * advances), and keeps the invoice as an immutable cancelled record.
 */
export async function cancelInvoice(actor: BillingActor, invoiceId: string, ipAddress?: string | null): Promise<InvoiceDTO> {
  if (actor.role !== "OWNER") {
    throw new ApiError(403, "Only the owner can cancel a finalized invoice.");
  }
  await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { items: true, paymentAllocations: true, customer: { select: { name: true } } },
    });
    if (!invoice) throw new ApiError(404, "Invoice not found.");
    if (invoice.status === "CANCELLED") throw new ApiError(409, "This invoice is already cancelled.");
    if (invoice.status === "DRAFT") throw new ApiError(409, "Draft invoices should be deleted instead of cancelled.");

    // Reverse stock using the original sale movements so the exact warehouses are restored.
    const saleMovements = await tx.stockMovement.findMany({
      where: { referenceType: "INVOICE", referenceId: invoice.id, movementType: "SALE_OUT" },
    });
    const restock = new Map<string, { materialId: string; warehouseId: string; quantity: Prisma.Decimal; unitCost: Prisma.Decimal | null }>();
    for (const movement of saleMovements) {
      const key = `${movement.materialId}:${movement.warehouseId}`;
      const existing = restock.get(key);
      const amount = qty(movement.quantity).abs();
      if (existing) existing.quantity = existing.quantity.plus(amount);
      else restock.set(key, { materialId: movement.materialId, warehouseId: movement.warehouseId, quantity: amount, unitCost: movement.unitCost });
    }
    if (restock.size === 0) {
      const warehouse = await getDefaultWarehouse(tx);
      for (const item of invoice.items) {
        const key = `${item.materialId}:${warehouse.id}`;
        const existing = restock.get(key);
        if (existing) existing.quantity = existing.quantity.plus(qty(item.quantity));
        else restock.set(key, { materialId: item.materialId, warehouseId: warehouse.id, quantity: qty(item.quantity), unitCost: item.unitCost });
      }
    }

    for (const group of restock.values()) {
      await incrementStock(tx, group.materialId, group.warehouseId, group.quantity);
      await recordStockMovement(tx, {
        materialId: group.materialId,
        warehouseId: group.warehouseId,
        movementType: "SALE_RETURN",
        quantity: group.quantity,
        unitCost: group.unitCost,
        referenceType: "INVOICE_CANCEL",
        referenceId: invoice.id,
        referenceNo: invoice.invoiceNumber,
        notes: `Stock returned on cancellation of ${invoice.invoiceNumber}`,
        createdBy: actor.id,
      });
    }

    const allocations = invoice.paymentAllocations;
    const allocatedTotal = allocations.reduce((acc, a) => acc.plus(a.allocatedAmount), new Prisma.Decimal(0));
    if (allocations.length > 0) {
      await tx.paymentAllocation.deleteMany({ where: { invoiceId: invoice.id } });
    }

    await tx.invoice.update({
      where: { id: invoice.id },
      data: { status: "CANCELLED", cancelledAt: new Date(), paidAmount: 0, outstandingAmount: 0 },
    });

    await writeAudit(tx, {
      userId: actor.id,
      action: "INVOICE_CANCELLED",
      entityType: "Invoice",
      entityId: invoice.id,
      oldValue: {
        invoiceNumber: invoice.invoiceNumber,
        status: invoice.status,
        grandTotal: decNum(invoice.grandTotal),
        paidAmount: decNum(invoice.paidAmount),
        outstandingAmount: decNum(invoice.outstandingAmount),
        allocationsRemoved: allocations.length,
      },
      newValue: {
        status: "CANCELLED",
        customerName: invoice.customer.name,
        stockRestored: Array.from(restock.values()).map((g) => ({ materialId: g.materialId, warehouseId: g.warehouseId, quantity: g.quantity.toFixed(3) })),
        paymentsReleasedToAdvance: allocatedTotal.toFixed(2),
      },
      ipAddress: ipAddress ?? null,
    });
  });
  return getInvoiceDTO(invoiceId);
}

export const invoiceDetailInclude = {
  customer: true,
  creator: { select: { name: true } },
  items: { orderBy: { sortOrder: "asc" as const } },
  paymentAllocations: { include: { payment: true }, orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.InvoiceInclude;

type InvoiceDetailRow = Prisma.InvoiceGetPayload<{ include: typeof invoiceDetailInclude }>;

export function mapInvoiceDetail(row: InvoiceDetailRow): InvoiceDTO {
  const summary = toInvoiceSummaryDTO(row as unknown as InvoiceForSummary);
  const items: InvoiceItemDTO[] = row.items.map((item) => ({
    id: item.id,
    materialId: item.materialId,
    description: item.description,
    hsnCode: item.hsnCode,
    quantity: decNum(item.quantity),
    unit: item.unit,
    unitPrice: decNum(item.unitPrice),
    discount: decNum(item.discount),
    gstPercentage: decNum(item.gstPercentage),
    taxableAmount: decNum(item.taxableAmount),
    cgstAmount: decNum(item.cgstAmount),
    sgstAmount: decNum(item.sgstAmount),
    igstAmount: decNum(item.igstAmount),
    lineTotal: decNum(item.lineTotal),
    unitCost: decNum(item.unitCost),
    costAmount: decNum(item.costAmount),
    priceOverridden: item.priceOverridden,
    gstOverridden: item.gstOverridden,
    sortOrder: item.sortOrder,
  }));
  const payments: InvoicePaymentDTO[] = row.paymentAllocations.map((allocation) => ({
    id: allocation.paymentId,
    receiptNumber: allocation.payment.receiptNumber,
    paymentDate: formatDateInput(allocation.payment.paymentDate),
    paymentMethod: allocation.payment.paymentMethod,
    amount: decNum(allocation.allocatedAmount),
    transactionReference: allocation.payment.transactionReference,
  }));
  return {
    ...summary,
    transportName: row.transportName,
    vendorCode: row.vendorCode,
    placeOfSupply: row.placeOfSupply,
    notes: row.notes,
    customerBillingAddress: row.customer.billingAddress,
    customerShippingAddress: row.customer.shippingAddress,
    customerState: row.customer.state,
    customerStateCode: row.customer.stateCode,
    customerEmail: row.customer.email,
    items,
    payments,
  };
}

export async function getInvoiceDTO(id: string): Promise<InvoiceDTO> {
  const row = await prisma.invoice.findUnique({ where: { id }, include: invoiceDetailInclude });
  if (!row) throw new ApiError(404, "Invoice not found.");
  return mapInvoiceDetail(row);
}

export async function getInvoiceForPdf(id: string) {
  return prisma.invoice.findUnique({
    where: { id },
    include: {
      customer: true,
      items: { orderBy: { sortOrder: "asc" } },
      creator: { select: { name: true } },
      finalizer: { select: { name: true } },
    },
  });
}

export async function listInvoices(options: {
  status?: InvoiceStatusDTO | "ALL";
  from?: Date;
  to?: Date;
  customerId?: string;
  limit?: number;
} = {}): Promise<InvoiceSummaryDTO[]> {
  const rows = await prisma.invoice.findMany({
    where: {
      ...(options.status && options.status !== "ALL" ? { status: options.status } : {}),
      ...(options.customerId ? { customerId: options.customerId } : {}),
      ...(options.from || options.to
        ? {
            invoiceDate: {
              ...(options.from ? { gte: options.from } : {}),
              ...(options.to ? { lte: options.to } : {}),
            },
          }
        : {}),
    },
    include: invoiceSummaryInclude,
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    take: options.limit ?? 500,
  });
  return rows.map(toInvoiceSummaryDTO);
}

/**
 * Catalogue used by the billing screen. Deliberately omits purchase cost so
 * employees without profit permission cannot see margins.
 */
export async function getBillingCatalog(
  actor: BillingActor,
  customerId?: string | null,
  dateStr?: string | null,
): Promise<CatalogMaterialDTO[]> {
  if (!hasPermission(actor, "canCreateInvoice") && !hasPermission(actor, "canViewMaterials")) {
    throw new ApiError(403, "You do not have permission to view the material catalogue.");
  }
  let onDate = todayDate();
  if (dateStr) {
    try {
      onDate = parseDateInput(dateStr);
    } catch {
      throw new ApiError(422, "Invalid invoice date.");
    }
  }
  const warehouse = await getDefaultWarehouse();
  const [materials, balances] = await Promise.all([
    prisma.material.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.stockBalance.findMany({ where: { warehouseId: warehouse.id }, select: { materialId: true, availableQuantity: true } }),
  ]);
  const stockMap = new Map(balances.map((b) => [b.materialId, decNum(b.availableQuantity)]));

  const catalog: CatalogMaterialDTO[] = [];
  for (const material of materials) {
    const price = await getMaterialPriceAt(prisma, material.id, onDate);
    const customerPrice = customerId ? await getCustomerPriceAt(prisma, customerId, material.id, onDate) : null;
    const listPrice = price ? decNum(price.sellingPrice) : null;
    const effectivePrice = customerPrice ? decNum(customerPrice.agreedPrice) : listPrice;
    catalog.push({
      id: material.id,
      code: material.code,
      name: material.name,
      grade: material.grade,
      hsnCode: material.hsnCode,
      unit: material.unit,
      gstRate: decNum(material.gstRate),
      purchasePrice: null,
      hasCustomerPrice: Boolean(customerPrice),
      sellingPrice: listPrice,
      effectivePrice,
      priceSource: customerPrice ? "CUSTOMER" : price ? "LIST" : "NONE",
      priceEffectiveFrom: price ? formatDateInput(price.effectiveFrom) : null,
      stock: Math.round((stockMap.get(material.id) ?? 0) * 1000) / 1000,
      isActive: material.isActive,
    });
  }
  return catalog;
}
