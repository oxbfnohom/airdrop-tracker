import crypto from "node:crypto";
import db from "./db";
import { getDashboard } from "./tracker";
import { canonicalTgGroupLabel, isAllowedTgSource } from "./tgSources";
import { revokeAllSessions, type WorkspaceRow } from "./workspaceAuth";

export const CENTRAL_TOKEN_MARKER = "central";

function escHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function getCentralBotToken(): string {
  return (process.env.CENTRAL_BOT_TOKEN?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim() || "");
}

export function isCentralBotConfigured(): boolean {
  return Boolean(getCentralBotToken());
}

declare global {
  var __central_bot_username_cache: { tokenHash: string; username: string; ts: number } | undefined;
}

export async function getCentralBotUsername(): Promise<string> {
  const fromEnv = process.env.CENTRAL_BOT_USERNAME?.trim().replace(/^@/, "");
  if (fromEnv) return fromEnv;

  const token = getCentralBotToken();
  if (!token) return "";

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex").slice(0, 12);
  const hit = globalThis.__central_bot_username_cache;
  if (hit && hit.tokenHash === tokenHash && Date.now() - hit.ts < 30 * 60_000) {
    return hit.username;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: { username?: string } } | null;
    if (res.ok && data?.ok && data.result?.username) {
      globalThis.__central_bot_username_cache = {
        tokenHash,
        username: data.result.username,
        ts: Date.now(),
      };
      return data.result.username;
    }
  } catch {
    // ignore transient Telegram network error
  }
  return hit?.tokenHash === tokenHash ? hit.username : "";
}

export function getCentralWebhookSecret(): string {
  const fromEnv = process.env.CENTRAL_BOT_WEBHOOK_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  const existing = db
    .prepare("SELECT value FROM settings WHERE key = 'central_bot_wh_secret'")
    .get() as { value: string } | undefined;
  if (existing?.value && existing.value.length >= 16) return existing.value;
  const fresh = crypto.randomBytes(24).toString("hex");
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('central_bot_wh_secret', ?)").run(fresh);
  return fresh;
}

export function findOrCreateTelegramWorkspace(params: {
  chatId: string | number;
  username?: string;
  firstName?: string;
}): WorkspaceRow {
  const cid = String(params.chatId).trim();
  const cleanUser = (params.username ?? "").trim().replace(/^@/, "");
  const displayLabel = cleanUser
    ? `@${cleanUser}`
    : (params.firstName ?? "").trim() || `TG #${cid.slice(-4)}`;

  // Prioritaskan workspace yang sudah terikat dengan chat_id ini di bot pusat
  const existing = db
    .prepare(
      `SELECT * FROM workspaces
       WHERE bot_chat_id = ? AND bot_token_enc = ?
       ORDER BY id ASC LIMIT 1`,
    )
    .get(cid, CENTRAL_TOKEN_MARKER) as WorkspaceRow | undefined;

  if (existing) {
    if (existing.label !== displayLabel) {
      db.prepare("UPDATE workspaces SET label = ?, bot_username = ? WHERE id = ?").run(
        displayLabel,
        cleanUser.toLowerCase(),
        existing.id,
      );
      return db.prepare("SELECT * FROM workspaces WHERE id = ?").get(existing.id) as WorkspaceRow;
    }
    return existing;
  }

  const info = db
    .prepare(
      `INSERT INTO workspaces (label, bot_token_enc, bot_username, bot_chat_id, is_admin)
       VALUES (?, ?, ?, ?, 0)`,
    )
    .run(displayLabel, CENTRAL_TOKEN_MARKER, cleanUser.toLowerCase(), cid);
  return db.prepare("SELECT * FROM workspaces WHERE id = ?").get(Number(info.lastInsertRowid)) as WorkspaceRow;
}

export const WEB_APP_URL = "https://airdrop-tracker-id.vercel.app";

