import { NextResponse } from "next/server";
import {
  withApi,
  requireApiUser,
  assertSameOrigin,
  readJsonBody,
  getClientIp,
} from "@/lib/api";
import { getSettings, toSettingsDTO, updateSettings } from "@/services/settings.service";

export const GET = withApi(async () => {
  await requireApiUser();
  const settings = await getSettings();
  return NextResponse.json({ settings: toSettingsDTO(settings) });
});

export const PUT = withApi(async (request) => {
  assertSameOrigin(request);
  const user = await requireApiUser();
  const body = await readJsonBody(request);
  const settings = await updateSettings(user, body, getClientIp(request));
  return NextResponse.json({ settings });
});
