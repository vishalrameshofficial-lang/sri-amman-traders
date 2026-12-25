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
import type { SessionUser } from "@/lib/auth";
import { createCustomer, listCustomers } from "@/services/customers.service";

const listQuerySchema = z.object({
  includeInactive: z.enum(["0", "1"]).optional(),
});

function canViewCustomers(user: SessionUser): boolean {
  return (
    hasPermission(user, "canManageCustomers") ||
    hasPermission(user, "canCreateInvoice") ||
    hasPermission(user, "canRecordPayment") ||
    hasPermission(user, "canViewProfit")
  );
}

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (!canViewCustomers(user)) throw new ApiError(403, "You do not have permission to view customers.");
  const query = parseQuery(request, listQuerySchema);
  const customers = await listCustomers({ includeInactive: query.includeInactive === "1" });
  return NextResponse.json({ customers });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const customer = await createCustomer(user, body, getClientIp(request));
  return NextResponse.json({ customer }, { status: 201 });
});
