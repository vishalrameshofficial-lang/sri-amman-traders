import { NextResponse } from "next/server";
import { withApi, requireApiUser, parseQuery, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { uuid } from "@/lib/validation";
import { z } from "zod";
import { listOutstandingInvoicesForCustomer } from "@/services/payment.service";

const querySchema = z.object({ customerId: uuid });

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (!hasPermission(user, "canRecordPayment") && !hasPermission(user, "canManageCustomers")) {
    throw new ApiError(403, "You do not have permission to view outstanding invoices.");
  }
  const query = parseQuery(request, querySchema);
  const invoices = await listOutstandingInvoicesForCustomer(query.customerId);
  return NextResponse.json({ invoices });
});
