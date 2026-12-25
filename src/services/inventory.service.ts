import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { stockAdjustSchema } from "@/lib/validation";
import { decNum, toDec } from "@/services/pricing.service";
import type { StockMovementDTO, StockRowDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };
type Db = Prisma.TransactionClient;

export function qty(delta: Prisma.Decimal | number | string): Prisma.Decimal {
  return new Prisma.Decimal(delta.toString()).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Atomically adds stock to a warehouse (creating the balance row if needed).
 * Must be called inside a transaction.
 */
export async function incrementStock(
  tx: Db,
  materialId: string,
  warehouseId: string,
  quantity: Prisma.Decimal,
): Promise<Prisma.Decimal> {
  const row = await tx.stockBalance.upsert({
    where: { materialId_warehouseId: { materialId, warehouseId } },
    create: { materialId, warehouseId, availableQuantity: quantity },
    update: { availableQuantity: { increment: quantity } },
  });
  return toDec(row.availableQuantity);
}

/**
 * Atomically deducts stock only when sufficient quantity exists. The
 * conditional UPDATE takes a row lock, so concurrent invoice finalizations
 * cannot drive stock negative. Must be called inside a transaction.
 */
export async function deductStockOrThrow(
  tx: Db,
  materialId: string,
  warehouseId: string,
  quantity: Prisma.Decimal,
  materialName: string,
  unit: string,
): Promise<Prisma.Decimal> {
  const result = await tx.stockBalance.updateMany({
    where: { materialId, warehouseId, availableQuantity: { gte: quantity } },
    data: { availableQuantity: { decrement: quantity } },
  });
  if (result.count === 0) {
    const current = await tx.stockBalance.findUnique({
      where: { materialId_warehouseId: { materialId, warehouseId } },
    });
    const available = current ? qty(current.availableQuantity).toFixed(3) : "0.000";
    throw new ApiError(
      409,
      `Insufficient stock for ${materialName}: available ${available} ${unit}, required ${qty(quantity).toFixed(3)} ${unit}.`,
    );
  }
  const updated = await tx.stockBalance.findUniqueOrThrow({
    where: { materialId_warehouseId: { materialId, warehouseId } },
  });
  return toDec(updated.availableQuantity);
}

export async function recordStockMovement(
  tx: Db,
  data: {
    materialId: string;
    warehouseId: string;
    movementType: "OPENING" | "PURCHASE_IN" | "PURCHASE_RETURN" | "SALE_OUT" | "SALE_RETURN" | "ADJUSTMENT_IN" | "ADJUSTMENT_OUT";
    quantity: Prisma.Decimal;
    unitCost?: Prisma.Decimal | null;
    referenceType?: string | null;
    referenceId?: string | null;
    referenceNo?: string | null;
    notes?: string | null;
    createdBy: string;
  },
) {
  return tx.stockMovement.create({
    data: {
      materialId: data.materialId,
      warehouseId: data.warehouseId,
      movementType: data.movementType,
      quantity: data.quantity,
      unitCost: data.unitCost ?? null,
      referenceType: data.referenceType ?? null,
      referenceId: data.referenceId ?? null,
      referenceNo: data.referenceNo ?? null,
      notes: data.notes ?? null,
      createdBy: data.createdBy,
    },
  });
}

export async function adjustStock(actor: Actor, rawInput: unknown, ipAddress?: string | null) {
  if (!hasPermission(actor, "canManageInventory")) {
    throw new ApiError(403, "You do not have permission to adjust inventory.");
  }
  const input = stockAdjustSchema.parse(rawInput);
  const delta = qty(input.quantityDelta);
  if (delta.isZero()) throw new ApiError(422, "Adjustment quantity cannot be zero.");

  return prisma.$transaction(async (tx) => {
    const [material, warehouse] = await Promise.all([
      tx.material.findUnique({ where: { id: input.materialId } }),
      tx.warehouse.findUnique({ where: { id: input.warehouseId } }),
    ]);
    if (!material) throw new ApiError(404, "Material not found.");
    if (!warehouse) throw new ApiError(404, "Warehouse not found.");
    if (!warehouse.isActive) throw new ApiError(422, "Cannot adjust stock in an inactive warehouse.");

    const before = await tx.stockBalance.findUnique({
      where: { materialId_warehouseId: { materialId: input.materialId, warehouseId: input.warehouseId } },
    });
    const beforeQty = before ? qty(before.availableQuantity) : qty(0);

    let afterQty: Prisma.Decimal;
    if (delta.gt(0)) {
      afterQty = await incrementStock(tx, input.materialId, input.warehouseId, delta);
      await recordStockMovement(tx, {
        materialId: input.materialId,
        warehouseId: input.warehouseId,
        movementType: "ADJUSTMENT_IN",
        quantity: delta,
        notes: input.reason,
        referenceType: "ADJUSTMENT",
        createdBy: actor.id,
      });
    } else {
      const abs = delta.abs();
      afterQty = await deductStockOrThrow(tx, input.materialId, input.warehouseId, abs, material.name, material.unit);
      await recordStockMovement(tx, {
        materialId: input.materialId,
        warehouseId: input.warehouseId,
        movementType: "ADJUSTMENT_OUT",
        quantity: delta,
        notes: input.reason,
        referenceType: "ADJUSTMENT",
        createdBy: actor.id,
      });
    }

    await writeAudit(tx, {
      userId: actor.id,
      action: "STOCK_ADJUSTED",
      entityType: "StockBalance",
      entityId: `${input.materialId}:${input.warehouseId}`,
      oldValue: {
        materialId: input.materialId,
        materialName: material.name,
        warehouseId: input.warehouseId,
        warehouseName: warehouse.name,
        availableQuantity: beforeQty.toString(),
      },
      newValue: {
        availableQuantity: afterQty.toFixed(3),
        delta: delta.toString(),
        reason: input.reason,
      },
      ipAddress: ipAddress ?? null,
    });

    return {
      materialId: input.materialId,
      warehouseId: input.warehouseId,
      availableQuantity: afterQty.toNumber(),
    };
  });
}

export async function listStockRows(options: { includeInactive?: boolean } = {}): Promise<StockRowDTO[]> {
  const [materials, warehouses] = await Promise.all([
    prisma.material.findMany({
      where: options.includeInactive ? undefined : { isActive: true },
      include: { stockBalances: true },
      orderBy: { name: "asc" },
    }),
    prisma.warehouse.findMany({ where: { isActive: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] }),
  ]);

  return materials.map((m) => {
    const balanceByWarehouse = new Map(m.stockBalances.map((b) => [b.warehouseId, decNum(b.availableQuantity)]));
    const warehousesWithStock = warehouses.map((w) => ({
      warehouseId: w.id,
      warehouseName: w.name,
      available: balanceByWarehouse.get(w.id) ?? 0,
    }));
    // Include stock held in inactive warehouses so totals stay truthful.
    for (const balance of m.stockBalances) {
      if (!warehouses.some((w) => w.id === balance.warehouseId) && !balance.availableQuantity.isZero()) {
        warehousesWithStock.push({
          warehouseId: balance.warehouseId,
          warehouseName: "Inactive warehouse",
          available: decNum(balance.availableQuantity),
        });
      }
    }
    const total = warehousesWithStock.reduce((acc, w) => acc + w.available, 0);
    const minimumStock = decNum(m.minimumStock);
    return {
      materialId: m.id,
      code: m.code,
      name: m.name,
      grade: m.grade,
      unit: m.unit,
      minimumStock,
      totalAvailable: Math.round(total * 1000) / 1000,
      isLowStock: m.isActive && minimumStock > 0 && total < minimumStock,
      isActive: m.isActive,
      warehouses: warehousesWithStock,
    };
  });
}

export async function listStockMovements(options: { limit?: number; materialId?: string } = {}): Promise<StockMovementDTO[]> {
  const rows = await prisma.stockMovement.findMany({
    where: options.materialId ? { materialId: options.materialId } : undefined,
    include: {
      material: { select: { name: true, code: true, unit: true } },
      warehouse: { select: { name: true } },
      user: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: options.limit ?? 100,
  });
  return rows.map((m) => ({
    id: m.id,
    materialId: m.materialId,
    materialName: m.material.name,
    materialCode: m.material.code,
    warehouseName: m.warehouse.name,
    movementType: m.movementType,
    quantity: decNum(m.quantity),
    unit: m.material.unit,
    unitCost: m.unitCost !== null ? decNum(m.unitCost) : null,
    referenceType: m.referenceType,
    referenceId: m.referenceId,
    referenceNo: m.referenceNo,
    notes: m.notes,
    createdByName: m.user.name,
    createdAt: m.createdAt.toISOString(),
  }));
}