export const CENTRAL_REPLY_KEYBOARD = {
  keyboard: [
    [{ text: "🔥 Garapan" }, { text: "📰 Berita" }],
    [{ text: "📡 Peluang" }, { text: "📅 TGE" }],
    [{ text: "⚡ Streak & Stats" }],
    [{ text: "🌐 Buka Web" }, { text: "❓ Bantuan" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

export const CENTRAL_BOT_COMMANDS = [
  { command: "garapan", description: "Cek progres & checklist garapan hari ini" },
  { command: "berita", description: "Update berita terbaru dari 3 grup sumber" },
  { command: "peluang", description: "Peluang airdrop terbaru (Tier S/A)" },
  { command: "tge", description: "Jadwal TGE garapan aktif kamu" },
  { command: "streak", description: "Statistik streak & progres harian" },
  { command: "help", description: "Tampilkan menu & daftar perintah" },
  { command: "logoutall", description: "Putus semua sesi browser aktif" },
] as const;

export type CentralReplyMarkup = Record<string, unknown>;

export interface CentralBotReplyPayload {
  text: string;
  replyMarkup?: CentralReplyMarkup;
}

export async function sendCentralMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: CentralReplyMarkup,
): Promise<number | null> {
  if (process.env.DISABLE_TELEGRAM === "1") return null;
  const token = getCentralBotToken();
  if (!token || !chatId || String(chatId).startsWith("local_")) return null;
  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  const body = JSON.stringify({
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: { message_id?: number } } | null;
      if (!res.ok || !data?.ok) {
        console.warn(`[central-bot] sendMessage gagal: HTTP ${res.status}`);
        return null;
      }
      return data.result?.message_id ?? null;
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      const err = e as { cause?: { code?: string }; message?: string };
      console.warn(`[central-bot] sendMessage err: ${err?.cause?.code || err?.message || "unknown"}`);
      return null;
    }
  }
  return null;
}

export async function editCentralMessage(
  chatId: string | number,
  messageId: number,
  text: string,
  replyMarkup?: CentralReplyMarkup,
): Promise<boolean> {
  if (process.env.DISABLE_TELEGRAM === "1") return false;
  const token = getCentralBotToken();
  if (!token || !chatId || !messageId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (res.ok && data?.ok) return true;
    // "message is not modified" is harmless when refreshing identical content
    if (data?.description?.toLowerCase().includes("not modified")) return true;
    return false;
  } catch {
    return false;
  }
}

export async function answerCentralCallback(callbackQueryId: string, text?: string): Promise<void> {
  if (process.env.DISABLE_TELEGRAM === "1") return;
  const token = getCentralBotToken();
  if (!token || !callbackQueryId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text } : {}),
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // ignore transient callback ack error
  }
}

export async function syncCentralBotCommands(): Promise<boolean> {
  if (process.env.DISABLE_TELEGRAM === "1") return false;
  const token = getCentralBotToken();
  if (!token) return false;
  try {
    const [cmdRes, menuRes] = await Promise.all([
      fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commands: CENTRAL_BOT_COMMANDS }),
        signal: AbortSignal.timeout(8_000),
      }),
      fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ menu_button: { type: "commands" } }),
        signal: AbortSignal.timeout(8_000),
      }),
    ]);
    return cmdRes.ok && menuRes.ok;
  } catch {
    return false;
  }
}

export async function registerCentralWebhook(origin: string): Promise<boolean> {
  if (process.env.DISABLE_TELEGRAM === "1") return false;
  if (!origin.startsWith("https://")) return false;
  const token = getCentralBotToken();
  if (!token) return false;
  const secret = getCentralWebhookSecret();
  const webhookUrl = `${origin}/api/tg/central/${secret}`;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        allowed_updates: ["message", "callback_query"],
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    void syncCentralBotCommands();
    return Boolean(res.ok && data?.ok);
  } catch {
    return false;
  }
}

