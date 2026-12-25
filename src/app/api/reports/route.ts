import { NextResponse } from "next/server";
import { withApi, requireApiUser, parseQuery, ApiError } from "@/lib/api";
import { parseDateInput } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { z } from "zod";
import { defaultReportRange, getReportData } from "@/services/reports.service";

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const GET = withApi(async (request) => {
  const user = await requireApiUser();
  if (!hasPermission(user, "canViewProfit")) {
    throw new ApiError(403, "You do not have permission to view financial reports.");
  }
  const query = parseQuery(request, querySchema);
  const defaults = defaultReportRange();
  const from = query.from ? parseDateInput(query.from) : defaults.from;
  const to = query.to ? parseDateInput(query.to) : defaults.to;
  const report = await getReportData(user, from, to);
  return NextResponse.json({ report });
});
