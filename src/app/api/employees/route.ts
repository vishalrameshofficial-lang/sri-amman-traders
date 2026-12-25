import { NextResponse } from "next/server";
import {
  withApi,
  requireApiPermission,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { createEmployee, listEmployees } from "@/services/user.service";

export const GET = withApi(async () => {
  const user = await requireApiPermission("canManageEmployees");
  const employees = await listEmployees(user);
  return NextResponse.json({ employees });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiPermission("canManageEmployees");
  const body = await readJsonBody(request);
  const employee = await createEmployee(user, body, getClientIp(request));
  return NextResponse.json({ employee }, { status: 201 });
});
