import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput, getFinancialYear, parseDateInput } from "@/lib/dates";
import { computeLine, computeTotals } from "@/lib/gst";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { purchaseSchema } from "@/lib/validation";
import { decNum } from "@/services/pricing.service";
import { deductStockOrThrow, incrementStock, qty, recordStockMovement } from "@/services/inventory.service";
import { formatDocumentNumber, nextSequence } from "@/services/sequence.service";
import { getDefaultWarehouse, getSettingsInTx } from "@/services/settings.service";
import { supplyTypeForCustomer } from "@/services/billing.service";
import type { PurchaseDTO, PurchaseItemDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

const purchaseInclude = {
  supplier: { select: { name: true } },
  warehouse: { select: { name: true } },
  creator: { select: { name: true } },
  items: { orderBy: { id: "asc" as const } },
} satisfies Prisma.PurchaseInclude;

type PurchaseRow = Prisma.PurchaseGetPayload<{ include: typeof purchaseInclude }>;

function mapPurchase(row: PurchaseRow): PurchaseDTO {
  const items: PurchaseItemDTO[] = row.items.map((item) => ({
    id: item.id,
    materialId: item.materialId,
    description: item.description,
    hsnCode: item.hsnCode,
    quantity: decNum(item.quantity),
    unit: item.unit,
    unitCost: decNum(item.unitCost),
    gstPercentage: decNum(item.gstPercentage),
    taxableAmount: decNum(item.taxableAmount),
    taxAmount: decNum(item.taxAmount),
    lineTotal: decNum(item.lineTotal),
  }));
  return {
    id: row.id,
    purchaseNumber: row.purchaseNumber,
    supplierId: row.supplierId,
    supplierName: row.supplier.name,
    supplierInvoiceNumber: row.supplierInvoiceNumber,
    purchaseDate: formatDateInput(row.purchaseDate),
    warehouseId: row.warehouseId,
    warehouseName: row.warehouse.name,
    supplyType: row.supplyType,
    taxableAmount: decNum(row.taxableAmount),
    cgstAmount: decNum(row.cgstAmount),
    sgstAmount: decNum(row.sgstAmount),
    igstAmount: decNum(row.igstAmount),
    taxTotal: decNum(row.taxTotal),
    grandTotal: decNum(row.grandTotal),
    status: row.status,
    notes: row.notes,
    createdByName: row.creator.name,
    createdAt: row.createdAt.toISOString(),
    items,
  };
}

export async function getPurchaseDTO(id: string): Promise<PurchaseDTO> {
  const row = await prisma.purchase.findUnique({ where: { id }, include: purchaseInclude });
  if (!row) throw new ApiError(404, "Purchase not found.");
  return mapPurchase(row);
}

export async function listPurchases(limit = 300): Promise<PurchaseDTO[]> {
  const rows = await prisma.purchase.findMany({
    include: purchaseInclude,
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }],
    take: limit,
  });
  return rows.map(mapPurchase);
}

/**
 * Records a received purchase and immediately increases stock in the selected
 * warehouse, writing PURCHASE_IN stock movements and an audit log atomically.
 */
