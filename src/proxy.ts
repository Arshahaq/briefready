import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";

const maintenanceMessage =
  "BriefReady is temporarily read-only while we prepare the launch. Your changes are paused. If a save is blocked, keep this page open and copy your text before leaving; try again shortly.";
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

function hasSmokeTestToken(request: NextRequest): boolean {
  const expected = process.env.BRIEFREADY_SMOKE_TEST_TOKEN;
  const supplied = request.headers.get("x-briefready-smoke-test-token");
  if (!expected || !supplied || expected.length > 512 || supplied.length > 512) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

export function proxy(request: NextRequest) {
  if (process.env.BRIEFREADY_MAINTENANCE_MODE !== "1" || safeMethods.has(request.method)) {
    return NextResponse.next();
  }

  const isApiRequest = request.nextUrl.pathname.startsWith("/api/");
  if (isApiRequest && hasSmokeTestToken(request)) return NextResponse.next();

  const headers = {
    "Cache-Control": "no-store",
    "Retry-After": "60",
    "X-BriefReady-Maintenance": "true",
  };
  if (isApiRequest) {
    const error =
      request.nextUrl.pathname === "/api/analyze" || /^\/api\/sessions\/[^/]+$/.test(request.nextUrl.pathname)
        ? { code: "maintenance_mode", message: maintenanceMessage }
        : maintenanceMessage;
    return NextResponse.json({ error, code: "maintenance_mode", maintenance: true }, { status: 503, headers });
  }

  return new Response(maintenanceMessage, {
    status: 503,
    headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
