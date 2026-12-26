import crypto from "node:crypto";
import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  attachSessionCookie,
  createSession,
  decryptSecret,
  getCurrentSession,
  getRequestOrigin,
  getSettingForWorkspace,
  isLocalRequest,
  setSettingForWorkspace,
  toPublicWorkspace,
  type WorkspaceRow,
} from "@/lib/workspaceAuth";
import {
  detectBotStartChatId,
  isWorkspaceBotPolling,
  sendBotWelcomeMessage,
  startWorkspaceBotPoller,
} from "@/lib/workspaceBot";

/**
 * Konfirmasi pairing Bot Telegram.
 * - Untuk bot ASLI (token dari @BotFather): deteksi real numeric `chat_id` dari webhook
 *   ATAU langsung dari Telegram `getUpdates` (untuk mode localhost/dev), lalu kirim pesan sapaan!
 * - Mode simulasi `local_*` HANYA dipakai untuk token `demo:*`.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const nonce = String(body?.nonce ?? "").trim();
  const simulateStart = Boolean(body?.simulateStart);

  if (!nonce) {
    // Pengaman buat tab browser lama yang masih cache JS sebelum instantLogin:
    // kalau cookie session sudah aktif (baru selesai instantLogin), anggap langsung sukses!
    const existingSess = await getCurrentSession();
    if (existingSess) {
      return NextResponse.json({
        ok: true,
        chatLinked: Boolean(existingSess.workspace.bot_chat_id && /^-?\d+$/.test(existingSess.workspace.bot_chat_id)),
        workspace: toPublicWorkspace(existingSess.workspace),
      });
    }
    return NextResponse.json({ errorCode: "NONCE_REQUIRED", error: "Nonce wajib diisi." }, { status: 400 });
  }

  const row = db
    .prepare(
      `SELECT nonce, workspace_id, bot_token_enc, bot_username, code, verified, expires_at, used
       FROM auth_nonces WHERE nonce = ? AND purpose = 'bot_pair'`,
    )
    .get(nonce) as
    | {
        nonce: string;
        workspace_id: number | null;
        bot_token_enc: string;
        bot_username: string;
        code: string;
        verified: number;
        expires_at: string;
        used: number;
      }
    | undefined;

  if (!row || row.used) {
    // Jika polling ganda atau tab lama mendapati nonce sudah selesai dipakai tapi session sudah aktif, balas sukses.
    if (row?.used) {
      const existingSess = await getCurrentSession();
      if (existingSess && (!row.workspace_id || existingSess.workspace.id === row.workspace_id)) {
        return NextResponse.json({
          ok: true,
          chatLinked: Boolean(existingSess.workspace.bot_chat_id && /^-?\d+$/.test(existingSess.workspace.bot_chat_id)),
          workspace: toPublicWorkspace(existingSess.workspace),
        });
      }
    }
    return NextResponse.json(
      { errorCode: "PAIR_NOT_FOUND", error: "Pairing tidak ditemukan atau sudah selesai." },
      { status: 404 },
    );
  }
  if (Date.parse(row.expires_at) < Date.now()) {
    return NextResponse.json(
      { errorCode: "PAIR_EXPIRED", error: "Kode pairing sudah kedaluwarsa. Tempel token lagi." },
      { status: 400 },
    );
  }

  const rawToken = decryptSecret(row.bot_token_enc);
  const isDemoToken = rawToken.toLowerCase().startsWith("demo:");
  const wasAlreadyVerified = Boolean(row.verified);
  let resolvedChatId = "";
  let detectedUpdateId: number | undefined;

  if (isDemoToken) {
    if (!simulateStart || !isLocalRequest(req)) {
      return NextResponse.json({ ok: false, pending: true, message: "Klik tombol Simulasikan Klik START." });
    }
    resolvedChatId = `local_${crypto.randomInt(100000, 999999)}`;
    db.prepare("UPDATE auth_nonces SET verified = 1 WHERE nonce = ?").run(nonce);
  } else if (!row.verified) {
    // Jika workspace untuk bot ini SUDAH punya chat_id Telegram asli (terverifikasi sebelumnya), langsung selesaikan login!
    const existingPaired = db
      .prepare("SELECT bot_chat_id FROM workspaces WHERE lower(bot_username) = ?")
      .get(row.bot_username.toLowerCase()) as { bot_chat_id: string } | undefined;
    if (existingPaired?.bot_chat_id && /^-?\d+$/.test(existingPaired.bot_chat_id)) {
      resolvedChatId = existingPaired.bot_chat_id;
      db.prepare("UPDATE auth_nonces SET verified = 1 WHERE nonce = ?").run(nonce);
    } else if (isWorkspaceBotPolling(row.bot_username)) {
      // Poller aktif sudah berjalan untuk bot ini — jangan panggil getUpdates ganda!
      return NextResponse.json({
        ok: false,
        pending: true,
        message: `Menunggu klik START di @${row.bot_username}… Begitu diklik, halaman ini otomatis masuk.`,
      });
    } else {
      // Bot baru (poller belum aktif): cek langsung via getUpdates (single owner / in-flight dedup)
      const detected = await detectBotStartChatId(rawToken, row.code);
      if (!detected) {
        return NextResponse.json({
          ok: false,
          pending: true,
          message: `Belum ketemu klik START di @${row.bot_username}. Buka chat bot lo di Telegram, klik START (atau ketik /start pair_${row.code}), lalu tunggu 2 detik.`,
        });
      }
      resolvedChatId = detected.chatId;
      detectedUpdateId = detected.updateId;
      db.prepare("UPDATE auth_nonces SET verified = 1 WHERE nonce = ?").run(nonce);
    }
  }

  // Eksekusi atomik agar 2 request confirm paralel tidak pernah membuat workspace/session ganda
  const finalizeTx = db.transaction((): { alreadyConsumed: boolean; ws: WorkspaceRow | null } => {
    const claimed = db
      .prepare("UPDATE auth_nonces SET used = 1 WHERE nonce = ? AND used = 0")
      .run(nonce);
    if (claimed.changes === 0) {
      return { alreadyConsumed: true, ws: null };
    }

    let ws: WorkspaceRow | undefined = db
      .prepare("SELECT * FROM workspaces WHERE lower(bot_username) = ?")
      .get(row.bot_username.toLowerCase()) as WorkspaceRow | undefined;

    if (!ws && row.workspace_id) {
      const existingTarget = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(row.workspace_id) as
        | WorkspaceRow
        | undefined;
      if (existingTarget) {
        const whSecret = existingTarget.bot_webhook_secret || crypto.randomBytes(16).toString("hex");
        db.prepare(
          `UPDATE workspaces
           SET bot_token_enc = ?, bot_username = ?,
               bot_chat_id = CASE WHEN ? != '' THEN ? ELSE bot_chat_id END,
               bot_webhook_secret = ?
           WHERE id = ?`,
        ).run(row.bot_token_enc, row.bot_username, resolvedChatId, resolvedChatId, whSecret, existingTarget.id);
        ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(existingTarget.id) as WorkspaceRow;
      }
    }

    if (!ws) {
      const whSecret = crypto.randomBytes(16).toString("hex");
      const info = db
        .prepare(
          `INSERT INTO workspaces (label, bot_token_enc, bot_username, bot_chat_id, bot_webhook_secret)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(`@${row.bot_username}`, row.bot_token_enc, row.bot_username, resolvedChatId, whSecret);
      ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(Number(info.lastInsertRowid)) as WorkspaceRow;
    } else {
      db.prepare(
        `UPDATE workspaces
         SET bot_token_enc = ?,
             bot_chat_id = CASE WHEN ? != '' THEN ? ELSE bot_chat_id END
         WHERE id = ?`,
      ).run(row.bot_token_enc, resolvedChatId, resolvedChatId, ws.id);
      ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(ws.id) as WorkspaceRow;
    }

    db.prepare("UPDATE auth_nonces SET workspace_id = ? WHERE nonce = ?").run(ws.id, nonce);
    return { alreadyConsumed: false, ws };
  });

  const outcome = finalizeTx();
  if (outcome.alreadyConsumed || !outcome.ws) {
    const existingSess = await getCurrentSession();
    if (existingSess) {
      return NextResponse.json({
        ok: true,
        chatLinked: Boolean(existingSess.workspace.bot_chat_id && /^-?\d+$/.test(existingSess.workspace.bot_chat_id)),
        workspace: toPublicWorkspace(existingSess.workspace),
      });
    }
    return NextResponse.json(
      { errorCode: "PAIR_NOT_FOUND", error: "Pairing tidak ditemukan atau sudah selesai." },
      { status: 404 },
    );
  }

  const ws = outcome.ws;
  const origin = getRequestOrigin(req);

  // Simpan offset Telegram update yang baru saja dikonsumsi agar poller tidak membalas /start dua kali
  if (!isDemoToken && typeof detectedUpdateId === "number") {
    const offsetKey = `ws_bot_offset:${ws.id}`;
    const prev = Number(getSettingForWorkspace(ws.id, offsetKey) ?? 0) || 0;
    if (detectedUpdateId + 1 > prev) {
      setSettingForWorkspace(ws.id, offsetKey, String(detectedUpdateId + 1));
    }
  }

  // Kirim pesan konfirmasi REAL ke chat Telegram user hanya jika belum dikirim oleh poller
  if (!isDemoToken && !wasAlreadyVerified && ws.bot_chat_id && /^-?\d+$/.test(ws.bot_chat_id)) {
    await sendBotWelcomeMessage(rawToken, ws.bot_chat_id, ws.bot_username);
  }
  if (!isDemoToken && ws.bot_chat_id && /^-?\d+$/.test(ws.bot_chat_id)) {
    startWorkspaceBotPoller(ws.id, origin);
  }

  const { rawToken: sessionToken, expiresAt } = createSession(ws.id, "bot", req);
  const res = NextResponse.json({
    ok: true,
    chatLinked: Boolean(ws.bot_chat_id && /^-?\d+$/.test(ws.bot_chat_id)),
    workspace: toPublicWorkspace(ws),
  });
  attachSessionCookie(res, sessionToken, expiresAt, req);
  return res;
}
