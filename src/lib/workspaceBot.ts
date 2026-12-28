import db from "./db";
import { localDay } from "./types";
import { getDashboard } from "./tracker";
import {
  ADMIN_WORKSPACE_ID,
  createAuthNonce,
  decryptSecret,
  getSettingForWorkspace,
  hashToken,
  revokeAllSessions,
  setSettingForWorkspace,
  type WorkspaceRow,
} from "./workspaceAuth";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function progressBar(done: number, total: number, size = 10): string {
  if (total <= 0) return "░".repeat(size);
  const filled = Math.max(0, Math.min(size, Math.round((done / total) * size)));
  return "█".repeat(filled) + "░".repeat(size - filled);
}

function idDate(): string {
  return new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "short",
    timeZone: "Asia/Jakarta",
  });
}

function getWorkspaceBotCreds(workspaceId: number): { token: string; chatId: string; username: string } | null {
  // Jangan kirim/polling Telegram dari dev lokal saat DISABLE_TELEGRAM=1 (hindari tabrakan VPS).
  if (process.env.DISABLE_TELEGRAM === "1") return null;
  // Workspace #1 (Boss Admin) memakai global bot di .env.local.
  if (workspaceId === ADMIN_WORKSPACE_ID) return null;

  const ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(workspaceId) as WorkspaceRow | undefined;
  if (!ws || !ws.bot_token_enc || !ws.bot_chat_id) return null;
  if (ws.bot_chat_id.startsWith("local_") || !/^-?\d+$/.test(ws.bot_chat_id)) return null;

  // Model baru: 1 Bot Telegram Pusat — semua user tracking lewat bot resmi ini!
  if (ws.bot_token_enc === "central") {
    const centralToken = process.env.CENTRAL_BOT_TOKEN?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
    if (!centralToken) return null;
    const centralUser = process.env.CENTRAL_BOT_USERNAME?.trim().replace(/^@/, "") || "AirdropTrackerBot";
    return { token: centralToken, chatId: ws.bot_chat_id, username: centralUser };
  }

  const token = decryptSecret(ws.bot_token_enc);
  if (!token || token.toLowerCase().startsWith("demo:")) return null;
  return { token, chatId: ws.bot_chat_id, username: ws.bot_username };
}

/** Kirim pesan HTML ke bot Telegram pribadi milik workspace ini (aman & terpisah dari bot VPS Boss). */
export async function sendWorkspaceMessage(
  workspaceId: number,
  text: string,
): Promise<number | null> {
  const creds = getWorkspaceBotCreds(workspaceId);
  if (!creds) return null;
  const endpoint = `https://api.telegram.org/bot${creds.token}/sendMessage`;
  const payload = JSON.stringify({
    chat_id: creds.chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: { message_id?: number } } | null;
      if (!res.ok || !data?.ok) {
        console.warn(`[ws-bot:${workspaceId}] sendMessage gagal:`, data?.ok === false ? res.status : "bad response");
        return null;
      }
      return data.result?.message_id ?? null;
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      const err = e as { cause?: { code?: string }; message?: string };
      console.warn(`[ws-bot:${workspaceId}] sendMessage timeout/err: ${err?.cause?.code || err?.message || "unknown"}`);
      return null;
    }
  }
  return null;
}

async function editWorkspaceMessage(workspaceId: number, messageId: number, text: string): Promise<boolean> {
  const creds = getWorkspaceBotCreds(workspaceId);
  if (!creds) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${creds.token}/editMessageText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: creds.chatId,
        message_id: messageId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (res.ok && data?.ok) return true;
    // "message is not modified" tetap dianggap sukses
    if (data?.description?.toLowerCase().includes("not modified")) return true;
    return false;
  } catch {
    return false;
  }
}

export interface DetectedBotChat {
  chatId: string;
  firstName: string;
  updateId: number;
}

declare global {
  var __ws_bot_pollers: Set<number> | undefined;
  var __ws_bot_poll_usernames: Set<string> | undefined;
  var __ws_bot_detect_inflight: Map<string, Promise<DetectedBotChat | null>> | undefined;
}

