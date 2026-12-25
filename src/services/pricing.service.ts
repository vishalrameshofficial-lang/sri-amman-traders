import { Prisma, type CustomerPrice, type Material, type MaterialPrice } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { parseDateInput, todayDate, formatDateInput } from "@/lib/dates";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import type { z } from "zod";
import type { customerPriceSchema, materialPriceSchema } from "@/lib/validation";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };
type Db = Prisma.TransactionClient;

export function toDec(value: Prisma.Decimal | number | string): Prisma.Decimal {
  return new Prisma.Decimal(typeof value === "string" ? value : value.toString());
}

export function decNum(value: Prisma.Decimal | number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return new Prisma.Decimal(value.toString()).toNumber();
}

export async function getMaterialPriceAt(
  db: Db,
  materialId: string,
  onDate: Date,
): Promise<MaterialPrice | null> {
  return db.materialPrice.findFirst({
    where: {
      materialId,
      effectiveFrom: { lte: onDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: onDate } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function getCustomerPriceAt(
  db: Db,
  customerId: string,
  materialId: string,
  onDate: Date,
): Promise<CustomerPrice | null> {
  return db.customerPrice.findFirst({
    where: {
      customerId,
      materialId,
      validFrom: { lte: onDate },
      OR: [{ validUntil: null }, { validUntil: { gte: onDate } }],
    },
    orderBy: { validFrom: "desc" },
  });
}

export type ResolvedPrice = {
  /** Price actually billed: customer-specific agreed price if active, otherwise the list selling price. */
  unitPrice: Prisma.Decimal;
  /** List selling price effective on the date. */
  listPrice: Prisma.Decimal;
  /** Purchase price effective on the date (COGS snapshot). */
  purchasePrice: Prisma.Decimal;
  source: "CUSTOMER" | "LIST";
  customerPriceId: string | null;
};

/**
 * Resolves the authorised selling price and cost for a material on a date.
 * The owner's effective-dated material price is always required; an active
 * customer-specific agreed price overrides only the selling price.
 */
export async function resolveOfficialPrice(
  db: Db,
  material: Pick<Material, "id" | "name">,
  customerId: string | null,
  onDate: Date,
): Promise<ResolvedPrice> {
  const price = await getMaterialPriceAt(db, material.id, onDate);
  if (!price) {
    throw new ApiError(
      400,
      `No selling price is configured for ${material.name} on ${formatDateInput(onDate)}. Ask the owner to set a price effective on or before this date.`,
    );
  }
  let customerPrice: CustomerPrice | null = null;
  if (customerId) {
    customerPrice = await getCustomerPriceAt(db, customerId, material.id, onDate);
  }
  return {
    unitPrice: customerPrice ? toDec(customerPrice.agreedPrice) : toDec(price.sellingPrice),
    listPrice: toDec(price.sellingPrice),
    purchasePrice: toDec(price.purchasePrice),
    source: customerPrice ? "CUSTOMER" : "LIST",
    customerPriceId: customerPrice?.id ?? null,
  };
}

type MaterialPriceInput = z.infer<typeof materialPriceSchema>;

/**
 * Applies a price revision using effective-dated rows.
 *
 * Rules:
 *  - Revisions may take effect from today or a future date (scheduling).
 *  - A revision cannot be inserted before the latest scheduled revision.
 *  - A revision on the same date as the latest revision edits that revision.
 *  - Earlier rows are closed (effectiveTo = new date) and never rewritten.
 *  - Every change appends price_history and audit_logs entries.
 *
 * Finalized invoices store their own price snapshots, so they are never affected.
 */
export async function applyMaterialPriceInTx(
  tx: Db,
  actor: { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet },
  material: Pick<Material, "id" | "name" | "code">,
  input: { purchasePrice: number; sellingPrice: number; effectiveFrom: string; reason?: string | null },
  options: { allowPastInitial?: boolean; ipAddress?: string | null } = {},
) {
  const effectiveFrom = parseDateInput(input.effectiveFrom);
  const today = todayDate();
  const latest = await tx.materialPrice.findFirst({
    where: { materialId: material.id },
    orderBy: { effectiveFrom: "desc" },
  });

  if (!latest) {
    if (effectiveFrom < today) {
      throw new ApiError(422, "The opening price can only take effect from today or a future date.");
    }
  } else {
    if (effectiveFrom < latest.effectiveFrom) {
      throw new ApiError(
        422,
        `A later price revision is already scheduled for ${formatDateInput(latest.effectiveFrom)}. Choose that date or later.`,
      );
    }
    if (effectiveFrom < today) {
      throw new ApiError(422, "Price revisions can only take effect from today or a future date.");
    }
  }

  const purchasePrice = new Prisma.Decimal(input.purchasePrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const sellingPrice = new Prisma.Decimal(input.sellingPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  if (purchasePrice.lt(0) || sellingPrice.lt(0)) {
    throw new ApiError(422, "Prices cannot be negative.");
  }

  let saved: MaterialPrice;
  let action: string;

  if (latest && effectiveFrom.getTime() === latest.effectiveFrom.getTime()) {
    // Revise the latest scheduled/open revision in place.
    saved = await tx.materialPrice.update({
      where: { id: latest.id },
      data: { purchasePrice, sellingPrice, changedBy: actor.id },
    });
    action = "MATERIAL_PRICE_REVISED";
  } else {
    if (latest) {
      await tx.materialPrice.update({
        where: { id: latest.id },
        data: { effectiveTo: effectiveFrom },
      });
    }
    saved = await tx.materialPrice.create({
      data: {
        materialId: material.id,
        purchasePrice,
        sellingPrice,
        effectiveFrom,
        effectiveTo: null,
        changedBy: actor.id,
      },
    });
    action = effectiveFrom > today ? "MATERIAL_PRICE_SCHEDULED" : "MATERIAL_PRICE_UPDATED";
  }

  await tx.priceHistory.create({
    data: {
      materialId: material.id,
      oldPurchasePrice: latest ? latest.purchasePrice : null,
      newPurchasePrice: purchasePrice,
      oldSellingPrice: latest ? latest.sellingPrice : null,
      newSellingPrice: sellingPrice,
      effectiveFrom,
      reason: input.reason ?? null,
      changedBy: actor.id,
    },
  });

  await writeAudit(tx, {
    userId: actor.id,
    action,
    entityType: "MaterialPrice",
    entityId: saved.id,
    oldValue: latest
      ? {
          materialId: material.id,
          purchasePrice: latest.purchasePrice.toString(),
          sellingPrice: latest.sellingPrice.toString(),
          effectiveFrom: formatDateInput(latest.effectiveFrom),
          effectiveTo: latest.effectiveTo ? formatDateInput(latest.effectiveTo) : null,
        }
      : undefined,
    newValue: {
      materialId: material.id,
      purchasePrice: purchasePrice.toString(),
      sellingPrice: sellingPrice.toString(),
      effectiveFrom: formatDateInput(saved.effectiveFrom),
      effectiveTo: saved.effectiveTo ? formatDateInput(saved.effectiveTo) : null,
      reason: input.reason ?? null,
    },
    ipAddress: options.ipAddress ?? null,
  });

  return saved;
}

export async function updateMaterialPrice(
  actor: Actor,
  materialId: string,
  input: MaterialPriceInput,
  ipAddress?: string | null,
) {
  if (!hasPermission(actor, "canChangePrice")) {
    throw new ApiError(403, "You do not have permission to change material prices.");
  }
  return prisma.$transaction(async (tx) => {
    const material = await tx.material.findUnique({ where: { id: materialId } });
    if (!material) throw new ApiError(404, "Material not found.");
    return applyMaterialPriceInTx(
      tx,
      actor,
      material,
      {
        purchasePrice: input.purchasePrice,
        sellingPrice: input.sellingPrice,
        effectiveFrom: input.effectiveFrom,
        reason: input.reason ?? null,
      },
      { ipAddress },
    );
  });
}

type CustomerPriceInput = z.infer<typeof customerPriceSchema>;

export async function addCustomerPrice(
  actor: Actor,
  customerId: string,
  input: CustomerPriceInput,
  ipAddress?: string | null,
) {
  if (!hasPermission(actor, "canChangePrice")) {
    throw new ApiError(403, "You do not have permission to set customer-specific prices.");
  }
  const validFrom = input.validFrom ? parseDateInput(input.validFrom) : todayDate();
  const validUntil = input.validUntil ? parseDateInput(input.validUntil) : null;
  if (validUntil && validUntil < validFrom) {
    throw new ApiError(422, "'Valid until' must be on or after 'Valid from'.");
  }
  return prisma.$transaction(async (tx) => {
    const [customer, material] = await Promise.all([
      tx.customer.findUnique({ where: { id: customerId } }),
      tx.material.findUnique({ where: { id: input.materialId } }),
    ]);
    if (!customer) throw new ApiError(404, "Customer not found.");
    if (!material) throw new ApiError(404, "Material not found.");
    if (!material.isActive) throw new ApiError(422, "Cannot set a price for an inactive material.");

    const agreedPrice = new Prisma.Decimal(input.agreedPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const created = await tx.customerPrice.create({
      data: {
        customerId,
        materialId: input.materialId,
        agreedPrice,
        validFrom,
        validUntil,
        createdBy: actor.id,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "CUSTOMER_PRICE_SET",
      entityType: "CustomerPrice",
      entityId: created.id,
      newValue: {
        customerId,
        customerName: customer.name,
        materialId: material.id,
        materialName: material.name,
        agreedPrice: agreedPrice.toString(),
        validFrom: formatDateInput(validFrom),
        validUntil: validUntil ? formatDateInput(validUntil) : null,
      },
      ipAddress: ipAddress ?? null,
    });
    return created;
  });
}

export async function deleteCustomerPrice(actor: Actor, priceId: string, ipAddress?: string | null) {
  if (!hasPermission(actor, "canChangePrice")) {
    throw new ApiError(403, "You do not have permission to remove customer-specific prices.");
  }
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customerPrice.findUnique({
      where: { id: priceId },
      include: { customer: true, material: true },
    });
    if (!existing) throw new ApiError(404, "Customer price not found.");
    await tx.customerPrice.delete({ where: { id: priceId } });
    await writeAudit(tx, {
      userId: actor.id,
      action: "CUSTOMER_PRICE_REMOVED",
      entityType: "CustomerPrice",
      entityId: priceId,
      oldValue: {
        customerId: existing.customerId,
        customerName: existing.customer.name,
        materialName: existing.material.name,
        agreedPrice: existing.agreedPrice.toString(),
        validFrom: formatDateInput(existing.validFrom),
        validUntil: existing.validUntil ? formatDateInput(existing.validUntil) : null,
      },
      ipAddress: ipAddress ?? null,
    });
  });
}
