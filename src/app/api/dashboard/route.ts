import { NextResponse } from "next/server";
import { withApi, requireApiUser } from "@/lib/api";
import { getDashboardData } from "@/services/reports.service";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  const data = await getDashboardData(user);
  return NextResponse.json({ dashboard: data });
});
