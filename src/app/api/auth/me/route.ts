import { NextResponse } from "next/server";
import { withApi, requireApiUser } from "@/lib/api";

export const GET = withApi(async () => {
  const user = await requireApiUser();
  return NextResponse.json({ user });
});