/** Cek kode /start login_<code> dari getUpdates (fallback bila webhook belum aktif). */
export async function detectCentralLoginStart(code: string): Promise<{
  chatId: string;
  username: string;
  firstName: string;
} | null> {
  if (process.env.DISABLE_TELEGRAM === "1") return null;
  const token = getCentralBotToken();
  if (!token || !code) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=30&timeout=0`, {
      signal: AbortSignal.timeout(6_000),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: Array<{
        update_id: number;
        message?: {
          text?: string;
          chat?: { id?: number; type?: string };
          from?: { username?: string; first_name?: string };
        };
      }>;
    } | null;
    if (!res.ok || !data?.ok || !Array.isArray(data.result)) return null;
    const matchRe = new RegExp(`^\\/start(?:@\\w+)?\\s+login_${code}\\b`, "i");
    for (let i = data.result.length - 1; i >= 0; i--) {
      const msg = data.result[i]?.message;
      if (!msg?.chat?.id || msg.chat.type !== "private") continue;
      if (matchRe.test((msg.text ?? "").trim())) {
        return {
          chatId: String(msg.chat.id),
          username: msg.from?.username ?? "",
          firstName: msg.from?.first_name ?? "",
        };
      }
    }
  } catch {
    // ignore transient poll errors
  }
  return null;
}

function progressBar(done: number, total: number, size = 8): string {
  if (total <= 0) return "░".repeat(size);
  const filled = Math.max(0, Math.min(size, Math.round((done / total) * size)));
  return "█".repeat(filled) + "░".repeat(size - filled);
}

function normalizeCentralAction(text: string): string {
  const trimmed = text.trim();
  const btnMap: Record<string, string> = {
    "🔥 Garapan": "/garapan",
    "Garapan": "/garapan",
    "📰 Berita": "/berita",
    "Berita": "/berita",
    "📡 Peluang": "/peluang",
    "Peluang": "/peluang",
    "📅 TGE": "/tge",
    "TGE": "/tge",
    "⚡ Streak & Stats": "/streak",
    "Streak & Stats": "/streak",
    "🌐 Buka Web": "/web",
    "Buka Web": "/web",
    "❓ Bantuan": "/help",
    "Bantuan": "/help",
  };
  if (btnMap[trimmed]) return btnMap[trimmed];
  return trimmed.split(/\s+/)[0]?.toLowerCase().replace(/@\w+$/, "") ?? "";
}

function inlineBar(refreshKey: string, webPath = "/app"): CentralReplyMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🔄 Refresh", callback_data: `refresh:${refreshKey}` },
        { text: "🌐 Buka di Web", url: `${WEB_APP_URL}${webPath}` },
      ],
    ],
  };
}

function shortSnippet(raw: string, max = 110): string {
  const clean = raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trim()}…` : clean;
}

export function getCentralUserCount(): number {
  try {
    const row = db
      .prepare("SELECT COUNT(*) AS c FROM workspaces WHERE bot_token_enc = ?")
      .get(CENTRAL_TOKEN_MARKER) as { c: number } | undefined;
    return row?.c ?? 0;
  } catch {
    return 0;
  }
}

