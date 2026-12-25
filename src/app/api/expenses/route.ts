import { NextResponse } from "next/server";
import { z } from "zod";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
  parseQuery,
  ApiError,
} from "@/lib/api";
import { parseDateInput } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { createExpense, listExpenses } from "@/services/expense.service";

const listQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (!hasPermission(user, "canManageExpenses") && !hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view expenses.");
  }
  const query = parseQuery(request, listQuerySchema);
  const expenses = await listExpenses({
    from: query.from ? parseDateInput(query.from) : undefined,
    to: query.to ? parseDateInput(query.to) : undefined,
  });
  return NextResponse.json({ expenses });
});

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const expense = await createExpense(user, body, getClientIp(request));
  return NextResponse.json({ expense }, { status: 201 });
});
