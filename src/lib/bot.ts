import db from "./db";
import { actOnOpportunity } from "./adoptOpp";
import { pollNews } from "./news";
import { syncAllProjectsFromArchive } from "./taskSync";
import { ALLOWED_TG_GROUPS, ALLOWED_TG_SQL_IN } from "./tgSources";
import { CATEGORY_BY_KEY, type Category } from "./types";
import {
  answerCallbackQuery,
  deleteMessage,
  deleteWebhook,
  editMessageText,
  getUpdates,
  registerBotCommands,
  sendToChat,
  telegramConfigured,
} from "./telegram";
import { buildGarapanPendingText, buildSaranText } from "./tracker";

declare global {
  var __bot_started: boolean | undefined;
}

const HELP = [
  "🤖 <b>COMMAND TRACKER</b>",
  "",
  "/garapan — cek garapan lo yang belum dikerjakan hari ini + info TGE",
  "/saran — saran airdrop terbaru dari 3 grup sumber",
  "/sync — scan ulang 3 grup Telegram & gabungkan task ke semua garapan",
  "/grup — cek 3 grup Telegram sumber yang terkunci",
  "/tge — radar TGE/listing 30 hari ke depan",
  "/help — daftar command ini",
].join("\n");

/** Status 3 grup Telegram yang dikunci sebagai sumber resmi tracker. */
function buildGrupText(): string {
  const counts = new Map<string, number>();
  for (const r of db
    .prepare(
      `SELECT lower(chat) AS chat, COUNT(*) AS cnt FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})
       GROUP BY lower(chat)`,
    )
    .all() as Array<{ chat: string; cnt: number }>) {
    counts.set(r.chat, r.cnt);
  }
  const lines = ALLOWED_TG_GROUPS.map(
    (g, i) => `${i + 1}. <b>${escCmd(g.label)}</b> (<code>@${g.username}</code>) — ${counts.get(g.username) ?? 0} pesan`,
  );
  return [
    "🔒 <b>SUMBER GRUP TELEGRAM TERKUNCI (3 GRUP)</b>",
    "",
    ...lines,
    "",
    "<i>Chat pribadi, bot lain, &amp; grup selain 3 di atas otomatis diblokir.</i>",
  ].join("\n");
}

