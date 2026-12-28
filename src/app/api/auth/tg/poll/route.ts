import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  detectCentralLoginStart,
  findOrCreateTelegramWorkspace,
  sendCentralMessage,
} from "@/lib/centralBot";
import {
  attachSessionCookie,
  createSession,
  toPublicWorkspace,
  type WorkspaceRow,
} from "@/lib/workspaceAuth";

/**
 * POST /api/auth/tg/poll
 * Cek apakah user sudah menekan START di Bot Telegram Pusat untuk nonce login ini.
 * Begitu terverifikasi → langsung buat cookie sesi HttpOnly & masuk ke dashboard!
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const nonce = String(body?.nonce ?? "").trim();
  const simulateStart = Boolean(body?.simulateStart);

  if (!nonce) {
    return NextResponse.json({ error: "Nonce wajib diisi." }, { status: 400 });
  }

  const row = db
    .prepare(
      `SELECT nonce, workspace_id, code, verified, expires_at, used
       FROM auth_nonces
       WHERE nonce = ? AND purpose = 'tg_central_login'`,
    )
    .get(nonce) as
    | {
        nonce: string;
        workspace_id: number | null;
        code: string;
        verified: number;
        expires_at: string;
        used: number;
      }
    | undefined;

  if (!row || row.used) {
    return NextResponse.json(
      { ok: false, error: "Sesi login tidak ditemukan atau sudah dipakai." },
      { status: 404 },
    );
  }
  if (Date.parse(row.expires_at) < Date.now()) {
    return NextResponse.json(
      { ok: false, expired: true, error: "Kode login kedaluwarsa. Klik Masuk lagi." },
      { status: 400 },
    );
  }

  let wsId = row.workspace_id;
  let isVerified = Boolean(row.verified);

  // Mode simulasi khusus dev lokal ketika DISABLE_TELEGRAM=1 (tidak pernah aktif di production!)
  if (!isVerified && simulateStart && process.env.NODE_ENV !== "production" && process.env.DISABLE_TELEGRAM === "1") {
    const fakeId = `local_${crypto.randomInt(100000, 999999)}`;
    const ws = findOrCreateTelegramWorkspace({
      chatId: fakeId,
      username: "user_lokal",
      firstName: "User Lokal",
    });
    wsId = ws.id;
    isVerified = true;
    db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(ws.id, nonce);
  }

  // Fallback getUpdates bila webhook belum terpanggil
  if (!isVerified && process.env.DISABLE_TELEGRAM !== "1") {
    const detected = await detectCentralLoginStart(row.code);
    if (detected) {
      const ws = findOrCreateTelegramWorkspace({
        chatId: detected.chatId,
        username: detected.username,
        firstName: detected.firstName,
      });
      wsId = ws.id;
      isVerified = true;
      db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(ws.id, nonce);
      void sendCentralMessage(
        detected.chatId,
        `✅ <b>Terverifikasi!</b>\nKembali ke browser — akun lo langsung masuk.\n\nPerintah: /garapan · /saran · /tge · /logoutall`,
      );
    }
  }

  if (!isVerified || !wsId) {
    return NextResponse.json({
      ok: true,
      verified: false,
      pending: true,
    });
  }

  // Konsumsi nonce atomik (anti-replay)
  const claimed = db
    .prepare("UPDATE auth_nonces SET used = 1 WHERE nonce = ? AND used = 0")
    .run(nonce);
  if (claimed.changes === 0) {
    return NextResponse.json({ ok: false, error: "Sesi login sudah digunakan." }, { status: 409 });
  }

  const ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(wsId) as WorkspaceRow | undefined;
  if (!ws) {
    return NextResponse.json({ ok: false, error: "Akun tidak ditemukan." }, { status: 404 });
  }

  const { rawToken, expiresAt } = createSession(ws.id, "telegram", req);
  const res = NextResponse.json({
    ok: true,
    verified: true,
    workspace: toPublicWorkspace(ws),
  });
  attachSessionCookie(res, rawToken, expiresAt, req);
  return res;
}
