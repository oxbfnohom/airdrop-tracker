import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  attachSessionCookie,
  createAuthNonce,
  createSession,
  decryptSecret,
  getCurrentSession,
  getRequestOrigin,
  getWorkspaceByBotUsername,
  isLocalRequest,
} from "@/lib/workspaceAuth";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * POST /api/auth/magic — buat 1-time Magic Link (expired 5 menit) untuk login di perangkat lain.
 * - Kalau bot asli terhubung & Telegram aktif, link otomatis dikirim ke chat bot user.
 * - Di mode lokal, URL magic link juga dikembalikan agar Boss bisa langsung klik & tes.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const username = String(body?.botUsername ?? "").trim().replace(/^@/, "").toLowerCase();

  const sess = await getCurrentSession();
  const ws = username ? getWorkspaceByBotUsername(username) : sess?.workspace ?? null;
  if (!ws) {
    return NextResponse.json(
      { error: "Workspace atau @bot tidak ditemukan. Pastikan sudah pairing bot dulu." },
      { status: 404 },
    );
  }

  const { nonce, expiresAt } = createAuthNonce({
    purpose: "magic_login",
    workspaceId: ws.id,
    ttlMs: 5 * 60_000,
  });

  const origin = getRequestOrigin(req);
  const magicUrl = `${origin}/api/auth/magic?t=${encodeURIComponent(nonce)}`;

  let sentToTelegram = false;
  if (ws.bot_token_enc && ws.bot_chat_id && !ws.bot_chat_id.startsWith("local_") && process.env.DISABLE_TELEGRAM !== "1") {
    const token = decryptSecret(ws.bot_token_enc);
    if (token && !token.startsWith("demo:")) {
      const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: ws.bot_chat_id,
          text: `🔐 <b>Magic Link Login AirdropTracker</b>\n\nKlik untuk masuk di perangkat baru (sekali pakai, berlaku 5 menit):\n${escHtml(magicUrl)}`,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      sentToTelegram = Boolean(tgRes?.ok);
    }
  }

  if (!sentToTelegram && !isLocalRequest(req)) {
    return NextResponse.json(
      {
        ok: false,
        sentToTelegram: false,
        error: "Gagal mengirim Magic Link ke Telegram bot kamu. Pastikan bot belum diblokir dan coba lagi.",
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    sentToTelegram,
    expiresAt: expiresAt.toISOString(),
    ...(isLocalRequest(req) ? { magicUrl } : {}),
  });
}

/**
 * GET /api/auth/magic?t=<nonce> — tukar 1-time magic token menjadi session cookie & redirect ke /.
 */
export async function GET(req: Request) {
  const origin = getRequestOrigin(req);
  const token = new URL(req.url).searchParams.get("t")?.trim() ?? "";
  if (!token) {
    return NextResponse.redirect(`${origin}/login?err=magic_missing`);
  }

  const row = db
    .prepare(
      `SELECT nonce, workspace_id, expires_at, used FROM auth_nonces
       WHERE nonce = ? AND purpose = 'magic_login'`,
    )
    .get(token) as { nonce: string; workspace_id: number | null; expires_at: string; used: number } | undefined;

  if (!row || row.used || !row.workspace_id) {
    return NextResponse.redirect(`${origin}/login?err=magic_invalid`);
  }
  if (Date.parse(row.expires_at) < Date.now()) {
    return NextResponse.redirect(`${origin}/login?err=magic_expired`);
  }

  const claimed = db.prepare("UPDATE auth_nonces SET used = 1 WHERE nonce = ? AND used = 0").run(token);
  if (claimed.changes === 0) {
    return NextResponse.redirect(`${origin}/login?err=magic_invalid`);
  }

  const { rawToken, expiresAt } = createSession(row.workspace_id, "magic", req);
  const res = NextResponse.redirect(`${origin}/`);
  attachSessionCookie(res, rawToken, expiresAt, req);
  return res;
}
