import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  attachSessionCookie,
  createAuthNonce,
  createSession,
  encryptSecret,
  getCurrentSession,
  getRequestOrigin,
  isLocalRequest,
  normalizeBotToken,
  toPublicWorkspace,
  verifyTelegramBotToken,
  type WorkspaceRow,
} from "@/lib/workspaceAuth";
import { sendWorkspaceMessage, startWorkspaceBotPoller } from "@/lib/workspaceBot";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const rawToken = normalizeBotToken(body?.token);

  if (!rawToken) {
    return NextResponse.json(
      {
        errorCode: "EMPTY_TOKEN",
        error: "Tempel HTTP API Token dari @BotFather dulu (contoh: 123456789:AAH...).",
      },
      { status: 400 },
    );
  }

  if (rawToken.toLowerCase().startsWith("demo:")) {
    return NextResponse.json(
      {
        errorCode: "INVALID_FORMAT",
        error: "Format token salah. Salin HTTP API Token lengkap dari @BotFather (contoh: 123456789:AAH...).",
      },
      { status: 400 },
    );
  }

  const check = await verifyTelegramBotToken(rawToken);
  if (!check.ok || !check.username || check.simulated) {
    return NextResponse.json(
      {
        errorCode: check.simulated ? "INVALID_FORMAT" : check.errorCode || "INVALID_TOKEN",
        error: check.simulated
          ? "Format token salah. Salin HTTP API Token lengkap dari @BotFather (contoh: 123456789:AAH...)."
          : check.error || "Token bot tidak valid.",
      },
      { status: 400 },
    );
  }

  const sess = await getCurrentSession();
  const tokenEnc = encryptSecret(rawToken);
  const origin = getRequestOrigin(req);

  // JALUR CEPAT (INSTANT LOGIN):
  // Untuk BOT_TOKEN asli yang valid & workspace-nya SUDAH punya chat_id Telegram asli:
  // langsung masuk tanpa perlu klik START ulang atau ketik /login!
  const existingWs = db
    .prepare("SELECT * FROM workspaces WHERE lower(bot_username) = ?")
    .get(check.username.toLowerCase()) as WorkspaceRow | undefined;

  if (existingWs && existingWs.bot_chat_id && /^-?\d+$/.test(existingWs.bot_chat_id)) {
    db.prepare("UPDATE workspaces SET bot_token_enc = ? WHERE id = ?").run(tokenEnc, existingWs.id);
    const refreshedWs = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(existingWs.id) as WorkspaceRow;
    const { rawToken: sessionToken, expiresAt } = createSession(refreshedWs.id, "bot", req);

    startWorkspaceBotPoller(refreshedWs.id, origin);
    void sendWorkspaceMessage(
      refreshedWs.id,
      `✅ <b>Login berhasil!</b> Workspace <b>@${escHtml(refreshedWs.bot_username)}</b> dibuka di browser kamu 🚀`,
    );

    const res = NextResponse.json({
      ok: true,
      instantLogin: true,
      botUsername: refreshedWs.bot_username,
      workspace: toPublicWorkspace(refreshedWs),
    });
    attachSessionCookie(res, sessionToken, expiresAt, req);
    return res;
  }

  // Bot baru (belum pernah klik START) → buat deep-link pairing 1x pakai
  const { nonce, code, expiresAt } = createAuthNonce({
    purpose: "bot_pair",
    workspaceId: sess?.workspace.id ?? null,
    botTokenEnc: tokenEnc,
    botUsername: check.username,
    ttlMs: 10 * 60_000,
  });

  // Bila publik (ada origin HTTPS non-localhost), daftarkan webhook otomatis
  const isPublicHttps = origin.startsWith("https://") && !isLocalRequest(req);
  if (isPublicHttps && process.env.DISABLE_TELEGRAM !== "1") {
    const whSecret = existingWs?.bot_webhook_secret || crypto.randomBytes(16).toString("hex");
    if (existingWs) {
      db.prepare("UPDATE workspaces SET bot_webhook_secret = ? WHERE id = ?").run(whSecret, existingWs.id);
      await fetch(`https://api.telegram.org/bot${rawToken}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: `${origin}/api/tg/webhook/${existingWs.id}/${whSecret}` }),
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
    }
  }

  return NextResponse.json({
    ok: true,
    instantLogin: false,
    nonce,
    code,
    botUsername: check.username,
    botFirstName: check.firstName ?? check.username,
    deepLink: `https://t.me/${check.username}?start=pair_${code}`,
    expiresAt: expiresAt.toISOString(),
  });
}