function getDetectInflight(): Map<string, Promise<DetectedBotChat | null>> {
  if (!globalThis.__ws_bot_detect_inflight) {
    globalThis.__ws_bot_detect_inflight = new Map<string, Promise<DetectedBotChat | null>>();
  }
  return globalThis.__ws_bot_detect_inflight;
}

/**
 * Deteksi real numeric `chat_id` dari Telegram `getUpdates` saat user klik START di bot mereka
 * (dipakai otomatis di localhost/dev karena Telegram tidak bisa kirim webhook ke 127.0.0.1).
 * - Menghindari double `getUpdates` lewat lock in-flight per hash token.
 * - Tidak membuang pesan `/start` yang dikirim user sebelum klik tombol Hubungkan (`drop_pending_updates: false`).
 */
export async function detectBotStartChatId(
  rawToken: string,
  expectedCode: string,
): Promise<DetectedBotChat | null> {
  if (!rawToken || rawToken.toLowerCase().startsWith("demo:")) return null;

  const inflightKey = hashToken(rawToken);
  const inflight = getDetectInflight();
  const existing = inflight.get(inflightKey);
  if (existing) return existing;

  const task = (async (): Promise<DetectedBotChat | null> => {
    try {
      const fetchUpdates = () =>
        fetch(`https://api.telegram.org/bot${rawToken}/getUpdates?limit=50&timeout=0&allowed_updates=["message"]`, {
          signal: AbortSignal.timeout(10_000),
        });

      let res = await fetchUpdates();
      // Hanya hapus webhook lama jika Telegram mengembalikan 409 Conflict (webhook memblokir getUpdates).
      if (res.status === 409) {
        await fetch(`https://api.telegram.org/bot${rawToken}/deleteWebhook`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ drop_pending_updates: false }),
          signal: AbortSignal.timeout(6_000),
        }).catch(() => null);
        res = await fetchUpdates();
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        result?: Array<{
          update_id: number;
          message?: {
            text?: string;
            date?: number;
            chat?: { id?: number; type?: string; first_name?: string };
          };
        }>;
      } | null;

      if (!res.ok || !data?.ok || !Array.isArray(data.result)) return null;

      // Prioritas 1: pesan `/start pair_<code>` yang persis cocok
      if (expectedCode) {
        for (let i = data.result.length - 1; i >= 0; i--) {
          const u = data.result[i];
          const m = u?.message;
          const text = (m?.text ?? "").trim();
          const chatId = m?.chat?.id;
          if (!chatId || m?.chat?.type !== "private") continue;
          if (text.includes(`pair_${expectedCode}`)) {
            return { chatId: String(chatId), firstName: m.chat.first_name || "User", updateId: u.update_id };
          }
        }
      }

      // Prioritas 2: pesan `/start` terbaru di chat pribadi (termasuk yang diklik SEBELUM user tekan connect)
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const m = u?.message;
        const chatId = m?.chat?.id;
        if (!chatId || m?.chat?.type !== "private") continue;
        if (/^\/start\b/i.test((m?.text ?? "").trim())) {
          return { chatId: String(chatId), firstName: m.chat.first_name || "User", updateId: u.update_id };
        }
      }

      // Prioritas 3: chat pribadi terbaru dari user yang baru buka bot
      for (let i = data.result.length - 1; i >= 0; i--) {
        const u = data.result[i];
        const m = u?.message;
        const chatId = m?.chat?.id;
        if (!chatId || m?.chat?.type !== "private") continue;
        return { chatId: String(chatId), firstName: m.chat.first_name || "User", updateId: u.update_id };
      }

      return null;
    } catch (e) {
      console.error("[ws-bot] detectBotStartChatId error:", e);
      return null;
    } finally {
      inflight.delete(inflightKey);
    }
  })();

  inflight.set(inflightKey, task);
  return task;
}

