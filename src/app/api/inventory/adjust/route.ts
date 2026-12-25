import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { adjustStock } from "@/services/inventory.service";

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const result = await adjustStock(user, body, getClientIp(request));
  return NextResponse.json({ stock: result });
});
