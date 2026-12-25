import { NextResponse } from "next/server";
import { withApi, requireApiUser, ApiError } from "@/lib/api";
import { hasPermission } from "@/lib/permissions";
import { listSupplierOptions } from "@/services/suppliers.service";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  if (
    !hasPermission(user, "canManageSuppliers") &&
    !hasPermission(user, "canManagePurchases") &&
    !hasPermission(user, "canRecordPayment")
  ) {
    throw new ApiError(403, "You do not have permission to view suppliers.");
  }
  const suppliers = await listSupplierOptions();
  return NextResponse.json({ suppliers });
});
