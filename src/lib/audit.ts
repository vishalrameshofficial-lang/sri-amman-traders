import type { Prisma } from "@prisma/client";

type AuditInput = {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
};

function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Append an audit log entry. Pass the transaction client whenever the audited
 * change is part of a transaction so the log commits or rolls back with it.
 */
export async function writeAudit(db: Prisma.TransactionClient, entry: AuditInput): Promise<void> {
  const oldValue = toJson(entry.oldValue);
  const newValue = toJson(entry.newValue);
  await db.auditLog.create({
    data: {
      userId: entry.userId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      ...(oldValue !== undefined ? { oldValue } : {}),
      ...(newValue !== undefined ? { newValue } : {}),
      ipAddress: entry.ipAddress ?? null,
    },
  });
}
