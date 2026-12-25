import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withApi, getClientIp, assertSameOrigin, apiErrorResponse } from "@/lib/api";
import { loginSchema } from "@/lib/validation";
import { verifyPassword, DUMMY_PASSWORD_HASH } from "@/lib/password";
import { createSession, setSessionCookie } from "@/lib/auth";
import { checkLoginRateLimit, recordLoginFailure, clearLoginFailures } from "@/lib/rate-limit";
import { permissionSetFor } from "@/lib/permissions";

export const POST = withApi(async (request) => {
  assertSameOrigin(request);
  const ip = getClientIp(request);

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return apiErrorResponse(400, "Invalid request body.");
  }
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return apiErrorResponse(422, "Enter a valid email address and password.");
  }
  const { email, password } = parsed.data;
  const rateKey = `${ip}|${email}`;
  const limit = checkLoginRateLimit(rateKey);
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    const response = apiErrorResponse(
      429,
      `Too many failed sign-in attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
    );
    response.headers.set("Retry-After", String(limit.retryAfterSeconds));
    return response;
  }

  const user = await prisma.user.findUnique({
    where: { email },
    include: { permission: true },
  });

  // Always perform an Argon2id verification so unknown emails take as long as known ones.
  const passwordValid = await verifyPassword(user?.passwordHash ?? DUMMY_PASSWORD_HASH, password);
  if (!user || !passwordValid || !user.isActive) {
    recordLoginFailure(rateKey);
    if (user) {
      await prisma.auditLog
        .create({
          data: {
            userId: user.id,
            action: "LOGIN_FAILED",
            entityType: "User",
            entityId: user.id,
            ipAddress: ip.slice(0, 64),
            newValue: { reason: !passwordValid ? "invalid_password" : "inactive_account" },
          },
        })
        .catch(() => undefined);
    }
    return apiErrorResponse(401, "Invalid email or password.");
  }

  clearLoginFailures(rateKey);
  const { token, expiresAt } = await createSession(user.id, {
    ipAddress: ip.slice(0, 64),
    userAgent: request.headers.get("user-agent")?.slice(0, 400) ?? null,
  });
  await setSessionCookie(token, expiresAt);

  await prisma.auditLog
    .create({
      data: {
        userId: user.id,
        action: "LOGIN_SUCCESS",
        entityType: "User",
        entityId: user.id,
        ipAddress: ip.slice(0, 64),
        newValue: { role: user.role },
      },
    })
    .catch(() => undefined);

  return NextResponse.json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      permissions: permissionSetFor(user.role, user.permission),
    },
  });
});
