import { NextResponse } from "next/server";
import { withApi, requireApiUser, assertSameOrigin, getClientIp } from "@/lib/api";
import { deleteExpense } from "@/services/expense.service";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = withApi<Ctx>(async (request, { params }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const user = await requireApiUser();
  await deleteExpense(user, id, getClientIp(request));
  return NextResponse.json({ ok: true });
});
