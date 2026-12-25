import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { updateWarehouse } from "@/services/settings.service";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const warehouse = await updateWarehouse(user, id, body, getClientIp(request));
  return NextResponse.json({ warehouse });
});
