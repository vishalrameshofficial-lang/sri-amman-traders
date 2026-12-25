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
import {
  createMaterial,
  listMaterials,
  redactMaterialDTO,
} from "@/services/materials.service";

const listQuerySchema = z.object({
  includeInactive: z.enum(["0", "1"]).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canViewMaterials") &&
    !hasPermission(user, "canChangePrice") &&
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canManageInventory") &&
    !hasPermission(user, "canManagePurchases") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view materials.");
  }
  const query = parseQuery(request, listQuerySchema);
  const materials = await listMaterials({ includeInactive: query.includeInactive === "1" });
  return NextResponse.json({ materials: materials.map((m) => redactMaterialDTO(user, m)) });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const material = await createMaterial(user, body, getClientIp(request));
  return NextResponse.json({ material: redactMaterialDTO(user, material) }, { status: 201 });
});
