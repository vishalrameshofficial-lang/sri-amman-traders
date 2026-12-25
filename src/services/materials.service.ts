import { Prisma, type Material, type MaterialPrice } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { formatDateInput, todayDate } from "@/lib/dates";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { materialCreateSchema, materialUpdateSchema } from "@/lib/validation";
import { applyMaterialPriceInTx, decNum, toDec } from "@/services/pricing.service";
import type { MaterialDTO, PriceHistoryDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

function activePrice(prices: MaterialPrice[], onDate: Date): MaterialPrice | null {
  return (
    prices
      .filter(
        (p) =>
          p.effectiveFrom.getTime() <= onDate.getTime() &&
          (!p.effectiveTo || p.effectiveTo.getTime() > onDate.getTime()),
      )
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0] ?? null
  );
}

function scheduledPrice(prices: MaterialPrice[], onDate: Date): MaterialPrice | null {
  return (
    prices
      .filter((p) => p.effectiveFrom.getTime() > onDate.getTime())
      .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0] ?? null
  );
}

type MaterialWithRelations = Material & {
  prices: MaterialPrice[];
  stockBalances?: Array<{ availableQuantity: Prisma.Decimal }>;
};

export function materialToDTO(material: MaterialWithRelations, onDate: Date = todayDate()): MaterialDTO {
  const current = activePrice(material.prices, onDate);
  const scheduled = scheduledPrice(material.prices, onDate);
  const stockTotal = (material.stockBalances ?? []).reduce(
    (acc, balance) => acc.plus(toDec(balance.availableQuantity)),
    new Prisma.Decimal(0),
  );
  return {
    id: material.id,
    code: material.code,
    name: material.name,
    grade: material.grade,
    hsnCode: material.hsnCode,
    unit: material.unit,
    gstRate: decNum(material.gstRate),
    minimumStock: decNum(material.minimumStock),
    isActive: material.isActive,
    purchasePrice: current ? decNum(current.purchasePrice) : null,
    sellingPrice: current ? decNum(current.sellingPrice) : null,
    priceEffectiveFrom: current ? formatDateInput(current.effectiveFrom) : null,
    scheduledChange: scheduled
      ? {
          purchasePrice: decNum(scheduled.purchasePrice),
          sellingPrice: decNum(scheduled.sellingPrice),
          effectiveFrom: formatDateInput(scheduled.effectiveFrom),
        }
      : null,
    stockTotal: stockTotal.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP).toNumber(),
  };
}

const materialInclude = {
  prices: { orderBy: { effectiveFrom: "desc" as const } },
  stockBalances: true,
};

export async function listMaterials(options: { includeInactive?: boolean } = {}): Promise<MaterialDTO[]> {
  const rows = await prisma.material.findMany({
    where: options.includeInactive ? undefined : { isActive: true },
    include: materialInclude,
    orderBy: [{ name: "asc" }],
  });
  const today = todayDate();
  return rows.map((row) => materialToDTO(row, today));
}

export async function getMaterialDTO(id: string): Promise<MaterialDTO> {
  const row = await prisma.material.findUnique({ where: { id }, include: materialInclude });
  if (!row) throw new ApiError(404, "Material not found.");
  return materialToDTO(row);
}

/**
 * Cost prices (purchase price and purchase price of scheduled changes) are
 * commercial secrets: employees may only see them with `canChangePrice` or
 * `canViewProfit`. Selling prices remain visible with `canViewMaterials`.
 */
export function canSeeCostPrices(actor: { role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet }): boolean {
  return hasPermission(actor, "canChangePrice") || hasPermission(actor, "canViewProfit");
}

export function redactMaterialDTO(
  actor: { role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet },
  dto: MaterialDTO,
): MaterialDTO {
  if (canSeeCostPrices(actor)) return dto;
  return {
    ...dto,
    purchasePrice: null,
    scheduledChange: dto.scheduledChange ? { ...dto.scheduledChange, purchasePrice: null } : null,
  };
}

