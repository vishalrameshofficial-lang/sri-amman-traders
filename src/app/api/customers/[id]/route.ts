import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  ApiError,
} from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { getCustomerDetail, updateCustomer } from "@/services/customers.service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = withApi<Ctx>(async (_request, { params }) => {
  const { id } = await params;
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canManageCustomers") &&
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canViewProfit")
  ) {
    throw new ApiError(403, "You do not have permission to view this customer.");
  }
  const detail = await getCustomerDetail(id);
  return NextResponse.json({ detail });
});

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const customer = await updateCustomer(user, id, body, getClientIp(request));
  return NextResponse.json({ customer });
});
