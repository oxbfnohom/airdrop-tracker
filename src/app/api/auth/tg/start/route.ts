import { NextResponse } from "next/server";
import {
  getCentralBotUsername,
  isCentralBotConfigured,
  registerCentralWebhook,
} from "@/lib/centralBot";
import { createAuthNonce, getRequestOrigin, isLocalRequest } from "@/lib/workspaceAuth";

/**
 * POST /api/auth/tg/start
 * Buat sesi login 1x pakai untuk 1 Bot Telegram Pusat (tanpa wallet & tanpa user bikin bot sendiri).
 */
export async function POST(req: Request) {
  const configured = isCentralBotConfigured();
  const origin = getRequestOrigin(req);
  const devSimulatedAvailable =
    process.env.NODE_ENV !== "production" &&
    (process.env.DISABLE_TELEGRAM === "1" || !configured);

  let botUsername = "";
  if (configured && process.env.DISABLE_TELEGRAM !== "1") {
    botUsername = await getCentralBotUsername();
    if (origin.startsWith("https://") && !isLocalRequest(req)) {
      void registerCentralWebhook(origin);
    }
  } else if (configured) {
    botUsername = process.env.CENTRAL_BOT_USERNAME?.trim().replace(/^@/, "") || "AirdropTrackerBot";
  }

  if (!configured && !devSimulatedAvailable) {
    return NextResponse.json(
      { error: "Bot pusat belum dikonfigurasi di server." },
      { status: 503 },
    );
  }

  const { nonce, code, expiresAt } = createAuthNonce({
    purpose: "tg_central_login" as "bot_pair",
    botUsername: botUsername.toLowerCase(),
    ttlMs: 10 * 60_000,
  });

  const deepLink = botUsername
    ? `https://t.me/${botUsername}?start=login_${code}`
    : "";

  return NextResponse.json({
    ok: true,
    nonce,
    code,
    botUsername: botUsername || "AirdropTrackerBot",
    deepLink,
    devSimulatedAvailable,
    expiresAt: expiresAt.toISOString(),
  });
}
