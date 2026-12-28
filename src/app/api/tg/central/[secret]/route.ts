import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  buildCentralCommandReply,
  CENTRAL_TOKEN_MARKER,
  findOrCreateTelegramWorkspace,
  getCentralWebhookSecret,
  sendCentralMessage,
} from "@/lib/centralBot";
import { ADMIN_WORKSPACE_ID, type WorkspaceRow } from "@/lib/workspaceAuth";

function secretsMatch(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/**
 * POST /api/tg/central/[secret]
 * Single webhook pusat untuk 1 Bot Telegram resmi:
 * - /start login_<code> → verifikasi login web user langsung (1 klik START!)
 * - /garapan, /saran, /tge, /logoutall, /help → track aktivitas masing-masing user
 */
export async function POST(req: Request, ctx: { params: Promise<{ secret: string }> }) {
  const { secret } = await ctx.params;
  const expected = getCentralWebhookSecret();
  if (!secret || !secretsMatch(expected, secret)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const update = (await req.json().catch(() => null)) as {
    message?: {
      text?: string;
      chat?: { id?: number; type?: string };
      from?: { username?: string; first_name?: string };
    };
  } | null;

  const msg = update?.message;
  const text = (msg?.text ?? "").trim();
  const chatId = msg?.chat?.id;
  if (!text || !chatId || msg?.chat?.type !== "private") {
    return NextResponse.json({ ok: true });
  }

  const loginMatch = text.match(/^\/start(?:@\w+)?\s+login_(\d{6})\b/i);
  if (loginMatch) {
    const code = loginMatch[1];
    const nowIso = new Date().toISOString();
    const pending = db
      .prepare(
        `SELECT nonce FROM auth_nonces
         WHERE code = ? AND purpose = 'tg_central_login' AND used = 0 AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .get(code, nowIso) as { nonce: string } | undefined;

    if (!pending) {
      await sendCentralMessage(
        chatId,
        `⚠️ Kode login tidak ditemukan atau sudah kedaluwarsa. Klik <b>Masuk dengan Telegram</b> lagi di web.`,
      );
      return NextResponse.json({ ok: true });
    }

    const ws = findOrCreateTelegramWorkspace({
      chatId,
      username: msg?.from?.username,
      firstName: msg?.from?.first_name,
    });
    db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(
      ws.id,
      pending.nonce,
    );

    await sendCentralMessage(
      chatId,
      `✅ <b>Terverifikasi!</b>\nAkun <b>${ws.label}</b> langsung masuk di browser lo.\n\nSemua garapan, checklist &amp; reminder lo ke-track di bot ini.\n\nPerintah:\n/garapan — progres hari ini\n/saran — peluang terbaru\n/tge — jadwal TGE\n/logoutall — putus semua sesi`,
    );
    return NextResponse.json({ ok: true });
  }

  // Plain /start atau command lain → cari workspace milik chat_id ini
  let ws = db
    .prepare("SELECT * FROM workspaces WHERE bot_chat_id = ? AND bot_token_enc = ? LIMIT 1")
    .get(String(chatId), CENTRAL_TOKEN_MARKER) as WorkspaceRow | undefined;

  const adminChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!ws && adminChatId && String(chatId) === adminChatId) {
    ws = db
      .prepare("SELECT * FROM workspaces WHERE id = ? LIMIT 1")
      .get(ADMIN_WORKSPACE_ID) as WorkspaceRow | undefined;
  }

  if (/^\/start\b/i.test(text)) {
    const created =
      ws ??
      findOrCreateTelegramWorkspace({
        chatId,
        username: msg?.from?.username,
        firstName: msg?.from?.first_name,
      });
    await sendCentralMessage(
      chatId,
      `👋 <b>Halo ${created.label}!</b>\nBot resmi AirdropTracker siap tracking garapan lo.\n\nUntuk login di web, klik tombol <b>Masuk dengan Telegram</b> di website.\n\n/garapan · /saran · /tge · /help`,
    );
    return NextResponse.json({ ok: true });
  }

  if (!ws) {
    await sendCentralMessage(chatId, `Klik <b>Masuk dengan Telegram</b> di website dulu biar akun lo terhubung.`);
    return NextResponse.json({ ok: true });
  }

  const reply = buildCentralCommandReply(ws, text);
  if (reply) {
    await sendCentralMessage(chatId, reply);
  }
  return NextResponse.json({ ok: true });
}
