import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import {
  EMPLOYEE_DEFAULT_PERMISSIONS,
  PERMISSION_KEYS,
  hasPermission,
  permissionSetFor,
  type PermissionKey,
  type PermissionSet,
  type Role,
} from "@/lib/permissions";

export const SESSION_COOKIE_NAME = "sat_session";
const SESSION_TTL_HOURS = (() => {
  const value = Number(process.env.SESSION_TTL_HOURS ?? 168);
  return Number.isFinite(value) && value > 0 ? value : 168;
})();
const SESSION_TTL_MS = SESSION_TTL_HOURS * 60 * 60 * 1000;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  permissions: PermissionSet;
};

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

/** Creates a server-side session and returns the opaque token (never stored raw). */
export async function createSession(
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } }),
    prisma.session.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
        ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
        userAgent: meta.userAgent?.slice(0, 400) ?? null,
      },
    }),
  ]);

  return { token, expiresAt };
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await prisma.session.deleteMany({ where: { tokenHash } });
}

/**
 * Resolves the signed-in user from the HTTP-only session cookie. Sessions are
 * validated on every request against the database (active user + expiry).
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { include: { permission: true } } },
  });

  if (!session || session.expiresAt.getTime() <= Date.now() || !session.user.isActive) {
    return null;
  }

  const role: Role = session.user.role;
  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    role,
    permissions: permissionSetFor(role, session.user.permission),
  };
});

export async function requirePageUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePagePermission(key: PermissionKey): Promise<SessionUser> {
  const user = await requirePageUser();
  if (!hasPermission(user, key)) redirect("/dashboard?denied=" + encodeURIComponent(key));
  return user;
}

export async function requirePageAnyPermission(keys: PermissionKey[]): Promise<SessionUser> {
  const user = await requirePageUser();
  if (!keys.some((key) => hasPermission(user, key))) {
    redirect("/dashboard?denied=" + encodeURIComponent(keys[0] ?? "access"));
  }
  return user;
}

/** Returns the permission keys the signed-in user holds (owner = all keys). */
export function allowedPermissionKeys(user: SessionUser): PermissionKey[] {
  return PERMISSION_KEYS.filter((key) => hasPermission(user, key));
}

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE_NAME, "", { ...sessionCookieOptions(new Date(0)), maxAge: 0 });
}
