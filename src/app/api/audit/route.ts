import { NextResponse } from "next/server";
import { withApi, requireApiUser, parseQuery, ApiError } from "@/lib/api";
import { auditQuerySchema } from "@/lib/validation";
import { listAuditLogs } from "@/services/audit.service";

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (user.role !== "OWNER") throw new ApiError(403, "Only the owner can view audit logs.");
  const query = parseQuery(request, auditQuerySchema);
  const logs = await listAuditLogs(user, {
    limit: query.limit,
    entityType: query.entityType || undefined,
    action: query.action || undefined,
  });
  return NextResponse.json({ logs });
});