/** Kirim pesan sapaan langsung setelah bot berhasil di-pair dengan chat_id asli. */
export async function sendBotWelcomeMessage(rawToken: string, chatId: string, botUsername: string): Promise<boolean> {
  if (!rawToken || rawToken.toLowerCase().startsWith("demo:") || !/^-?\d+$/.test(chatId)) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${rawToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: [
          `✅ <b>Bot @${esc(botUsername)} berhasil terhubung!</b>`,
          "",
          "Semua garapan baru, ceklis misi, &amp; kartu progres harian dari web akan otomatis muncul di chat ini 🚀",
        ].join("\n"),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Notif instan saat user menambah garapan baru atau mengadopsi Peluang. */
export async function notifyWorkspaceProjectAdded(
  workspaceId: number,
  projectName: string,
  category: string,
  url: string,
  tasksAdded: string[],
  source: "manual" | "peluang" = "manual",
): Promise<void> {
  if (!getWorkspaceBotCreds(workspaceId)) return;
  const lines = [
    source === "peluang" ? `⚡ <b>GARAPAN DARI PELUANG</b>` : `🆕 <b>GARAPAN BARU DITAMBAHKAN</b>`,
    `<b>${esc(projectName)}</b> <i>(${esc(category)})</i>`,
    ...(url ? [`🔗 ${esc(url)}`] : []),
  ];
  if (tasksAdded.length > 0) {
    lines.push("", `<blockquote>${tasksAdded.slice(0, 8).map((t) => `• ${esc(t)}`).join("\n")}</blockquote>`);
  }
  await sendWorkspaceMessage(workspaceId, lines.join("\n"));
  await updateWorkspaceProgressCard(workspaceId);
}

/** Notif saat user menghapus/menyelesaikan/mengarsipkan garapan. */
export async function notifyWorkspaceProjectStatus(
  workspaceId: number,
  projectName: string,
  action: "done" | "archived" | "deleted",
): Promise<void> {
  if (!getWorkspaceBotCreds(workspaceId)) return;
  const icon = action === "done" ? "✅" : action === "archived" ? "📦" : "🗑";
  const label = action === "done" ? "selesai dikerjakan 🎉" : action === "archived" ? "dipindahkan ke arsip" : "dihapus";
  await sendWorkspaceMessage(workspaceId, `${icon} <b>${esc(projectName)}</b> ${label}`);
  await updateWorkspaceProgressCard(workspaceId);
}

/**
 * Kartu progres harian per workspace: SATU pesan Telegram per hari,
 * di-EDIT otomatis tiap task diceklis/dibatalin!
 */
export async function updateWorkspaceProgressCard(workspaceId: number): Promise<void> {
  if (!getWorkspaceBotCreds(workspaceId)) return;
  try {
    const views = getDashboard("active", workspaceId);
    const lines: string[] = ["📊 <b>PROGRES HARI INI</b>", `📅 ${idDate()}`, ""];
    let totalDue = 0;
    let totalDone = 0;

    for (const p of views) {
      if (p.tasks.length === 0) continue;
      const done = p.tasks.filter((t) => t.doneToday).length;
      totalDue += p.tasks.length;
      totalDone += done;
      const streak = p.streakDays > 0 ? ` · 🔥 ${p.streakDays}h` : "";
      lines.push(`📌 <b>${esc(p.name)}</b>`);
      lines.push(
        `<blockquote><code>${progressBar(done, p.tasks.length)}</code> ${done}/${p.tasks.length}${streak}`,
      );
      for (const t of p.tasks.slice(0, 12)) {
        lines.push(`${t.doneToday ? "🟢" : "🔴"} ${esc(t.title)}`);
      }
      if (p.tasks.length > 12) lines.push(`<i>…dan ${p.tasks.length - 12} misi lainnya</i>`);
      lines.push("</blockquote>", "");
    }

    if (totalDue === 0) return;

    lines.push(
      totalDone === totalDue
        ? "🎉 <b>Semua beres hari ini!</b> Mantap 😎"
        : `<code>${progressBar(totalDone, totalDue)}</code> ${totalDone}/${totalDue} semua garapan`,
    );
    const text = lines.join("\n").trim();

    const key = `progress_msg:${localDay()}`;
    const stored = getSettingForWorkspace(workspaceId, key);
    const msgId = stored ? Number(stored) : null;

    if (msgId && (await editWorkspaceMessage(workspaceId, msgId, text))) return;

    const newId = await sendWorkspaceMessage(workspaceId, text);
    if (newId) setSettingForWorkspace(workspaceId, key, String(newId));
  } catch (e) {
    console.error(`[ws-bot:${workspaceId}] updateProgressCard error:`, e);
  }
}

/* ---------------- Safe Per-Workspace Bot Command Poller (Local / Non-Webhook) ---------------- */

function getPollSet(): Set<number> {
  if (!globalThis.__ws_bot_pollers) globalThis.__ws_bot_pollers = new Set<number>();
  return globalThis.__ws_bot_pollers;
}

function getPollUsernames(): Set<string> {
  if (!globalThis.__ws_bot_poll_usernames) globalThis.__ws_bot_poll_usernames = new Set<string>();
  return globalThis.__ws_bot_poll_usernames;
}

/** True jika bot username ini sedang di-poll aktif oleh server lokal (jangan double-getUpdates!). */
export function isWorkspaceBotPolling(botUsername: string): boolean {
  return getPollUsernames().has(botUsername.trim().toLowerCase());
}

function buildWorkspaceGarapanText(workspaceId: number): string {
  const views = getDashboard("active", workspaceId);
  const lines: string[] = ["🔥 <b>GARAPAN LO HARI INI</b>", `📅 ${idDate()}`, ""];
  let pending = 0;
  let doneTotal = 0;

  for (const p of views) {
    if (p.tasks.length === 0) continue;
    const done = p.tasks.filter((t) => t.doneToday).length;
    doneTotal += done;
    pending += p.tasks.length - done;
    const streak = p.streakDays > 0 ? ` · 🔥 ${p.streakDays}h` : "";
    lines.push(`📌 <b>${esc(p.name)}</b>`);
    lines.push(`<blockquote><code>${progressBar(done, p.tasks.length)}</code> ${done}/${p.tasks.length}${streak}`);
    for (const t of p.tasks.slice(0, 12)) {
      lines.push(`${t.doneToday ? "🟢" : "🔴"} ${esc(t.title)}`);
    }
    if (p.tasks.length > 12) lines.push(`<i>…dan ${p.tasks.length - 12} misi lainnya</i>`);
    lines.push("</blockquote>", "");
  }

  if (views.length === 0) {
    lines.push("Belum ada garapan aktif — tambah atau klik <b>Garap</b> di web 😉");
  } else if (pending === 0) {
    lines.push("🎉 Semua beres hari ini, mantap!");
  } else {
    lines.push(`✅ ${doneTotal} beres · 🔴 sisa ${pending} task`);
  }
  return lines.join("\n").trim();
}

function buildWorkspaceSaranText(): string {
  const rows = db
    .prepare(
      `SELECT name, tier, url, link, source FROM opportunities
       WHERE created_at >= datetime('now', '-120 days')
       ORDER BY CASE tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END, created_at DESC
       LIMIT 5`,
    )
    .all() as Array<{ name: string; tier: string; url: string; link: string; source: string }>;
  if (rows.length === 0) return "Belum ada peluang terbaru.";
  const items = rows.map(
    (r) => `• <b>[${esc(r.tier)}] ${esc(r.name || "Peluang")}</b>${r.url ? `\n  ${esc(r.url)}` : ""}`,
  );
  return `🧭 <b>PELUANG TERBARU (3 GRUP)</b>\n\n${items.join("\n\n")}\n\nBuka web untuk klik <b>Garap</b>!`;
}

async function handleWorkspaceBotCommand(
  ws: WorkspaceRow,
  token: string,
  chatId: string,
  rawText: string,
  origin: string,
): Promise<void> {
  const trimmed = rawText.trim();
  const cmd = trimmed.split(/[@\s]/)[0].toLowerCase();

  // PRIORITAS #1: Verifikasi pairing aktif (`/start pair_<code>` ATAU `/start` biasa saat ada nonce pairing terbuka!)
  if (cmd === "/start") {
    const nowIso = new Date().toISOString();
    const pairMatch = trimmed.match(/^\/start(?:@\w+)?\s+pair_(\d{6})\b/i);
    let verifiedPairing = false;
    if (pairMatch) {
      const r = db
        .prepare(
          `UPDATE auth_nonces SET verified = 1, workspace_id = ?
           WHERE code = ? AND lower(bot_username) = ? AND purpose = 'bot_pair' AND used = 0 AND expires_at > ?`,
        )
        .run(ws.id, pairMatch[1], ws.bot_username.toLowerCase(), nowIso);
      verifiedPairing = r.changes > 0;
    } else {
      // Kalau user klik START tanpa payload (atau pencet tombol START ulang), cocokkan nonce bot_pair terbaru yang masih aktif
      const latest = db
        .prepare(
          `SELECT nonce FROM auth_nonces
           WHERE lower(bot_username) = ? AND purpose = 'bot_pair' AND used = 0 AND expires_at > ?
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(ws.bot_username.toLowerCase(), nowIso) as { nonce: string } | undefined;
      if (latest) {
        db.prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE nonce = ?").run(ws.id, latest.nonce);
        verifiedPairing = true;
      }
    }

    if (verifiedPairing) {
      db.prepare("UPDATE workspaces SET bot_chat_id = ? WHERE id = ?").run(chatId, ws.id);
      await sendWorkspaceMessage(
        ws.id,
        [
          `✅ <b>Bot @${esc(ws.bot_username)} berhasil terhubung!</b>`,
          "",
          "Kembali ke browser — halaman lo otomatis masuk ke workspace.",
          "",
          "Perintah cepat:",
          "/garapan — cek garapan aktif &amp; progres hari ini",
          "/saran — 5 peluang terbaru dari 3 grup",
          "/login — kirim Magic Link perangkat baru",
          "/logoutall — putus semua sesi aktif",
        ].join("\n"),
      );
      return;
    }
  }

  if (cmd === "/start" || cmd === "/help") {
    await sendWorkspaceMessage(
      ws.id,
      [
        `🤖 <b>@${esc(ws.bot_username)} — COMMAND WORKSPACE</b>`,
        "",
        "/garapan — cek garapan aktif &amp; progres lo hari ini",
        "/saran — lihat 5 peluang terbaru dari 3 grup",
        "/login — kirim Magic Link login perangkat baru",
        "/pair 123456 — setujui kode login dari laptop",
        "/logoutall — putus semua sesi perangkat aktif",
      ].join("\n"),
    );
    return;
  }

  if (cmd === "/garapan") {
    await sendWorkspaceMessage(ws.id, buildWorkspaceGarapanText(ws.id));
    return;
  }

  if (cmd === "/saran") {
    await sendWorkspaceMessage(ws.id, buildWorkspaceSaranText());
    return;
  }

  if (cmd === "/login") {
    const { nonce } = createAuthNonce({ purpose: "magic_login", workspaceId: ws.id, ttlMs: 5 * 60_000 });
    const url = `${origin}/api/auth/magic?t=${encodeURIComponent(nonce)}`;
    await sendWorkspaceMessage(
      ws.id,
      `🔐 <b>Magic Link Login</b>\nSekali pakai, berlaku 5 menit:\n${esc(url)}`,
    );
    return;
  }

  if (cmd === "/pair") {
    const code = rawText.replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) {
      await sendWorkspaceMessage(ws.id, "Format: <code>/pair 123456</code>");
      return;
    }
    const r = db
      .prepare("UPDATE auth_nonces SET verified = 1, workspace_id = ? WHERE code = ? AND purpose = 'pair_code' AND used = 0")
      .run(ws.id, code);
    await sendWorkspaceMessage(
      ws.id,
      r.changes > 0
        ? `✅ Kode <code>${code}</code> disetujui! Perangkat baru akan otomatis masuk.`
        : `⚠️ Kode <code>${code}</code> tidak valid atau kedaluwarsa.`,
    );
    return;
  }

  if (cmd === "/logoutall") {
    const count = revokeAllSessions(ws.id);
    await sendWorkspaceMessage(ws.id, `🔒 <b>${count} sesi perangkat aktif</b> telah diputus.`);
    return;
  }

  // Fallback untuk teks lain: balas singkat pakai menu
  await sendWorkspaceMessage(ws.id, `Ketik /garapan untuk lihat progres lo, atau /help untuk daftar perintah.`);
}

/**
 * Jalankan poller ringan khusus untuk bot milik user biasa (bukan bot global VPS di .env.local!).
 * Berjalan aman berdampingan dengan mode lokal terisolasi.
 */
export function startWorkspaceBotPoller(workspaceId: number, origin = "http://127.0.0.1:3111"): void {
  if (process.env.DISABLE_TELEGRAM === "1") {
    console.log(`[ws-bot:${workspaceId}] skip poller: disabled via DISABLE_TELEGRAM=1`);
    return;
  }
  const pollers = getPollSet();
  if (pollers.has(workspaceId)) return;

  const ws = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(workspaceId) as WorkspaceRow | undefined;
  if (!ws || ws.is_admin || !ws.bot_token_enc || !ws.bot_chat_id) return;
  if (ws.bot_chat_id.startsWith("local_") || !/^-?\d+$/.test(ws.bot_chat_id)) return;

  const token = decryptSecret(ws.bot_token_enc);
  const globalVpsToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!token || token.toLowerCase().startsWith("demo:")) return;
  // Proteksi mutlak: JANGAN pernah poll token yang sama dengan bot VPS global!
  if (globalVpsToken && token === globalVpsToken) {
    console.warn(`[ws-bot:${workspaceId}] skip poller: token sama dengan TELEGRAM_BOT_TOKEN VPS`);
    return;
  }

  pollers.add(workspaceId);
  const uname = ws.bot_username.trim().toLowerCase();
  getPollUsernames().add(uname);
  console.log(`[ws-bot:${workspaceId}] command poller started for @${ws.bot_username}`);

  const offsetKey = `ws_bot_offset:${workspaceId}`;
  let offset = Number(getSettingForWorkspace(workspaceId, offsetKey) ?? 0) || 0;

  void (async function loop() {
    while (pollers.has(workspaceId)) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${token}/getUpdates?offset=${offset}&timeout=15&allowed_updates=["message"]`,
          { signal: AbortSignal.timeout(22_000) },
        );
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          description?: string;
          result?: Array<{
            update_id: number;
            message?: { text?: string; chat?: { id?: number; type?: string } };
          }>;
        } | null;

        if (!res.ok || !data?.ok || !Array.isArray(data.result)) {
          if (res.status === 401 || res.status === 404) {
            console.warn(`[ws-bot:${workspaceId}] stopping poller: token rejected (${res.status})`);
            pollers.delete(workspaceId);
            getPollUsernames().delete(uname);
            return;
          }
          if (res.status === 409) {
            console.warn(
              `[ws-bot:${workspaceId}] HTTP 409 conflict on getUpdates (another poller is using @${ws.bot_username}): ${data?.description ?? "conflict"}`,
            );
            await new Promise((r) => setTimeout(r, 15_000));
            continue;
          }
          console.warn(
            `[ws-bot:${workspaceId}] getUpdates failed (status=${res.status}): ${data?.description ?? "unknown error"}`,
          );
          await new Promise((r) => setTimeout(r, 8_000));
          continue;
        }

        const freshWs = db.prepare("SELECT * FROM workspaces WHERE id = ?").get(workspaceId) as WorkspaceRow | undefined;
        if (!freshWs || freshWs.bot_chat_id.startsWith("local_")) {
          pollers.delete(workspaceId);
          getPollUsernames().delete(uname);
          return;
        }

        for (const u of data.result) {
          offset = u.update_id + 1;
          setSettingForWorkspace(workspaceId, offsetKey, String(offset));
          const msg = u.message;
          const chatId = msg?.chat?.id ? String(msg.chat.id) : "";
          if (!msg?.text || msg.chat?.type !== "private") continue;
          if (chatId !== freshWs.bot_chat_id) continue;
          await handleWorkspaceBotCommand(freshWs, token, chatId, msg.text, origin);
        }
      } catch {
        await new Promise((r) => setTimeout(r, 6_000));
      }
    }
  })();
}

export function startAllWorkspaceBotPollers(origin = "http://127.0.0.1:3111"): void {
  if (process.env.DISABLE_TELEGRAM === "1") {
    console.log("[ws-bot] startAllWorkspaceBotPollers skipped via DISABLE_TELEGRAM=1");
    return;
  }
  const rows = db
    .prepare(
      `SELECT id FROM workspaces
       WHERE is_admin = 0
         AND bot_token_enc != ''
         AND bot_chat_id != ''
         AND bot_chat_id NOT LIKE 'local_%'`,
    )
    .all() as Array<{ id: number }>;
  for (const r of rows) {
    startWorkspaceBotPoller(r.id, origin);
  }
}