/** Radar TGE dari HP — semua event yang ke-track (bukan cuma project sendiri). */
function buildTgeText(): string {
  const rows = db
    .prepare(
      `SELECT name, tge_date, note, link, project_id FROM tge_events
       WHERE tge_date IS NOT NULL AND tge_date >= date('now', 'localtime')
         AND tge_date <= date('now', 'localtime', '+30 days')
       ORDER BY tge_date ASC LIMIT 15`,
    )
    .all() as Array<{ name: string; tge_date: string; note: string; link: string; project_id: number | null }>;
  if (rows.length === 0) {
    return "Gak ada TGE yang ke-track 30 hari ke depan.\nMuncul otomatis dari 3 grup finder.";
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lines = rows.map((r) => {
    const d = Math.round((new Date(`${r.tge_date}T00:00:00`).getTime() - today.getTime()) / 86_400_000);
    const label = d === 0 ? "🔴 HARI INI" : d === 1 ? "🟠 BESOK" : `H-${d}`;
    const mine = r.project_id ? " 🎯" : "";
    return `• <b>${escCmd(r.name)}</b>${mine} — ${r.tge_date} (${label})${r.link ? `\n  ${r.link}` : ""}`;
  });
  return `⏰ <b>RADAR TGE 30 HARI</b>\n\n${lines.join("\n")}\n\n🎯 = garapan lo sendiri.`;
}

async function handleCommand(raw: string, chatId: number): Promise<void> {
  const cmd = raw
    .trim()
    .toLowerCase()
    .replace(/^\//, "")
    .split(/[@\s]/)[0];

  if (cmd === "sync") {
    await sendToChat(chatId, "🔄 <b>Sinkronisasi 3 grup Telegram…</b>\n<i>Tarik pesan terbaru &amp; gabungkan task ke semua garapan.</i>");
    const pollInserted = await pollNews().catch(() => 0);
    const synced = syncAllProjectsFromArchive({ pruneWrongNews: true });
    const totalTasks = synced.reduce((n, s) => n + s.tasksAdded.length, 0);
    const totalNews = synced.reduce((n, s) => n + s.newsAdded, 0) + pollInserted;
    const updatedList = synced
      .filter((s) => s.tasksAdded.length > 0)
      .map((s) => `• <b>${escCmd(s.name)}</b> (+${s.tasksAdded.length} task)`);
    const summary = [
      "✅ <b>SINKRONISASI SELESAI</b>",
      `Sumber: <b>3 grup terkunci</b>`,
      `• +${totalNews} update berita/peluang`,
      `• +${totalTasks} task baru tergabung`,
      ...(updatedList.length > 0 ? ["", ...updatedList] : ["", "<i>Semua task garapan udah up-to-date.</i>"]),
    ].join("\n");
    await sendToChat(chatId, summary);
    return;
  }

  let reply: string;
  if (cmd === "garapan") reply = buildGarapanPendingText();
  else if (cmd === "saran") reply = buildSaranText();
  else if (cmd === "grup") reply = buildGrupText();
  else if (cmd === "tge") reply = buildTgeText();
  else if (cmd === "help" || cmd === "start") reply = HELP;
  else reply = `Command <code>${escCmd(cmd)}</code> gak dikenal.\n\n${HELP}`;
  await sendToChat(chatId, reply);
}

/**
 * Tombol Garap/Lewati di notifikasi Peluang.
 * Format data: "opp:garap:<id>" / "opp:lewat:<id>" — id = peluang di database.
 * Garap → jadi project di kategori yang tepat + langsung gabungkan task dari 3 grup!
 * Lewati → kartu hilang dari web + pesan Telegram kehapus.
 */
async function handleOppCallback(data: string, cbId: string, messageId: number | undefined): Promise<void> {
  const [, verb, rawId] = data.split(":");
  const id = Number(rawId);
  if (!id) return void answerCallbackQuery(cbId, "Peluang gak ketemu.");
  const action = verb === "garap" ? "adopt" : verb === "lewat" ? "dismiss" : null;
  if (!action) return void answerCallbackQuery(cbId, "Tombol gak dikenal.");

  const r = await actOnOpportunity(id, action).catch(() => ({ ok: false, status: 500, category: undefined, tasksAdded: undefined }));
  if (!r.ok) return void answerCallbackQuery(cbId, "Gagal — cek di web.");

  if (action === "dismiss") {
    if (messageId) await deleteMessage(messageId);
    await answerCallbackQuery(cbId, "Dilewati — kartunya dihapus.");
    return;
  }

  const name = (
    db.prepare("SELECT name FROM opportunities WHERE id = ?").get(id) as { name: string } | undefined
  )?.name;
  const catLabel = r.category ? (CATEGORY_BY_KEY[r.category as Category]?.label ?? r.category) : "Garapan";
  const taskLines =
    r.tasksAdded && r.tasksAdded.length > 0
      ? `\n\n<blockquote>${r.tasksAdded.slice(0, 5).map((t) => `• ${escCmd(t)}`).join("\n")}</blockquote>`
      : "\n<i>tercatat di web, auto di-riset &amp; sinkron 3 grup.</i>";

  await answerCallbackQuery(cbId, `Masuk ${catLabel} ✓`);
  if (messageId) {
    await editMessageText(
      messageId,
      `✅ <b>masuk garapan (${escCmd(catLabel)})</b>${name ? ` — <b>${escCmd(name)}</b>` : ""}${taskLines}`,
    );
  }
}

function escCmd(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Long-poll getUpdates — nerima command + tombol dari chat lo doang (lain diabaikan).
 * Offset disimpen di settings biar aman pas restart (command gak kebolak-balik).
 */
export function startBotPolling(): void {
  if (!telegramConfigured() || globalThis.__bot_started) return;

  const centralActive =
    Boolean(process.env.CENTRAL_BOT_TOKEN?.trim()) ||
    (Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()) && process.env.NODE_ENV === "production");
  if (process.env.DISABLE_BOT_POLLING === "1" || centralActive) {
    globalThis.__bot_started = true;
    console.log("[bot] legacy polling disabled — central bot webhook handles updates");
    return;
  }

  globalThis.__bot_started = true;

  const allowedChat = process.env.TELEGRAM_CHAT_ID || "";
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'bot_update_offset'").get() as
    | { value: string }
    | undefined;
  let offset = Number(stored?.value ?? 0) || 0;

  console.log("[bot] command polling started (/garapan, /saran, /sync, /grup, /tge, /help + tombol peluang)");
  void deleteWebhook(); // kalau webhook kepasang, getUpdates 409 selamanya
  void registerBotCommands();

  void (async function loop() {
    while (true) {
      const updates = await getUpdates(offset, 25);
      if (updates === null) {
        await new Promise((r) => setTimeout(r, 10_000));
        continue;
      }
      for (const u of updates) {
        offset = u.update_id + 1;
        db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('bot_update_offset', ?)").run(String(offset));
        const cb = u.callback_query;
        if (cb?.data?.startsWith("opp:")) {
          if (allowedChat && String(cb.from?.id ?? "") !== allowedChat) {
            await answerCallbackQuery(cb.id, "Bukan buat lo 😄");
            continue;
          }
          try {
            await handleOppCallback(cb.data, cb.id, cb.message?.message_id);
          } catch (e) {
            console.error("[bot] tombol peluang gagal:", e);
            await answerCallbackQuery(cb.id, "Gagal — cek di web.");
          }
          continue;
        }
        const msg = u.message;
        if (!msg?.text) continue;
        if (String(msg.chat.id) !== allowedChat) continue; // cuma chat lo yang dibales
        try {
          await handleCommand(msg.text, msg.chat.id);
        } catch (e) {
          console.error("[bot] handleCommand gagal:", e);
        }
      }
    }
  })();
}
