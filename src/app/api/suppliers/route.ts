import { NextResponse } from "next/server";
import { z } from "zod";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  parseQuery,
  ApiError,
} from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { createSupplier, listSuppliers } from "@/services/suppliers.service";

const listQuerySchema = z.object({
  includeInactive: z.enum(["0", "1"]).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canManageSuppliers") &&
    !hasPermission(user, "canManagePurchases") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view suppliers.");
  }
  const query = parseQuery(request, listQuerySchema);
  const suppliers = await listSuppliers({ includeInactive: query.includeInactive === "1" });
  return NextResponse.json({ suppliers });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const supplier = await createSupplier(user, body, getClientIp(request));
  return NextResponse.json({ supplier }, { status: 201 });
});
