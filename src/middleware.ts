import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE_NAME = "sat_session";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/billing",
  "/customers",
  "/suppliers",
  "/materials",
  "/inventory",
  "/purchases",
  "/payments",
  "/expenses",
  "/reports",
  "/employees",
  "/settings",
  "/audit",
];

/**
 * Fast cookie-presence gate for application pages. It is only a first line of
 * defence: the session token is validated against the database on every page
 * and API request on the server.
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  if (!isProtected) return NextResponse.next();

  const hasCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (hasCookie) return NextResponse.next();

  const loginUrl = request.nextUrl.clone();
  loginUrl.pathname = "/login";
  loginUrl.search = "";
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/billing/:path*",
    "/customers/:path*",
    "/suppliers/:path*",
    "/materials/:path*",
    "/inventory/:path*",
    "/purchases/:path*",
    "/payments/:path*",
    "/expenses/:path*",
    "/reports/:path*",
    "/employees/:path*",
    "/settings/:path*",
    "/audit/:path*",
  ],
};
