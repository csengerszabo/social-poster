import { NextResponse, type NextRequest } from "next/server";
import { isTotpSet, SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

// Always reachable: the publish/sync triggers (they only run due work) and the Claude connector
// (guarded by its long secret URL). The privacy page is static text Meta asks for.
const ALWAYS = [/^\/api\/cron\//, /^\/api\/mcp\//, /^\/privacy/];
// Reachable without a session while the web UI is switched on.
const PUBLIC = [/^\/login/, /^\/api\/auth\/login/];
// Reachable with a session before two-factor is set up.
const BEFORE_2FA = [/^\/setup-2fa/, /^\/api\/auth\/totp/, /^\/api\/auth\/logout/];

/**
 * Locked mode: unless UI_ENABLED=1 is set on Vercel, every page, the login and the account-connect
 * routes answer 404, so there is nothing to attack except the two endpoints above. Turning the UI
 * back on needs the Vercel account (which has its own 2FA).
 */
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (ALWAYS.some((r) => r.test(pathname))) return NextResponse.next();
  if (process.env.UI_ENABLED !== "1") return new NextResponse("Not found", { status: 404 });
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();

  const ok = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (!ok) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  if (!BEFORE_2FA.some((r) => r.test(pathname)) && !(await isTotpSet())) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Set up two-factor first" }, { status: 403 });
    const url = req.nextUrl.clone();
    url.pathname = "/setup-2fa";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
