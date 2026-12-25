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
import { parseDateInput } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { uuid } from "@/lib/validation";
import { listPayments, recordPayment } from "@/services/payment.service";

const listQuerySchema = z.object({
  partyType: z.enum(["CUSTOMER", "SUPPLIER"]).optional(),
  partyId: uuid.optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canManageCustomers") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view payments.");
  }
  const query = parseQuery(request, listQuerySchema);
  const payments = await listPayments({
    partyType: query.partyType,
    partyId: query.partyId,
    from: query.from ? parseDateInput(query.from) : undefined,
    to: query.to ? parseDateInput(query.to) : undefined,
  });
  return NextResponse.json({ payments });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const payment = await recordPayment(user, body, getClientIp(request));
  return NextResponse.json({ payment }, { status: 201 });
});
