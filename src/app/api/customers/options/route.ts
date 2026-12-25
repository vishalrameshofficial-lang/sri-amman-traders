import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { getCustomerOptions } from "@/services/customers.service";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canCreateInvoice") &&
    !hasPermission(user, "canRecordPayment") &&
    !hasPermission(user, "canManageCustomers")
  ) {
    throw new ApiError(403, "You do not have permission to view customers.");
  }
  const customers = await getCustomerOptions();
  return NextResponse.json({ customers });
});
