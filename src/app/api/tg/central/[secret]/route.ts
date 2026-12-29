import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  answerCentralCallback,
  buildCentralCommandReply,
  CENTRAL_REPLY_KEYBOARD,
  CENTRAL_TOKEN_MARKER,
  editCentralMessage,
  findOrCreateTelegramWorkspace,
  getCentralUserCount,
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

function findWorkspaceForChat(chatId: number | string): WorkspaceRow | undefined {
  let ws = db
    .prepare("SELECT * FROM workspaces WHERE bot_chat_id = ? AND bot_token_enc = ? LIMIT 1")
    .get(String(chatId), CENTRAL_TOKEN_MARKER) as WorkspaceRow | undefined;

  const adminChatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!ws && adminChatId && String(chatId) === adminChatId) {
    ws = db
      .prepare("SELECT * FROM workspaces WHERE id = ? LIMIT 1")
      .get(ADMIN_WORKSPACE_ID) as WorkspaceRow | undefined;
  }
  return ws;
}

/**
 * POST /api/tg/central/[secret]
 * Single webhook pusat untuk 1 Bot Telegram resmi:
 * - /start login_<code> → verifikasi login web user langsung (1 klik START!)
 * - reply keyboard & /garapan, /berita, /peluang, /tge, /streak, /logoutall, /help
 * - callback_query → tombol 🔄 Refresh inline (edit message tanpa spam)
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
    callback_query?: {
      id?: string;
      data?: string;
      message?: {
        message_id?: number;
        chat?: { id?: number; type?: string };
      };
    };
  } | null;

  // Handle inline button callbacks (🔄 Refresh / Lihat Peluang)
  const cb = update?.callback_query;
  if (cb?.id && cb.data && cb.message?.chat?.id && cb.message.message_id) {
    const chatId = cb.message.chat.id;
    const msgId = cb.message.message_id;
    if (cb.data.startsWith("refresh:")) {
      const target = cb.data.slice("refresh:".length);
      const allowedTargets = new Set(["garapan", "berita", "peluang", "tge", "streak"]);
      const ws = findWorkspaceForChat(chatId);
      if (ws && allowedTargets.has(target)) {
        const reply = buildCentralCommandReply(ws, `/${target}`);
        if (reply) {
          await editCentralMessage(chatId, msgId, reply.text, reply.replyMarkup);
          await answerCentralCallback(cb.id, "Diperbarui ✓");
          return NextResponse.json({ ok: true });
        }
      }
    }
    await answerCentralCallback(cb.id);
    return NextResponse.json({ ok: true });
  }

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
        `⚠️ Kode login tidak ditemukan atau sudah kedaluwarsa, klik <b>Masuk dengan Telegram</b> lagi di web`,
        CENTRAL_REPLY_KEYBOARD,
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
      [
        `✅ <b>Terverifikasi!</b>`,
        `Akun <b>${ws.label}</b> langsung masuk di browser kamu`,
        `👥 Total pengguna: <b>${getCentralUserCount().toLocaleString("id-ID")}</b>`,
        ``,
        `Semua garapan, checklist, berita &amp; peluang bisa langsung dipantau lewat tombol di bawah atau menu <code>/</code>`,
      ].join("\n"),
      CENTRAL_REPLY_KEYBOARD,
    );
    return NextResponse.json({ ok: true });
  }

  // Plain /start atau command / tombol lain → cari workspace milik chat_id ini
  const ws = findWorkspaceForChat(chatId);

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
      [
        `👋 <b>Halo ${created.label}!</b>`,
        `Selamat datang di <b>AirdropTracker Bot</b>`,
        `👥 Total pengguna: <b>${getCentralUserCount().toLocaleString("id-ID")}</b>`,
        ``,
        `Pilih menu cepat lewat tombol di bawah atau ketik <code>/</code> buat lihat semua perintah`,
      ].join("\n"),
      CENTRAL_REPLY_KEYBOARD,
    );
    return NextResponse.json({ ok: true });
  }

  if (!ws) {
    await sendCentralMessage(
      chatId,
      `Klik <b>Masuk dengan Telegram</b> di website dulu biar akun kamu terhubung`,
      CENTRAL_REPLY_KEYBOARD,
    );
    return NextResponse.json({ ok: true });
  }

  const reply = buildCentralCommandReply(ws, text);
  if (reply) {
    await sendCentralMessage(chatId, reply.text, reply.replyMarkup);
  }
  return NextResponse.json({ ok: true });
}
