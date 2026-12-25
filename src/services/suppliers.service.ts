import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { writeAudit } from "@/lib/audit";
import { hasPermission, type PermissionSet } from "@/lib/permissions";
import { resolveStateUpdate } from "@/lib/state";
import { supplierSchema, supplierUpdateSchema } from "@/lib/validation";
import { decNum } from "@/services/pricing.service";
import type { SupplierDTO, SupplierOptionDTO } from "@/types";

type Actor = { id: string; role: "OWNER" | "EMPLOYEE"; permissions: PermissionSet };

export async function listSuppliers(options: { includeInactive?: boolean } = {}): Promise<SupplierDTO[]> {
  const suppliers = await prisma.supplier.findMany({
    where: options.includeInactive ? undefined : { isActive: true },
    include: {
      purchases: { where: { status: "RECEIVED" }, select: { grandTotal: true } },
    },
    orderBy: { name: "asc" },
  });
  const payments = await prisma.payment.groupBy({
    by: ["partyId"],
    where: { partyType: "SUPPLIER" },
    _sum: { amount: true },
  });
  const paidMap = new Map(payments.map((p) => [p.partyId, decNum(p._sum.amount)]));

  return suppliers.map((s) => ({
    id: s.id,
    name: s.name,
    contactPerson: s.contactPerson,
    phone: s.phone,
    email: s.email,
    gstin: s.gstin,
    address: s.address,
    state: s.state,
    stateCode: s.stateCode,
    isActive: s.isActive,
    createdAt: s.createdAt.toISOString(),
    purchaseCount: s.purchases.length,
    totalPurchases: Math.round(s.purchases.reduce((acc, p) => acc + decNum(p.grandTotal), 0) * 100) / 100,
    totalPaid: Math.round((paidMap.get(s.id) ?? 0) * 100) / 100,
  }));
}

export async function listSupplierOptions(): Promise<SupplierOptionDTO[]> {
  const suppliers = await prisma.supplier.findMany({
    where: { isActive: true },
    select: { id: true, name: true, gstin: true, state: true, stateCode: true },
    orderBy: { name: "asc" },
  });
  return suppliers;
}

export async function createSupplier(actor: Actor, rawInput: unknown, ipAddress?: string | null): Promise<SupplierDTO> {
  if (!hasPermission(actor, "canManageSuppliers")) {
    throw new ApiError(403, "You do not have permission to add suppliers.");
  }
  const input = supplierSchema.parse(rawInput);
  const resolved = resolveStateUpdate({ state: input.state, stateCode: input.stateCode }, { state: null, stateCode: null });

  const created = await prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        name: input.name,
        contactPerson: input.contactPerson ?? null,
        phone: input.phone ?? null,
        email: input.email ?? null,
        gstin: input.gstin ?? null,
        address: input.address ?? null,
        state: resolved?.state ?? null,
        stateCode: resolved?.stateCode ?? null,
        isActive: input.isActive ?? true,
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "SUPPLIER_CREATED",
      entityType: "Supplier",
      entityId: supplier.id,
      newValue: { name: supplier.name, contactPerson: supplier.contactPerson, gstin: supplier.gstin, state: supplier.state, stateCode: supplier.stateCode },
      ipAddress: ipAddress ?? null,
    });
    return supplier;
  });

  return {
    id: created.id,
    name: created.name,
    contactPerson: created.contactPerson,
    phone: created.phone,
    email: created.email,
    gstin: created.gstin,
    address: created.address,
    state: created.state,
    stateCode: created.stateCode,
    isActive: created.isActive,
    createdAt: created.createdAt.toISOString(),
    purchaseCount: 0,
    totalPurchases: 0,
    totalPaid: 0,
  };
}

export async function updateSupplier(
  actor: Actor,
  id: string,
  rawInput: unknown,
  ipAddress?: string | null,
): Promise<SupplierDTO> {
  if (!hasPermission(actor, "canManageSuppliers")) {
    throw new ApiError(403, "You do not have permission to edit suppliers.");
  }
  const input = supplierUpdateSchema.parse(rawInput);
  if (Object.keys(input).length === 0) throw new ApiError(422, "No changes were provided.");

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.supplier.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Supplier not found.");
    const resolved = resolveStateUpdate(
      { state: input.state, stateCode: input.stateCode },
      { state: existing.state, stateCode: existing.stateCode },
    );
    const row = await tx.supplier.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.contactPerson !== undefined ? { contactPerson: input.contactPerson } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(resolved ? { state: resolved.state, stateCode: resolved.stateCode } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await writeAudit(tx, {
      userId: actor.id,
      action: "SUPPLIER_UPDATED",
      entityType: "Supplier",
      entityId: id,
      oldValue: { name: existing.name, contactPerson: existing.contactPerson, phone: existing.phone, gstin: existing.gstin, state: existing.state, stateCode: existing.stateCode, isActive: existing.isActive },
      newValue: { name: row.name, contactPerson: row.contactPerson, phone: row.phone, gstin: row.gstin, state: row.state, stateCode: row.stateCode, isActive: row.isActive },
      ipAddress: ipAddress ?? null,
    });
    return row;
  });

  return {
    id: updated.id,
    name: updated.name,
    contactPerson: updated.contactPerson,
    phone: updated.phone,
    email: updated.email,
    gstin: updated.gstin,
    address: updated.address,
    state: updated.state,
    stateCode: updated.stateCode,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
  };
}
