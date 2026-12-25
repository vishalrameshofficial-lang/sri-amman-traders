import { NextResponse } from "next/server";
import { withApi, assertSameOrigin, getClientIp } from "@/lib/api";
import {
  SESSION_COOKIE_NAME,
  clearSessionCookie,
  deleteSessionByToken,
  getSessionUser,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const user = await getSessionUser();

  if (token) {
    await deleteSessionByToken(token);
  }
  await clearSessionCookie();

  if (user && token) {
    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: "LOGOUT",
          entityType: "User",
          entityId: user.id,
          ipAddress: getClientIp(request).slice(0, 64),
        },
      })
      .catch(() => undefined);
  }

  return NextResponse.json({ ok: true });
});
