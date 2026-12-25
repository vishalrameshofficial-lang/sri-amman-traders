import { NextResponse } from "next/server";
import { withApi, requireApiUser, parseQuery, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { uuid } from "@/lib/validation";
import { z } from "zod";
import { getBillingCatalog } from "@/services/billing.service";

const querySchema = z.object({
  customerId: uuid.optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (!hasPermission(user, "canCreateInvoice") && !hasPermission(user, "canViewMaterials")) {
    throw new ApiError(403, "You do not have permission to view the billing catalogue.");
  }
  const query = parseQuery(request, querySchema);
  const materials = await getBillingCatalog(user, query.customerId ?? null, query.date ?? null);
  return NextResponse.json({ materials });
});
