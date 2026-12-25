import { NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import { hasPermission, type PermissionKey } from "@/lib/permissions";

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export function apiErrorResponse(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: message, ...(details !== undefined ? { details } : {}) }, { status });
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Defence-in-depth CSRF protection for cookie-authenticated mutations: when a
 * browser supplies an Origin header it must match the request host. SameSite=Lax
 * on the session cookie is the primary protection.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    const originHost = new URL(origin).host;
    if (!host || originHost !== host) {
      throw new ApiError(403, "Cross-origin request blocked.");
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(403, "Invalid request origin.");
  }
}

export async function requireApiUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new ApiError(401, "You must be signed in to do that.");
  return user;
}

export async function requireApiPermission(key: PermissionKey): Promise<SessionUser> {
  const user = await requireApiUser();
  if (!hasPermission(user, key)) {
    throw new ApiError(403, "You do not have permission to perform this action.");
  }
  return user;
}

export async function parseBody<S extends ZodTypeAny>(request: Request, schema: S): Promise<z.infer<S>> {
  const raw = await readJsonBody(request);
  return parseWithSchema(raw, schema);
}

/** Reads a JSON request body, throwing a clean 400 for malformed payloads. */
export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, "Invalid JSON body.");
  }
}

export function parseWithSchema<S extends ZodTypeAny>(raw: unknown, schema: S): z.infer<S> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError(422, firstZodMessage(result.error), result.error.flatten());
  }
  return result.data;
}

export function parseQuery<S extends ZodTypeAny>(request: Request, schema: S): z.infer<S> {
  const url = new URL(request.url);
  const raw = Object.fromEntries(url.searchParams.entries());
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new ApiError(422, firstZodMessage(result.error), result.error.flatten());
  }
  return result.data;
}

function firstZodMessage(error: ZodError): string {
  const first = error.issues[0];
  if (!first) return "Validation failed.";
  const path = first.path.length ? `${first.path.join(".")}: ` : "";
  return `${path}${first.message}`;
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return apiErrorResponse(error.status, error.message, error.details);
  }
  if (error instanceof ZodError) {
    return apiErrorResponse(422, firstZodMessage(error), error.flatten());
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = Array.isArray(error.meta?.target) ? (error.meta?.target as string[]).join(", ") : "value";
      return apiErrorResponse(409, `A record with this ${target} already exists.`);
    }
    if (error.code === "P2025") {
      return apiErrorResponse(404, "The requested record was not found.");
    }
    if (error.code === "P2003") {
      return apiErrorResponse(409, "This record is referenced by other records and cannot be changed.");
    }
    if (error.code === "P2034") {
      return apiErrorResponse(409, "The record was updated by another request. Please try again.");
    }
  }
  console.error("[api] Unhandled error:", error);
  return apiErrorResponse(500, "Something went wrong. Please try again or contact the administrator.");
}

type RouteContext = { params: Promise<Record<string, string | string[] | undefined>> };
type RouteHandler<TContext extends RouteContext> = (
  request: NextRequest,
  context: TContext,
) => Promise<Response>;

/**
 * Wraps a Next.js route handler with consistent error handling. Usage:
 *   export const POST = withApi(async (req, { params }) => { ... });
 */
export function withApi<TContext extends RouteContext = RouteContext>(handler: RouteHandler<TContext>): RouteHandler<TContext> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      return handleApiError(error);
    }
  };
}
