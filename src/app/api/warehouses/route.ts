import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { createWarehouse, listWarehouses } from "@/services/settings.service";

export const GET = withApi(async () => {
  await requireApiUser();
  const warehouses = await listWarehouses();
  return NextResponse.json({ warehouses });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const warehouse = await createWarehouse(user, body, getClientIp(request));
  return NextResponse.json({ warehouse }, { status: 201 });
});