export async function createPurchase(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<PurchaseDTO> {
  if (!hasPermission(actor, "canManagePurchases")) {
    throw new ApiError(403, "You do not have permission to record purchases.");
  }
  const input = purchaseSchema.parse(rawInput);
  const purchaseDate = parseDateInput(input.purchaseDate);

  const id = await prisma.$transaction(async (tx) => {
    const settings = await getSettingsInTx(tx);
    const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId } });
    if (!supplier) throw new ApiError(404, "Supplier not found.");
    if (!supplier.isActive) throw new ApiError(422, "This supplier is inactive.");

    let warehouse;
    if (input.warehouseId) {
      warehouse = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
      if (!warehouse) throw new ApiError(404, "Warehouse not found.");
      if (!warehouse.isActive) throw new ApiError(422, "The selected warehouse is inactive.");
    } else {
      warehouse = await getDefaultWarehouse(tx);
    }

    const supplyType = supplyTypeForCustomer({ stateCode: supplier.stateCode }, { stateCode: settings.stateCode });
    // Reuse the same state comparison helper: different state => INTER_STATE.
    const materialIds = Array.from(new Set(input.items.map((item) => item.materialId)));
    const materials = await tx.material.findMany({ where: { id: { in: materialIds } } });
    const materialMap = new Map(materials.map((m) => [m.id, m]));

    const lines = input.items.map((item, index) => {
      const material = materialMap.get(item.materialId);
      if (!material) throw new ApiError(422, `Line ${index + 1}: material not found.`);
      if (!material.isActive) throw new ApiError(422, `Line ${index + 1}: ${material.name} is inactive.`);
      const gstPercentage = item.gstPercentage ?? decNum(material.gstRate);
      let computed;
      try {
        computed = computeLine(
          { quantity: item.quantity, unitPrice: item.unitCost, discount: 0, gstPercentage },
          supplyType,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "Invalid line values.";
        throw new ApiError(422, `Line ${index + 1} (${material.name}): ${message}`);
      }
      const description = item.description?.trim()
        ? item.description.trim()
        : material.grade
          ? `${material.name} (${material.grade})`
          : material.name;
      return {
        materialId: material.id,
        description,
        hsnCode: material.hsnCode,
        quantity: new Prisma.Decimal(computed.quantity),
        unit: material.unit,
        unitCost: new Prisma.Decimal(computed.unitPrice),
        gstPercentage: new Prisma.Decimal(computed.gstPercentage),
        taxableAmount: computed.taxableAmount,
        taxAmount: computed.taxAmount,
        lineTotal: computed.lineTotal,
        cgstAmount: computed.cgstAmount,
        sgstAmount: computed.sgstAmount,
        igstAmount: computed.igstAmount,
      };
    });

    const totals = computeTotals(
      lines.map((line) => ({
        grossAmount: line.taxableAmount,
        discount: 0,
        taxableAmount: line.taxableAmount,
        cgstAmount: line.cgstAmount,
        sgstAmount: line.sgstAmount,
        igstAmount: line.igstAmount,
        taxAmount: line.taxAmount,
        lineTotal: line.lineTotal,
      })),
    );

    const financialYear = getFinancialYear(purchaseDate, settings.fyStartMonth);
    const sequence = await nextSequence(tx, "PUR", financialYear);
    const purchaseNumber = formatDocumentNumber("PUR", financialYear, sequence);

    const purchase = await tx.purchase.create({
      data: {
        purchaseNumber,
        supplierId: supplier.id,
        supplierInvoiceNumber: input.supplierInvoiceNumber ?? null,
        purchaseDate,
        warehouseId: warehouse.id,
        supplyType,
        taxableAmount: totals.taxableAmount,
        cgstAmount: totals.cgstAmount,
        sgstAmount: totals.sgstAmount,
        igstAmount: totals.igstAmount,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        status: "RECEIVED",
        notes: input.notes ?? null,
        createdBy: actor.id,
        items: {
          create: lines.map(({ cgstAmount, sgstAmount, igstAmount, ...line }) => line),
        },
      },
    });

    for (const line of lines) {
      await incrementStock(tx, line.materialId, warehouse.id, qty(line.quantity));
      await recordStockMovement(tx, {
        materialId: line.materialId,
        warehouseId: warehouse.id,
        movementType: "PURCHASE_IN",
        quantity: qty(line.quantity),
        unitCost: line.unitCost,
        referenceType: "PURCHASE",
        referenceId: purchase.id,
        referenceNo: purchaseNumber,
        notes: `Purchase from ${supplier.name}${input.supplierInvoiceNumber ? ` (Supplier invoice ${input.supplierInvoiceNumber})` : ""}`,
        createdBy: actor.id,
      });
    }

    await writeAudit(tx, {
      userId: actor.id,
      action: "PURCHASE_RECORDED",
      entityType: "Purchase",
      entityId: purchase.id,
      newValue: {
        purchaseNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierInvoiceNumber: input.supplierInvoiceNumber ?? null,
        purchaseDate: input.purchaseDate,
        warehouseId: warehouse.id,
        supplyType,
        taxableAmount: totals.taxableAmount,
        taxTotal: totals.taxTotal,
        grandTotal: totals.grandTotal,
        items: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity.toFixed(3), unitCost: l.unitCost.toFixed(2), gstPercentage: l.gstPercentage.toFixed(2) })),
      },
      ipAddress: ipAddress ?? null,
    });

    return purchase.id;
  });

  return getPurchaseDTO(id);
}

/**
 * Cancels a received purchase by reversing its stock. Blocked when any of the
 * purchased stock has already been used (insufficient stock on hand).
 */
export async function cancelPurchase(actor: Actor, id: string, ipAddress?: string | null): Promise<PurchaseDTO> {
  if (!hasPermission(actor, "canManagePurchases")) {
    throw new ApiError(403, "You do not have permission to cancel purchases.");
  }
  await prisma.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: { items: true, supplier: { select: { name: true } } },
    });
    if (!purchase) throw new ApiError(404, "Purchase not found.");
    if (purchase.status === "CANCELLED") throw new ApiError(409, "This purchase is already cancelled.");

    const lines = purchase.items.map((item) => ({
      materialId: item.materialId,
      description: item.description,
      unit: item.unit,
      quantity: qty(item.quantity),
      unitCost: item.unitCost,
    }));

    for (const line of lines) {
      await deductStockOrThrow(tx, line.materialId, purchase.warehouseId, line.quantity, line.description, line.unit);
      await recordStockMovement(tx, {
        materialId: line.materialId,
        warehouseId: purchase.warehouseId,
        movementType: "PURCHASE_RETURN",
        quantity: line.quantity.negated(),
        unitCost: line.unitCost,
        referenceType: "PURCHASE_CANCEL",
        referenceId: purchase.id,
        referenceNo: purchase.purchaseNumber,
        notes: `Stock reversed on cancellation of purchase ${purchase.purchaseNumber}`,
        createdBy: actor.id,
      });
    }

    await tx.purchase.update({
      where: { id: purchase.id },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });

    await writeAudit(tx, {
      userId: actor.id,
      action: "PURCHASE_CANCELLED",
      entityType: "Purchase",
      entityId: purchase.id,
      oldValue: {
        purchaseNumber: purchase.purchaseNumber,
        status: purchase.status,
        supplierName: purchase.supplier.name,
        grandTotal: decNum(purchase.grandTotal),
      },
      newValue: {
        status: "CANCELLED",
        stockReversed: lines.map((l) => ({ materialId: l.materialId, quantity: l.quantity.toFixed(3) })),
      },
      ipAddress: ipAddress ?? null,
    });
  });
  return getPurchaseDTO(id);
}
