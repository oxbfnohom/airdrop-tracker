import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  attachSessionCookie,
  createAuthNonce,
  createSession,
  getCurrentSession,
  isLocalRequest,
  toPublicWorkspace,
  type WorkspaceRow,
} from "@/lib/workspaceAuth";

/** POST /api/auth/pair — buat kode pairing 6 digit untuk login di laptop/perangkat baru. */
export async function POST() {
  const { nonce, code, expiresAt } = createAuthNonce({
    purpose: "pair_code",
    ttlMs: 5 * 60_000,
  });

  return NextResponse.json({
    ok: true,
    nonce,
    code,
    formattedCode: `${code.slice(0, 3)}-${code.slice(3)}`,
    expiresAt: expiresAt.toISOString(),
  });
}

/** GET /api/auth/pair?code=123456 — polling dari laptop; begitu verified=1, langsung pasang session cookie! */
export async function GET(req: Request) {
  const code = (new URL(req.url).searchParams.get("code") ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    return NextResponse.json({ error: "Kode harus 6 digit." }, { status: 400 });
  }

  const row = db
    .prepare(
      `SELECT nonce, workspace_id, verified, expires_at, used FROM auth_nonces
       WHERE code = ? AND purpose = 'pair_code'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(code) as
    | { nonce: string; workspace_id: number | null; verified: number; expires_at: string; used: number }
    | undefined;

  if (!row || row.used) {
    return NextResponse.json({ ok: false, status: "invalid" });
  }
  if (Date.parse(row.expires_at) < Date.now()) {
    return NextResponse.json({ ok: false, status: "expired" });
  }
  if (!row.verified || !row.workspace_id) {
    return NextResponse.json({ ok: true, status: "pending" });
  }

  const claimed = db.prepare("UPDATE auth_nonces SET used = 1 WHERE nonce = ? AND used = 0").run(row.nonce);
  if (claimed.changes === 0) {
    return NextResponse.json({ ok: false, status: "invalid" });
  }
  const ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(row.workspace_id) as WorkspaceRow | undefined;
  if (!ws) return NextResponse.json({ ok: false, status: "invalid" });

  const { rawToken, expiresAt } = createSession(ws.id, "pair_code", req);
  const res = NextResponse.json({ ok: true, status: "paired", workspace: toPublicWorkspace(ws) });
  attachSessionCookie(res, rawToken, expiresAt, req);
  return res;
}

/**
 * PUT /api/auth/pair — konfirmasi kode 6 digit dari perangkat yang SUDAH login
 * (atau di localhost untuk simulasi user kirim `/pair 123456` di bot HP).
 */
export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  const code = String(body?.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    return NextResponse.json({ error: "Masukkan 6 digit kode pairing." }, { status: 400 });
  }

  const sess = await getCurrentSession();
  const targetWsId = sess?.workspace.id ?? (isLocalRequest(req) && body?.workspaceId ? Number(body.workspaceId) : null);
  if (!targetWsId) {
    return NextResponse.json({ error: "Login dulu di perangkat ini untuk menyetujui pairing." }, { status: 401 });
  }

  const row = db
    .prepare(
      `SELECT nonce, expires_at, used FROM auth_nonces
       WHERE code = ? AND purpose = 'pair_code'
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(code) as { nonce: string; expires_at: string; used: number } | undefined;

  if (!row || row.used || Date.parse(row.expires_at) < Date.now()) {
    return NextResponse.json({ error: "Kode pairing tidak valid atau kedaluwarsa." }, { status: 404 });
  }

  db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(targetWsId, row.nonce);
  return NextResponse.json({ ok: true, code });
}
