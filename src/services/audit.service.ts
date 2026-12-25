import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import type { AuditLogDTO } from "@/types";

export async function listAuditLogs(
  actor: { role: "OWNER" | "EMPLOYEE" },
  options: { limit?: number; entityType?: string; action?: string } = {},
): Promise<AuditLogDTO[]> {
  if (actor.role !== "OWNER") throw new ApiError(403, "Only the owner can view audit logs.");
  const logs = await prisma.auditLog.findMany({
    where: {
      ...(options.entityType ? { entityType: options.entityType } : {}),
      ...(options.action ? { action: { contains: options.action, mode: "insensitive" } } : {}),
    },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: options.limit ?? 200,
  });
  return logs.map((log) => ({
    id: log.id,
    userId: log.userId,
    userName: log.user?.name ?? null,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId,
    oldValue: log.oldValue as unknown,
    newValue: log.newValue as unknown,
    createdAt: log.createdAt.toISOString(),
  }));
}
