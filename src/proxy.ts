import { NextResponse, type NextRequest } from "next/server";

const PUBLIC_EXACT = ["/login", "/api/login", "/api/health", "/maintenance"];
const PUBLIC_PREFIX = ["/api/auth/", "/api/tg/webhook/", "/api/tg/central/"];

async function expectedToken(): Promise<string> {
  const pin = process.env.APP_PIN ?? "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`at:${pin}`));
  return Array.from(new Uint8Array(digest.slice(0, 16)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Toggleable public maintenance mode (set MAINTENANCE_MODE=1 in .env.local).
  // Keeps /api/health, /api/tg/webhook/*, /api/cron/*, and static assets alive.
  if (process.env.MAINTENANCE_MODE === "1") {
    const keepOpen =
      pathname === "/maintenance" ||
      pathname === "/api/health" ||
      pathname.startsWith("/api/tg/webhook/") ||
      pathname.startsWith("/api/tg/central/") ||
      pathname.startsWith("/api/cron/");
    if (!keepOpen) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: "Sedang maintenance — kami sedang melakukan banyak perbaikan. Coba lagi nanti.", maintenance: true },
          { status: 503 },
        );
      }
      return NextResponse.rewrite(new URL("/maintenance", req.url), { status: 503 });
    }
    return NextResponse.next();
  }

  const pin = process.env.APP_PIN;
  if (!pin) return NextResponse.next(); // auth disabled (local / public workspace mode)

  if (PUBLIC_EXACT.some((p) => pathname === p) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // external cron (VPS crontab) may call /api/cron/* with a bearer token
  const cronToken = process.env.CRON_TOKEN;
  if (cronToken && pathname.startsWith("/api/cron/")) {
    if (req.headers.get("authorization") === `Bearer ${cronToken}`) return NextResponse.next();
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const authCookie = req.cookies.get("at_auth")?.value;
  if (authCookie && authCookie === (await expectedToken())) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|groups/|favicon\\.ico|icon\\.svg|icon-192\\.png|icon-512\\.png|icon-maskable-512\\.png|manifest\\.webmanifest|sw\\.js).*)"],
};
