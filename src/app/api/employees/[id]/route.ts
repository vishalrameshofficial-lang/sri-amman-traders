import { NextResponse } from "next/server";
import {
  withApi,
  requireApiPermission,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { updateEmployee } from "@/services/user.service";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiPermission("canManageEmployees");
  const body = await readJsonBody(request);
  const employee = await updateEmployee(user, id, body, getClientIp(request));
  return NextResponse.json({ employee });
});