export async function listPriceHistory(materialId?: string, limit = 100): Promise<PriceHistoryDTO[]> {
  const rows = await prisma.priceHistory.findMany({
    where: materialId ? { materialId } : undefined,
    include: { material: { select: { name: true } }, user: { select: { name: true } } },
    orderBy: { changedAt: "desc" },
    take: limit,
  });
  return rows.map((row) => ({
    id: row.id,
    materialId: row.materialId,
    materialName: row.material.name,
    oldPurchasePrice: row.oldPurchasePrice !== null ? decNum(row.oldPurchasePrice) : null,
    newPurchasePrice: decNum(row.newPurchasePrice),
    oldSellingPrice: row.oldSellingPrice !== null ? decNum(row.oldSellingPrice) : null,
    newSellingPrice: decNum(row.newSellingPrice),
    effectiveFrom: formatDateInput(row.effectiveFrom),
    reason: row.reason,
    changedByName: row.user.name,
    changedAt: row.changedAt.toISOString(),
  }));
}

export async function createMaterial(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<MaterialDTO> {
  if (!hasPermission(actor, "canChangePrice")) {
    throw new ApiError(403, "You do not have permission to add materials or set prices.");
  }
  const input = materialCreateSchema.parse(rawInput);

  const created = await prisma.$transaction(async (tx) => {
    const existing = await tx.material.findUnique({ where: { code: input.code } });
    if (existing) throw new ApiError(409, `A material with code ${input.code} already exists.`);

    const material = await tx.material.create({
      data: {
        code: input.code,
        name: input.name,
        grade: input.grade ?? null,
        hsnCode: input.hsnCode ?? null,
        unit: input.unit,
        gstRate: new Prisma.Decimal(input.gstRate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
        minimumStock: new Prisma.Decimal(input.minimumStock).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP),
        isActive: input.isActive ?? true,
      },
    });

    if (input.initialPurchasePrice !== undefined && input.initialSellingPrice !== undefined) {
      const effectiveFrom = input.initialEffectiveFrom ?? formatDateInput(todayDate());
      await applyMaterialPriceInTx(
        tx,
        actor,
        material,
        {
          purchasePrice: input.initialPurchasePrice,
          sellingPrice: input.initialSellingPrice,
          effectiveFrom,
          reason: "Opening price",
        },
        { ipAddress },
      );
    }

    await writeAudit(tx, {
      userId: actor.id,
      action: "MATERIAL_CREATED",
      entityType: "Material",
      entityId: material.id,
      newValue: {
        code: material.code,
        name: material.name,
        grade: material.grade,
        hsnCode: material.hsnCode,
        unit: material.unit,
        gstRate: input.gstRate,
        minimumStock: input.minimumStock,
      },
      ipAddress: ipAddress ?? null,
    });

    return tx.material.findUniqueOrThrow({ where: { id: material.id }, include: materialInclude });
  });

  return materialToDTO(created);
}

export async function updateMaterial(
  actor: Actor,
  id: string,
  rawInput: unknown,
  ipAddress?: string | null,
): Promise<MaterialDTO> {
  if (!hasPermission(actor, "canChangePrice")) {
    throw new ApiError(403, "You do not have permission to edit materials.");
  }
  const input = materialUpdateSchema.parse(rawInput);
  if (Object.keys(input).length === 0) throw new ApiError(422, "No changes were provided.");

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.material.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Material not found.");
    if (input.code && input.code !== existing.code) {
      const duplicate = await tx.material.findUnique({ where: { code: input.code } });
      if (duplicate) throw new ApiError(409, `A material with code ${input.code} already exists.`);
    }

    await tx.material.update({
      where: { id },
      data: {
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.grade !== undefined ? { grade: input.grade } : {}),
        ...(input.hsnCode !== undefined ? { hsnCode: input.hsnCode } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.gstRate !== undefined
          ? { gstRate: new Prisma.Decimal(input.gstRate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) }
          : {}),
        ...(input.minimumStock !== undefined
          ? { minimumStock: new Prisma.Decimal(input.minimumStock).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP) }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    await writeAudit(tx, {
      userId: actor.id,
      action: "MATERIAL_UPDATED",
      entityType: "Material",
      entityId: id,
      oldValue: {
        code: existing.code,
        name: existing.name,
        grade: existing.grade,
        hsnCode: existing.hsnCode,
        unit: existing.unit,
        gstRate: existing.gstRate.toString(),
        minimumStock: existing.minimumStock.toString(),
        isActive: existing.isActive,
      },
      newValue: input,
      ipAddress: ipAddress ?? null,
    });

    return tx.material.findUniqueOrThrow({ where: { id }, include: materialInclude });
  });

  return materialToDTO(updated);
}