/** Bangun balasan command / tombol bot pusat khusus untuk data workspace milik user tersebut. */
export function buildCentralCommandReply(ws: WorkspaceRow, text: string): CentralBotReplyPayload | null {
  const cmd = normalizeCentralAction(text);
  const totalUsers = getCentralUserCount();

  if (cmd === "/stats") {
    const adminCid = process.env.TELEGRAM_CHAT_ID?.trim();
    if (!adminCid || (String(ws.bot_chat_id) !== adminCid && !ws.is_admin)) {
      return null;
    }
    const activeSessions = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT w.id) AS n
           FROM workspaces w JOIN sessions s ON s.workspace_id = w.id
           WHERE w.bot_token_enc = ? AND s.expires_at > datetime('now')`,
        )
        .get(CENTRAL_TOKEN_MARKER) as { n: number }
    ).n;
    const activeBuilders = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT workspace_id) AS n FROM projects
           WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?)`,
        )
        .get(CENTRAL_TOKEN_MARKER) as { n: number }
    ).n;
    const totalProj = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM projects
           WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?)`,
        )
        .get(CENTRAL_TOKEN_MARKER) as { n: number }
    ).n;
    const totalTasks = (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM tasks
           WHERE project_id IN (SELECT id FROM projects WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?))`,
        )
        .get(CENTRAL_TOKEN_MARKER) as { n: number }
    ).n;
    const top = db
      .prepare(
        `SELECT w.label,
                (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id) AS p,
                (SELECT COUNT(*) FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.workspace_id = w.id) AS t
         FROM workspaces w
         WHERE w.bot_token_enc = ?
         ORDER BY p DESC, t DESC
         LIMIT 5`,
      )
      .all(CENTRAL_TOKEN_MARKER) as Array<{ label: string; p: number; t: number }>;
    const newest = db
      .prepare(
        `SELECT label FROM workspaces
         WHERE bot_token_enc = ?
         ORDER BY id DESC LIMIT 5`,
      )
      .all(CENTRAL_TOKEN_MARKER) as Array<{ label: string }>;

    return {
      text: [
        `📊 <b>ADMIN STATS</b>`,
        `• Total pengguna: <b>${totalUsers}</b>`,
        `• Sesi browser aktif: <b>${activeSessions}</b>`,
        `• User udah garap: <b>${activeBuilders}</b>`,
        `• Total garapan / task: <b>${totalProj}</b> / <b>${totalTasks}</b>`,
        ``,
        `<b>Top 5 aktif</b>`,
        ...top.map((r) => `• ${escHtml(r.label)} · ${r.p}p / ${r.t}t`),
        ``,
        `<b>5 terbaru</b>`,
        ...newest.map((r) => `• ${escHtml(r.label)}`),
      ].join("\n"),
      replyMarkup: inlineBar("streak", "/app"),
    };
  }

  if (cmd === "/help") {
    return {
      text: [
        `🤖 <b>AIRDROPTRACKER BOT</b>`,
        `Akun: <b>${escHtml(ws.label)}</b>`,
        `👥 Total pengguna: <b>${totalUsers.toLocaleString("id-ID")}</b>`,
        ``,
        `Pilih tombol di bawah atau ketik <code>/</code>`,
        `• /garapan : progres & checklist harian`,
        `• /berita : update terbaru 3 grup sumber`,
        `• /peluang : peluang airdrop terbaru`,
        `• /tge : jadwal TGE garapan aktif kamu`,
        `• /streak : statistik streak & ringkasan`,
        `• /logoutall : putus semua sesi browser`,
      ].join("\n"),
      replyMarkup: CENTRAL_REPLY_KEYBOARD,
    };
  }

  if (cmd === "/web") {
    return {
      text: `🌐 <b>Buka Dashboard AirdropTracker</b>\n\nPilih halaman yang mau langsung dibuka:`,
      replyMarkup: {
        inline_keyboard: [
          [
            { text: "📰 Berita", url: `${WEB_APP_URL}/app` },
            { text: "📡 Peluang", url: `${WEB_APP_URL}/app?tab=oppo` },
          ],
          [
            { text: "🔥 Garapan Gw", url: `${WEB_APP_URL}/app?tab=today` },
            { text: "🏠 Landing Page", url: `${WEB_APP_URL}/` },
          ],
        ],
      },
    };
  }

  if (cmd === "/garapan") {
    const views = getDashboard("active", ws.id);
    if (views.length === 0) {
      return {
        text: `🔥 <b>GARAPAN KAMU</b>\n\nBelum ada garapan aktif\nBuka menu <b>📡 Peluang</b> atau tambah lewat web ya`,
        replyMarkup: {
          inline_keyboard: [
            [
              { text: "📡 Lihat Peluang", callback_data: "refresh:peluang" },
              { text: "🌐 Buka Web", url: `${WEB_APP_URL}/app?tab=oppo` },
            ],
          ],
        },
      };
    }
    let totalDone = 0;
    let totalTasks = 0;
    for (const p of views) {
      totalDone += p.tasks.filter((t) => t.doneToday).length;
      totalTasks += p.tasks.length;
    }
    const lines: string[] = [
      `🔥 <b>GARAPAN HARI INI</b>  (${totalDone}/${totalTasks} selesai)`,
      `<code>${progressBar(totalDone, totalTasks, 12)}</code>`,
      ``,
    ];
    for (const p of views.slice(0, 10)) {
      const done = p.tasks.filter((t) => t.doneToday).length;
      const tot = p.tasks.length;
      const streak = p.streakDays > 0 ? ` · 🔥${p.streakDays}h` : "";
      lines.push(`📌 <b>${escHtml(p.name)}</b>`);
      lines.push(`<code>${progressBar(done, tot, 8)}</code> ${done}/${tot}${streak}`);
      for (const t of p.tasks.slice(0, 4)) {
        lines.push(`${t.doneToday ? "🟢" : "⚪"} ${escHtml(t.title)}`);
      }
      if (tot > 4) lines.push(`<i>…+${tot - 4} task lain</i>`);
      lines.push(``);
    }
    return {
      text: lines.join("\n").trim(),
      replyMarkup: inlineBar("garapan", "/app?tab=today"),
    };
  }

  if (cmd === "/berita") {
    const allowedList = "'airdropfind','airdropasc','bangpateng_airdrop'";
    const rows = db
      .prepare(
        `SELECT chat, text, link, COALESCE(date, created_at) AS ts
         FROM tg_messages
         WHERE lower(chat) IN (${allowedList})
           AND trim(COALESCE(text, '')) != ''
           AND length(trim(text)) >= 55
         ORDER BY COALESCE(date, created_at) DESC, id DESC
         LIMIT 20`,
      )
      .all() as Array<{ chat: string; text: string; link: string; ts: string }>;
    const items = rows.slice(0, 6);
    if (items.length === 0) {
      return {
        text: `📰 Belum ada berita baru dari 3 grup sumber`,
        replyMarkup: inlineBar("berita", "/app"),
      };
    }
    const lines: string[] = [`📰 <b>BERITA TERBARU · 3 GRUP</b>`, ``];
    for (const r of items) {
      const grp = canonicalTgGroupLabel(r.chat);
      const snip = shortSnippet(r.text, 115);
      lines.push(`• <b>${escHtml(grp)}</b>`);
      lines.push(`  ${escHtml(snip || "Update baru")}`);
      if (r.link) lines.push(`  <a href="${escHtml(r.link)}">buka pesan asli ↗</a>`);
      lines.push(``);
    }
    return {
      text: lines.join("\n").trim(),
      replyMarkup: inlineBar("berita", "/app"),
    };
  }

  if (cmd === "/peluang" || cmd === "/saran") {
    const rows = db
      .prepare(
        `SELECT name, title, tier, quest_type, url, link, source
         FROM opportunities
         WHERE created_at >= datetime('now', '-120 days')
         ORDER BY CASE tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END, created_at DESC
         LIMIT 25`,
      )
      .all() as Array<{
      name: string;
      title: string;
      tier: string;
      quest_type: string;
      url: string;
      link: string;
      source: string;
    }>;
    const filtered = rows.filter((r) => isAllowedTgSource(r.source)).slice(0, 6);
    if (filtered.length === 0) {
      return {
        text: `📡 Belum ada peluang baru`,
        replyMarkup: inlineBar("peluang", "/app?tab=oppo"),
      };
    }
    const lines: string[] = [`📡 <b>PELUANG PILIHAN (TIER S/A)</b>`, ``];
    for (const o of filtered) {
      const label = o.name || o.title.slice(0, 40);
      const grp = canonicalTgGroupLabel(o.source);
      const tierBadge = o.tier === "S" ? "🔥 S" : o.tier === "A" ? "⭐ A" : escHtml(o.tier || "B");
      lines.push(`• <b>[${tierBadge}] ${escHtml(label)}</b> <i>· ${escHtml(grp)}</i>`);
      const links: string[] = [];
      if (o.url) links.push(`<a href="${escHtml(o.url)}">situs ↗</a>`);
      if (o.link) links.push(`<a href="${escHtml(o.link)}">pesan tg ↗</a>`);
      if (links.length > 0) lines.push(`  ${links.join("  ·  ")}`);
    }
    return {
      text: lines.join("\n"),
      replyMarkup: inlineBar("peluang", "/app?tab=oppo"),
    };
  }

  if (cmd === "/tge") {
    const rows = db
      .prepare(
        `SELECT t.tge_date, t.name AS event_name, p.name
         FROM tge_events t
         JOIN projects p ON p.id = t.project_id
         WHERE p.workspace_id = ? AND p.status = 'active' AND t.status = 'new'
         ORDER BY CASE WHEN t.tge_date IS NULL THEN 1 ELSE 0 END, t.tge_date ASC
         LIMIT 8`,
      )
      .all(ws.id) as Array<{ tge_date: string | null; event_name: string; name: string }>;
    if (rows.length === 0) {
      return {
        text: `📅 <b>RADAR TGE KAMU</b>\n\nBelum ada jadwal TGE untuk garapan aktif kamu`,
        replyMarkup: inlineBar("tge", "/app?tab=today"),
      };
    }
    return {
      text: [
        `📅 <b>RADAR TGE KAMU</b>`,
        ``,
        ...rows.map((r) => `• <b>${escHtml(r.name)}</b> · ${escHtml(r.tge_date || "TBA")}`),
      ].join("\n"),
      replyMarkup: inlineBar("tge", "/app?tab=today"),
    };
  }

  if (cmd === "/streak") {
    const views = getDashboard("active", ws.id);
    let totalDone = 0;
    let totalTasks = 0;
    let bestStreak = 0;
    for (const p of views) {
      totalDone += p.tasks.filter((t) => t.doneToday).length;
      totalTasks += p.tasks.length;
      if (p.streakDays > bestStreak) bestStreak = p.streakDays;
    }
    const pct = totalTasks > 0 ? Math.round((totalDone / totalTasks) * 100) : 0;
    const tgeCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM tge_events t
           JOIN projects p ON p.id = t.project_id
           WHERE p.workspace_id = ? AND p.status = 'active' AND t.status = 'new'`,
        )
        .get(ws.id) as { c: number }
    ).c;
    return {
      text: [
        `⚡ <b>STATISTIK KAMU</b>`,
        `Akun: <b>${escHtml(ws.label)}</b>`,
        ``,
        `<code>${progressBar(totalDone, totalTasks, 12)}</code> <b>${pct}%</b>`,
        `• Task hari ini: <b>${totalDone}/${totalTasks}</b>`,
        `• Project aktif: <b>${views.length}</b>`,
        `• Streak tertinggi: <b>${bestStreak} hari</b>`,
        `• Jadwal TGE: <b>${tgeCount}</b>`,
        `• 👥 Total pengguna: <b>${totalUsers.toLocaleString("id-ID")}</b>`,
      ].join("\n"),
      replyMarkup: inlineBar("streak", "/app?tab=today"),
    };
  }

  if (cmd === "/logoutall") {
    const n = revokeAllSessions(ws.id);
    return {
      text: `🔒 <b>${n} sesi browser aktif</b> udah diputus\n\nKapan pun mau masuk lagi, klik <b>Masuk dengan Telegram</b> di website`,
      replyMarkup: {
        inline_keyboard: [[{ text: "🔐 Login Lagi", url: `${WEB_APP_URL}/login` }]],
      },
    };
  }

  return null;
}
