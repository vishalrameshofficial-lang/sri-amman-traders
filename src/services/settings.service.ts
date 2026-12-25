import { Prisma, type CompanySettings, type Warehouse } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { gstRatesStringSchema, settingsUpdateSchema, warehouseSchema, warehouseUpdateSchema } from "@/lib/validation";
import type { SettingsDTO, WarehouseDTO } from "@/types";
import type { z } from "zod";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE" };

export function toSettingsDTO(settings: CompanySettings): SettingsDTO {
  return {
    companyName: settings.companyName,
    legalName: settings.legalName,
    gstin: settings.gstin,
    pan: settings.pan,
    phone: settings.phone,
    email: settings.email,
    address: settings.address,
    city: settings.city,
    state: settings.state,
    stateCode: settings.stateCode,
    pincode: settings.pincode,
    bankName: settings.bankName,
    bankAccountNumber: settings.bankAccountNumber,
    bankIfsc: settings.bankIfsc,
    bankBranch: settings.bankBranch,
    invoicePrefix: settings.invoicePrefix,
    fyStartMonth: settings.fyStartMonth,
    defaultGstRate: settings.defaultGstRate.toNumber(),
    gstRates: settings.gstRates,
    logoKey: settings.logoKey,
    signatureName: settings.signatureName,
    termsAndConditions: settings.termsAndConditions,
  };
}

/** Returns the single company settings row, creating safe defaults if absent. */
export async function getSettingsInTx(db: Prisma.TransactionClient): Promise<CompanySettings> {
  return db.companySettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      companyName: "SRI AMMAN TRADERS",
      legalName: "Sri Amman Traders",
      state: process.env.DEFAULT_STATE ?? "Tamil Nadu",
      stateCode: process.env.DEFAULT_STATE_CODE ?? "33",
      invoicePrefix: process.env.INVOICE_PREFIX ?? "SAT",
      fyStartMonth: Number(process.env.INVOICE_FINANCIAL_YEAR_START_MONTH ?? 4) || 4,
      defaultGstRate: new Prisma.Decimal(18),
      gstRates: "0,5,12,18,28",
    },
  });
}

export async function getSettings(): Promise<CompanySettings> {
  return getSettingsInTx(prisma);
}

export async function getDefaultWarehouse(db: Prisma.TransactionClient = prisma): Promise<Warehouse> {
  const preferred = await db.warehouse.findFirst({
    where: { isActive: true, isDefault: true },
    orderBy: { createdAt: "asc" },
  });
  if (preferred) return preferred;

  const fallback = await db.warehouse.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "asc" },
  });
  if (fallback) return fallback;

  return db.warehouse.create({
    data: { name: "Main Warehouse", location: null, isDefault: true, isActive: true },
  });
}

export function toWarehouseDTO(warehouse: Warehouse): WarehouseDTO {
  return {
    id: warehouse.id,
    name: warehouse.name,
    location: warehouse.location,
    isDefault: warehouse.isDefault,
    isActive: warehouse.isActive,
  };
}

export async function listWarehouses(options: { includeInactive?: boolean } = {}): Promise<WarehouseDTO[]> {
  const rows = await prisma.warehouse.findMany({
    where: options.includeInactive === false ? { isActive: true } : undefined,
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
  return rows.map(toWarehouseDTO);
}

export async function updateSettings(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<SettingsDTO> {
  if (actor.role !== "OWNER") throw new ApiError(403, "Only the owner can change company settings.");
  const parsed = settingsUpdateSchema.parse(rawInput);
  const gstRates = gstRatesStringSchema.parse(parsed.gstRates);
  const before = await getSettings();

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.companySettings.update({
      where: { id: "default" },
      data: {
        companyName: parsed.companyName,
        legalName: parsed.legalName,
        gstin: parsed.gstin,
        pan: parsed.pan,
        phone: parsed.phone,
        email: parsed.email,
        address: parsed.address,
        city: parsed.city,
        state: parsed.state,
        stateCode: parsed.stateCode,
        pincode: parsed.pincode,
        bankName: parsed.bankName,
        bankAccountNumber: parsed.bankAccountNumber,
        bankIfsc: parsed.bankIfsc,
        bankBranch: parsed.bankBranch,
        invoicePrefix: parsed.invoicePrefix,
        fyStartMonth: parsed.fyStartMonth,
        defaultGstRate: new Prisma.Decimal(parsed.defaultGstRate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
        gstRates,
        logoKey: parsed.logoKey,
        signatureName: parsed.signatureName,
        termsAndConditions: parsed.termsAndConditions,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "SETTINGS_UPDATED",
      entityType: "CompanySettings",
      entityId: "default",
      oldValue: toSettingsDTO(before),
      newValue: toSettingsDTO(row),
      ipAddress: ipAddress ?? null,
    });
    return row;
  });

  return toSettingsDTO(updated);
}

type WarehouseInput = z.infer<typeof warehouseSchema>;

export async function createWarehouse(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<WarehouseDTO> {
  if (actor.role !== "OWNER") throw new ApiError(403, "Only the owner can manage warehouses.");
  const input: WarehouseInput = warehouseSchema.parse(rawInput);
  const created = await prisma.$transaction(async (tx) => {
    const count = await tx.warehouse.count();
    const makeDefault = input.isDefault === true || count === 0;
    if (makeDefault) {
      await tx.warehouse.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
    }
    const row = await tx.warehouse.create({
      data: {
        name: input.name,
        location: input.location ?? null,
        isActive: input.isActive ?? true,
        isDefault: makeDefault,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "WAREHOUSE_CREATED",
      entityType: "Warehouse",
      entityId: row.id,
      newValue: toWarehouseDTO(row),
      ipAddress: ipAddress ?? null,
    });
    return row;
  });
  return toWarehouseDTO(created);
}

export async function updateWarehouse(actor: Actor, id: string, rawInput: unknown, ipAddress?: string | null): Promise<WarehouseDTO> {
  if (actor.role !== "OWNER") throw new ApiError(403, "Only the owner can manage warehouses.");
  const input = warehouseUpdateSchema.parse(rawInput);
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.warehouse.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Warehouse not found.");

    const nextIsActive = input.isActive ?? existing.isActive;
    let nextIsDefault = input.isDefault ?? existing.isDefault;

    if (existing.isDefault && (nextIsActive === false || nextIsDefault === false)) {
      throw new ApiError(422, "Set another warehouse as the default before deactivating or unsetting the current default.");
    }
    if (nextIsDefault && !existing.isDefault) {
      if (!nextIsActive) throw new ApiError(422, "An inactive warehouse cannot be the default.");
      const otherActive = await tx.warehouse.count({ where: { isActive: true, id: { not: id } } });
      if (otherActive === 0 && nextIsActive) {
        // allow switching if there is another active; otherwise this is the only one and already default
      }
      await tx.warehouse.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
    }
    if (!nextIsActive && !nextIsDefault) {
      const otherActive = await tx.warehouse.count({ where: { isActive: true, id: { not: id } } });
      if (otherActive === 0) throw new ApiError(422, "At least one active warehouse is required.");
    }

    const row = await tx.warehouse.update({
      where: { id },
      data: {
        name: input.name ?? existing.name,
        location: input.location !== undefined ? input.location : existing.location,
        isActive: nextIsActive,
        isDefault: nextIsDefault,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "WAREHOUSE_UPDATED",
      entityType: "Warehouse",
      entityId: id,
      oldValue: toWarehouseDTO(existing),
      newValue: toWarehouseDTO(row),
      ipAddress: ipAddress ?? null,
    });
    return row;
  });
  return toWarehouseDTO(updated);
}
