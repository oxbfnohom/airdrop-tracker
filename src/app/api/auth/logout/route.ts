import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  clearSessionCookie,
  getCurrentSession,
  revokeAllSessions,
  revokeCurrentSession,
  SESSION_COOKIE,
} from "@/lib/workspaceAuth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const all = body?.scope === "all";

  if (all) {
    const sess = await getCurrentSession();
    const revoked = sess ? revokeAllSessions(sess.workspace.id) : 0;
    const res = NextResponse.json({ ok: true, revoked });
    clearSessionCookie(res);
    return res;
  }

  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  revokeCurrentSession(raw);

  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
