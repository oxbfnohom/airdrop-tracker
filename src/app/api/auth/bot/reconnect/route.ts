import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  decryptSecret,
  getCurrentSession,
  getRequestOrigin,
  getSettingForWorkspace,
  setSettingForWorkspace,
  toPublicWorkspace,
} from "@/lib/workspaceAuth";
import {
  detectBotStartChatId,
  isWorkspaceBotPolling,
  sendBotWelcomeMessage,
  startWorkspaceBotPoller,
  updateWorkspaceProgressCard,
} from "@/lib/workspaceBot";

/**
 * POST /api/auth/bot/reconnect — deteksi ulang `chat_id` asli Telegram dari token bot
 * yang sudah tersimpan di workspace aktif (tanpa perlu tempel ulang BOT_TOKEN!),
 * lalu langsung kirim pesan sapaan + kartu progres terbaru ke chat Telegram user!
 */
export async function POST(req: Request) {
  const sess = await getCurrentSession();
  if (!sess) {
    return NextResponse.json({ errorCode: "UNAUTHORIZED", error: "Login dulu." }, { status: 401 });
  }
  const ws = sess.workspace;
  if (!ws.bot_token_enc) {
    return NextResponse.json({ errorCode: "NO_BOT", error: "Belum ada bot yang tersambung." }, { status: 400 });
  }
  const rawToken = decryptSecret(ws.bot_token_enc);
  if (!rawToken || rawToken.toLowerCase().startsWith("demo:")) {
    return NextResponse.json(
      {
        errorCode: "DEMO_TOKEN",
        error: "Token ini mode simulasi demo — masukkan token asli dari @BotFather.",
      },
      { status: 400 },
    );
  }

  if (isWorkspaceBotPolling(ws.bot_username)) {
    return NextResponse.json({
      ok: true,
      chatId: ws.bot_chat_id,
      workspace: toPublicWorkspace(ws),
    });
  }

  const detected = await detectBotStartChatId(rawToken, "");
  if (!detected) {
    return NextResponse.json(
      {
        ok: false,
        pending: true,
        errorCode: "CHAT_NOT_FOUND",
        error: `Belum ketemu chat masuk di @${ws.bot_username}. Buka Telegram, klik START (atau kirim /start) di @${ws.bot_username}, lalu tekan tombol ini lagi.`,
      },
      { status: 404 },
    );
  }

  db.prepare("UPDATE workspaces SET bot_chat_id = ? WHERE id = ?").run(detected.chatId, ws.id);
  const offsetKey = `ws_bot_offset:${ws.id}`;
  const prevOffset = Number(getSettingForWorkspace(ws.id, offsetKey) ?? 0) || 0;
  if (detected.updateId + 1 > prevOffset) {
    setSettingForWorkspace(ws.id, offsetKey, String(detected.updateId + 1));
  }
  const updated = { ...ws, bot_chat_id: detected.chatId };

  await sendBotWelcomeMessage(rawToken, detected.chatId, ws.bot_username);
  await updateWorkspaceProgressCard(ws.id);
  startWorkspaceBotPoller(ws.id, getRequestOrigin(req));

  return NextResponse.json({
    ok: true,
    chatId: detected.chatId,
    workspace: toPublicWorkspace(updated),
  });
}
