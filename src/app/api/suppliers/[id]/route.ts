import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  ApiError,
} from "@/lib/api";
import { updateSupplier } from "@/services/suppliers.service";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const supplier = await updateSupplier(user, id, body, getClientIp(request));
  if (!supplier) throw new ApiError(404, "Supplier not found.");
  return NextResponse.json({ supplier });
});
