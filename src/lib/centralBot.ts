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

export async function sendCentralMessage(chatId: string | number, text: string): Promise<number | null> {
  if (process.env.DISABLE_TELEGRAM === "1") return null;
  const token = getCentralBotToken();
  if (!token || !chatId || String(chatId).startsWith("local_")) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; result?: { message_id?: number } } | null;
    if (!res.ok || !data?.ok) return null;
    return data.result?.message_id ?? null;
  } catch {
    return null;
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
      body: JSON.stringify({ url: webhookUrl, allowed_updates: ["message"] }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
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

/** Bangun balasan command bot pusat khusus untuk data workspace milik user tersebut. */
export function buildCentralCommandReply(ws: WorkspaceRow, text: string): string | null {
  const cmd = text.trim().split(/\s+/)[0]?.toLowerCase().replace(/@\w+$/, "") ?? "";

  if (cmd === "/help") {
    return [
      `🤖 <b>AIRDROPTRACKER BOT</b>`,
      ``,
      `/garapan — cek progres garapan lo hari ini`,
      `/saran — peluang terbaru dari 3 grup sumber`,
      `/tge — jadwal TGE garapan aktif lo`,
      `/logoutall — putus semua sesi browser`,
      `/help — daftar perintah`,
    ].join("\n");
  }

  if (cmd === "/garapan") {
    const views = getDashboard("active", ws.id);
    if (views.length === 0) {
      return `🔥 <b>GARAPAN LO</b>\n\nBelum ada garapan aktif — tambah dulu di web ya!`;
    }
    const lines: string[] = [`🔥 <b>GARAPAN LO HARI INI</b>`, ``];
    for (const p of views.slice(0, 12)) {
      const done = p.tasks.filter((t) => t.doneToday).length;
      const tot = p.tasks.length;
      const streak = p.streakDays > 0 ? ` · 🔥${p.streakDays}h` : "";
      lines.push(`📌 <b>${escHtml(p.name)}</b>`);
      lines.push(`<code>${progressBar(done, tot)}</code> ${done}/${tot}${streak}`);
      for (const t of p.tasks.slice(0, 5)) {
        lines.push(`${t.doneToday ? "🟢" : "🔴"} ${escHtml(t.title)}`);
      }
      if (tot > 5) lines.push(`<i>…+${tot - 5} task lain</i>`);
      lines.push(``);
    }
    return lines.join("\n").trim();
  }

  if (cmd === "/saran") {
    const rows = db
      .prepare(
        `SELECT name, title, tier, quest_type, url, link, source
         FROM opportunities
         WHERE created_at >= datetime('now', '-120 days')
         ORDER BY created_at DESC, CASE tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
         LIMIT 20`,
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
    if (filtered.length === 0) return `📡 Belum ada peluang baru.`;
    const lines: string[] = [`📡 <b>PELUANG TERBARU</b>`, ``];
    for (const o of filtered) {
      const label = o.name || o.title.slice(0, 40);
      const grp = canonicalTgGroupLabel(o.source);
      lines.push(`• <b>[${escHtml(o.tier || "B")}] ${escHtml(label)}</b> <i>(${escHtml(grp)})</i>`);
      if (o.url) lines.push(`  🔗 ${escHtml(o.url)}`);
      if (o.link) lines.push(`  💬 ${escHtml(o.link)}`);
    }
    return lines.join("\n");
  }

  if (cmd === "/tge") {
    const rows = db
      .prepare(
        `SELECT t.tge_date, t.title, p.name
         FROM tge_events t
         JOIN projects p ON p.id = t.project_id
         WHERE p.workspace_id = ? AND p.status = 'active' AND t.status = 'new'
         ORDER BY CASE WHEN t.tge_date IS NULL THEN 1 ELSE 0 END, t.tge_date ASC
         LIMIT 8`,
      )
      .all(ws.id) as Array<{ tge_date: string | null; title: string; name: string }>;
    if (rows.length === 0) return `📅 Belum ada jadwal TGE untuk garapan aktif lo.`;
    return [`📅 <b>RADAR TGE LO</b>`, ``, ...rows.map((r) => `• <b>${escHtml(r.name)}</b> — ${escHtml(r.tge_date || "TBA")}`)].join("\n");
  }

  if (cmd === "/logoutall") {
    const n = revokeAllSessions(ws.id);
    return `🔒 <b>${n} sesi perangkat aktif</b> udah diputus. Buka web & klik <b>Masuk dengan Telegram</b> lagi buat login.`;
  }

  return null;
}
