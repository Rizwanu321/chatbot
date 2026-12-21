import { NextResponse, type NextRequest } from "next/server";

import axios from "axios";

import { COOKIE_NAMES, PRIVATE_ROUTES, PUBLIC_ROUTES } from "@data";

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

function isMatchingPath(pathname: string, routes: readonly string[]): boolean {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function isJwtUnexpired(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" && payload.exp * 1000 > Date.now();
  } catch {
    return false;
  }
}

function parseSetCookieHeader(raw: string): {
  name: string;
  value: string;
  maxAge?: number;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "lax" | "strict" | "none";
} | null {
  const segments = raw.split(";").map((part) => part.trim());
  const [first, ...attrs] = segments;
  if (!first || !first.includes("=")) return null;
  const eqIndex = first.indexOf("=");
  const name = first.slice(0, eqIndex).trim();
  const value = first.slice(eqIndex + 1).trim();

  const parsed: {
    name: string;
    value: string;
    maxAge?: number;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: "lax" | "strict" | "none";
  } = { name, value };

  for (const attr of attrs) {
    const [k, v] = attr.split("=").map((s) => s.trim());
    const key = k.toLowerCase();
    if (key === "max-age" && v) parsed.maxAge = Number(v);
    if (key === "path" && v) parsed.path = v;
    if (key === "httponly") parsed.httpOnly = true;
    if (key === "secure") parsed.secure = true;
    if (key === "samesite" && v) {
      const lower = v.toLowerCase();
      if (lower === "lax" || lower === "strict" || lower === "none") {
        parsed.sameSite = lower;
      }
    }
  }

  return parsed;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const accessToken = request.cookies.get(COOKIE_NAMES.ACCESS)?.value;
  const refreshToken = request.cookies.get(COOKIE_NAMES.REFRESH)?.value;

  const isPublic = isMatchingPath(pathname, PUBLIC_ROUTES);
  const isPrivate = isMatchingPath(pathname, PRIVATE_ROUTES);

  if (isPublic && accessToken && isJwtUnexpired(accessToken)) {
    return NextResponse.redirect(new URL("/chat", request.url));
  }

  if (!isPrivate) {
    return NextResponse.next();
  }

  if (!accessToken && !refreshToken) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!accessToken && refreshToken) {
    try {
      const refreshRes = await axios.post(
        `${apiUrl}/api/auth/refresh`,
        { refresh_token: refreshToken },
        {
          adapter: "fetch",
          headers: {
            cookie: `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
          },
        },
      );

      const setCookieHeader = refreshRes.headers["set-cookie"];
      const setCookies = Array.isArray(setCookieHeader)
        ? setCookieHeader
        : setCookieHeader
          ? [setCookieHeader]
          : [];

      const requestHeaders = new Headers(request.headers);
      const updatedCookiePairs: Record<string, string> = {};
      for (const item of request.cookies.getAll()) {
        updatedCookiePairs[item.name] = item.value;
      }

      const parsedCookies = setCookies
        .map(parseSetCookieHeader)
        .filter((item): item is NonNullable<typeof item> => item !== null);

      for (const item of parsedCookies) {
        updatedCookiePairs[item.name] = item.value;
      }

      const mergedCookie = Object.entries(updatedCookiePairs)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (mergedCookie) {
        requestHeaders.set("cookie", mergedCookie);
      }

      const response = NextResponse.next({
        request: { headers: requestHeaders },
      });

      for (const item of parsedCookies) {
        response.cookies.set(item.name, item.value, {
          maxAge: item.maxAge,
          path: item.path ?? "/",
          httpOnly: item.httpOnly ?? true,
          secure: item.secure ?? false,
          sameSite: item.sameSite ?? "lax",
        });
      }

      return response;
    } catch {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      const redirect = NextResponse.redirect(loginUrl);
      redirect.cookies.delete(COOKIE_NAMES.ACCESS);
      redirect.cookies.delete(COOKIE_NAMES.REFRESH);
      return redirect;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/chat/:path*",
    "/documents/:path*",
    "/approvals/:path*",
    "/feedback/:path*",
    "/admin/:path*",
    "/users/:path*",
    "/guardrails/:path*",
    "/profile/:path*",
    "/login",
    "/register",
  ],
};
