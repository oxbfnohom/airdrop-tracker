import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { ADMIN_WORKSPACE_ID, attachSessionCookie, createSession, getWorkspaceById } from "@/lib/workspaceAuth";

export async function POST(req: Request) {
  const pin = process.env.APP_PIN;
  if (!pin) return NextResponse.json({ ok: true, note: "auth disabled" });

  const body = await req.json().catch(() => null);
  const input = typeof body?.pin === "string" ? body.pin : "";
  const a = Buffer.from(input);
  const b = Buffer.from(pin);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "PIN salah" }, { status: 401 });
  }

  const token = crypto.createHash("sha256").update(`at:${pin}`).digest("hex").slice(0, 32);
  const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  const isHttps = proto === "https" || new URL(req.url).protocol === "https:";
  const host = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  const isLocal = /^(127\.0\.0\.1|localhost|\[::1\])(:|$)/.test(host);
  const res = NextResponse.json({ ok: true });
  res.cookies.set("at_auth", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps || (process.env.NODE_ENV === "production" && !isLocal),
    maxAge: 60 * 60 * 24 * 30,
    path: "/",
  });
  // Sign owner directly into the primary workspace (is_admin=1) so server-level controls stay accessible without any public admin URL/hint
  const adminWs = getWorkspaceById(ADMIN_WORKSPACE_ID);
  if (adminWs) {
    const { rawToken, expiresAt } = createSession(adminWs.id, "owner_pin", req);
    attachSessionCookie(res, rawToken, expiresAt, req);
  }
  return res;
}
