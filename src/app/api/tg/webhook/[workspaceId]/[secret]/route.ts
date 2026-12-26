import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  createAuthNonce,
  decryptSecret,
  getRequestOrigin,
  revokeAllSessions,
  type WorkspaceRow,
} from "@/lib/workspaceAuth";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function secretsMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function replyBot(token: string, chatId: number | string, text: string): Promise<void> {
  if (!token || token.startsWith("demo:") || process.env.DISABLE_TELEGRAM === "1") return;
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
}

/**
 * Multi-user Telegram Webhook per workspace (0% CPU saat idle — siap untuk 1K+ user!).
 * Menangani:
 * - /start pair_<code>  → kunci chat_id & verifikasi pairing web
 * - /login              → kirim 1-time Magic Link (5 menit)
 * - /pair <code>        → setujui login perangkat baru (6 digit)
 * - /logoutall          → putus semua sesi aktif
 */
export async function POST(req: Request, ctx: { params: Promise<{ workspaceId: string; secret: string }> }) {
  const { workspaceId, secret } = await ctx.params;
  const wsId = Number(workspaceId);
  if (!wsId || !secret) return NextResponse.json({ ok: false }, { status: 400 });

  const ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(wsId) as WorkspaceRow | undefined;
  if (!ws || !ws.bot_webhook_secret || !secretsMatch(ws.bot_webhook_secret, secret)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }

  const update = (await req.json().catch(() => null)) as {
    message?: { text?: string; chat?: { id?: number; type?: string } };
  } | null;
  const text = (update?.message?.text ?? "").trim();
  const chatId = update?.message?.chat?.id;
  if (!text || !chatId) return NextResponse.json({ ok: true });
  if (update?.message?.chat?.type && update.message.chat.type !== "private") {
    return NextResponse.json({ ok: true });
  }

  const token = decryptSecret(ws.bot_token_enc);
  const origin = getRequestOrigin(req);

  // /start pair_<code> atau /start biasa saat ada nonce pairing aktif
  if (/^\/start\b/i.test(text)) {
    const nowIso = new Date().toISOString();
    const startMatch = text.match(/^\/start(?:@\w+)?\s+pair_(\d{6})\b/i);
    let verified = false;
    if (startMatch) {
      const r = db
        .prepare(
          `UPDATE auth_nonces SET verified = 1, workspace_id = ?
           WHERE code = ? AND lower(bot_username) = ? AND purpose = 'bot_pair' AND used = 0 AND expires_at > ?`,
        )
        .run(ws.id, startMatch[1], ws.bot_username.toLowerCase(), nowIso);
      verified = r.changes > 0;
    } else {
      const latest = db
        .prepare(
          `SELECT nonce FROM auth_nonces
           WHERE lower(bot_username) = ? AND purpose = 'bot_pair' AND used = 0 AND expires_at > ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(ws.bot_username.toLowerCase(), nowIso) as { nonce: string } | undefined;
      if (latest) {
        db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(ws.id, latest.nonce);
        verified = true;
      }
    }
    if (verified) {
      db.prepare(
        `UPDATE workspaces SET bot_chat_id = ?
         WHERE id = ? AND (bot_chat_id = '' OR bot_chat_id LIKE 'local_%' OR bot_chat_id = ?)`,
      ).run(String(chatId), ws.id, String(chatId));
      await replyBot(
        token,
        chatId,
        "✅ <b>Bot Telegram berhasil terhubung!</b>\nKembali ke browser — workspace lo langsung aktif.\n\nPerintah:\n/login — link masuk perangkat lain\n/pair 123456 — setujui kode login laptop\n/logoutall — putus semua perangkat",
      );
      return NextResponse.json({ ok: true });
    }
  }

  // Keamanan: command selain /start hanya untuk pemilik chat_id terdaftar
  if (ws.bot_chat_id && String(chatId) !== ws.bot_chat_id) {
    return NextResponse.json({ ok: true });
  }

  if (/^\/login\b/i.test(text)) {
    const { nonce } = createAuthNonce({ purpose: "magic_login", workspaceId: ws.id, ttlMs: 5 * 60_000 });
    const url = `${origin}/api/auth/magic?t=${encodeURIComponent(nonce)}`;
    await replyBot(token, chatId, `🔐 <b>Magic Link Login</b>\nSekali pakai, berlaku 5 menit:\n${escHtml(url)}`);
  } else if (/^\/pair\b/i.test(text)) {
    const code = text.replace(/\D/g, "").slice(0, 6);
    if (code.length === 6) {
      const r = db
        .prepare(
          "UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE code = ? AND purpose = 'pair_code' AND used = 0 AND expires_at > ?",
        )
        .run(ws.id, code, new Date().toISOString());
      await replyBot(
        token,
        chatId,
        r.changes > 0
          ? `✅ Perangkat dengan kode <code>${code}</code> sudah diizinkan masuk!`
          : `⚠️ Kode <code>${code}</code> tidak valid atau kedaluwarsa.`,
      );
    }
  } else if (/^\/logoutall\b/i.test(text)) {
    const n = revokeAllSessions(ws.id);
    await replyBot(token, chatId, `🔒 <b>${n} sesi perangkat aktif</b> telah diputus. Login lagi pakai /login.`);
  }

  return NextResponse.json({ ok: true });
}
