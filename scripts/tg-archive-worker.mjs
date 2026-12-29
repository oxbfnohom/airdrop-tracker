#!/usr/bin/env node
/**
 * Standalone decoupled Telegram 3-group archive worker.
 *
 * Designed to run via cron / systemd timer every 5-10 minutes and EXIT
 * immediately after finishing so 24/7 idle RAM = 0 MB.
 *
 * Scope & responsibilities:
 * - Strictly allowlists the 3 official groups from src/lib/tgSources.ts:
 *     airdropfind         -> Airdrop Finder
 *     bangpateng_airdrop  -> BANG PATENG | AIRDROP
 *     airdropasc          -> AIRDROP ASC
 * - Uses a PID/timestamp lockfile (data/.tg-archive.lock) to guarantee zero overlap.
 * - Handles FLOOD_WAIT cleanly (sleeps once if <= 60s, otherwise aborts cleanly).
 * - Writes messages directly into `tg_messages` (365-day retention).
 * - Also inserts deterministic, zero-LLM news_items entries for substantive posts
 *   (>= 55 chars, non-recap, non-service) so the live news feed stays fresh even
 *   when the Next.js scheduler is turned off.
 * - Out of scope here (kept separate from archive ingestion): LLM opportunity
 *   vetting, claim verification, TGE LLM extraction, and photo OCR.
 *
 * Never logs session strings, API hashes, tokens, or secrets.
 */

import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";

const ALLOWED_TG_GROUPS = Object.freeze([
  { username: "airdropfind", label: "Airdrop Finder" },
  { username: "bangpateng_airdrop", label: "BANG PATENG | AIRDROP" },
  { username: "airdropasc", label: "AIRDROP ASC" },
]);

const ALLOWED_MAP = new Map(ALLOWED_TG_GROUPS.map((g) => [g.username, g.label]));
const ALLOWED_SQL_IN = ALLOWED_TG_GROUPS.map((g) => `'${g.username}'`).join(",");
const STALE_LOCK_MS = 15 * 60 * 1000;
const RETENTION_MS = 365 * 24 * 3600 * 1000;
const MAX_FLOOD_WAIT_SECS = 60;

const NEWS_KEYWORDS = [
  ["tge", /\b(tge|token generation|genesis sale|launchpool)\b/i],
  ["snapshot", /\bsnapshot\b/i],
  ["mainnet", /\bmainnet( launch| beta| live| migration)?\b/i],
  ["listing", /\b(listing|lists? \$|will list|perpetual)\b/i],
  ["claim", /\b(claim|airdrop (is )?live|airdrop open|check eligibility)\b/i],
  ["deadline", /\b(deadline|last chance|ends? (in|on)|closes?)\b/i],
  ["tokenomics", /\b(tokenomics|token allocation|supply|allocation|emission|vesting|unlock schedule|airdrop %)\b/i],
  ["funding", /\b(raised|funding|seed round|series [abc]|investment|led by|strategic round)\b/i],
];

const IMPORTANT_RE =
  /\b(tge|snapshot|mainnet|listing|claim|deadline|bybit|okx|kucoin|gate\.io|bitget|tutup|allocation|airdrop (?:is )?live|eligibility)\b/i;

const RECAP_RE =
  /\b(daily\s+recap|mint\s+today|weekly\s+recap|rangkuman\s+hari|recap\s+hari\s+ini|rekap\s+garapan)\b/i;

function printHelp() {
  console.log(`Usage: node scripts/tg-archive-worker.mjs [options]

Options:
  --limit <n>    Messages to fetch per allowed group (default: 40, max: 500)
  --db <path>    SQLite database path (default: data/airdrop.db)
  --lock <path>  Lockfile path (default: data/.tg-archive.lock)
  --dry-run      Fetch and scan only; do not write to database
  --help, -h     Show this help message and exit`);
}

function parseArgs(argv) {
  const opts = {
    limit: 40,
    dbPath: path.resolve(process.cwd(), "data", "airdrop.db"),
    lockPath: path.resolve(process.cwd(), "data", ".tg-archive.lock"),
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--limit" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1) {
        opts.limit = Math.min(500, Math.floor(n));
      }
    } else if (arg === "--db" && argv[i + 1]) {
      opts.dbPath = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === "--lock" && argv[i + 1]) {
      opts.lockPath = path.resolve(process.cwd(), argv[++i]);
    }
  }
  return opts;
}

function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // ignore unreadable env file
  }
}

function acquireLock(lockPath) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      const payload = JSON.stringify({ pid: process.pid, startedAt: Date.now() });
      fs.writeFileSync(fd, payload, "utf8");
      fs.closeSync(fd);
      return true;
    } catch (err) {
      if (err && err.code !== "EEXIST") throw err;
      try {
        const raw = fs.readFileSync(lockPath, "utf8");
        const parsed = JSON.parse(raw);
        const age = Date.now() - Number(parsed.startedAt || 0);
        if (Number.isFinite(age) && age > STALE_LOCK_MS) {
          console.log(`[tg-archive-worker] clearing stale lock (${Math.round(age / 60000)}m old)`);
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        // Corrupt lockfile: treat as stale and clear if older than threshold
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {
          continue;
        }
      }
      return false;
    }
  }
  return false;
}

function releaseLock(lockPath) {
  try {
    if (!fs.existsSync(lockPath)) return;
    const raw = fs.readFileSync(lockPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && parsed.pid === process.pid) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore
    }
  }
}

function normalizeUsername(raw) {
  return String(raw || "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
}

function extractFloodWaitSeconds(err) {
  if (!err) return 0;
  if (typeof err.seconds === "number" && err.seconds > 0) return err.seconds;
  const msg = String(err.errorMessage || err.message || "");
  const m = msg.match(/FLOOD_WAIT_(\d+)/i);
  return m ? Number(m[1]) : 0;
}

function cleanTitle(text) {
  return text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function classifyNewsCategory(text) {
  for (const [cat, re] of NEWS_KEYWORDS) {
    if (re.test(text)) return cat;
  }
  return "other";
}

function toWibDay(date) {
  const wib = new Date(date.getTime() + 7 * 3600 * 1000);
  return wib.toISOString().slice(0, 10);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchGroupMessagesWithFloodGuard(client, entity, limit) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await client.getMessages(entity, { limit });
    } catch (err) {
      const waitSecs = extractFloodWaitSeconds(err);
      if (waitSecs > 0) {
        if (waitSecs > MAX_FLOOD_WAIT_SECS || attempt === 1) {
          console.warn(`[tg-archive-worker] FLOOD_WAIT ${waitSecs}s exceeds safe cap, aborting group cleanly`);
          return null;
        }
        console.warn(`[tg-archive-worker] FLOOD_WAIT ${waitSecs}s, sleeping once before retry`);
        await sleep((waitSecs + 1) * 1000);
        continue;
      }
      const code = err && (err.errorMessage || err.code || "fetch_error");
      console.warn(`[tg-archive-worker] fetch skipped: ${String(code).slice(0, 64)}`);
      return [];
    }
  }
  return [];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return 0;
  }

  loadEnvFile(path.resolve(process.cwd(), ".env.local"));
  loadEnvFile(path.resolve(process.cwd(), ".env"));

  if (process.env.DISABLE_TELEGRAM === "1") {
    console.log("[tg-archive-worker] DISABLE_TELEGRAM=1, exiting");
    return 0;
  }

  const apiId = Number(process.env.TG_API_ID || 0);
  const apiHash = String(process.env.TG_API_HASH || "").trim();
  if (!apiId || !apiHash) {
    console.log("[tg-archive-worker] TG_API_ID/TG_API_HASH unset, exiting");
    return 0;
  }

  if (!fs.existsSync(opts.dbPath)) {
    console.warn(`[tg-archive-worker] database not found at ${opts.dbPath}, exiting`);
    return 0;
  }

  if (!acquireLock(opts.lockPath)) {
    console.log("[tg-archive-worker] another run is active, skipping");
    return 0;
  }

  let db = null;
  let client = null;
  try {
    db = new Database(opts.dbPath, { readonly: opts.dryRun });
    db.pragma("busy_timeout = 5000");

    const row = db
      .prepare("SELECT value FROM settings WHERE key = 'tg_user_session'")
      .get();
    const savedSession = row && typeof row.value === "string" ? row.value.trim() : "";
    if (!savedSession) {
      console.log("[tg-archive-worker] no saved user session in settings, exiting");
      return 0;
    }

    client = new TelegramClient(new StringSession(savedSession), apiId, apiHash, {
      connectionRetries: 2,
      requestRetries: 2,
    });
    await client.connect();

    const authorized = await client.isUserAuthorized();
    if (!authorized) {
      console.warn("[tg-archive-worker] saved Telegram session is not authorized, exiting");
      return 0;
    }

    const dialogs = await client.getDialogs({ limit: 200 });
    const cutoffMs = Date.now() - RETENTION_MS;
    const collected = [];
    let groupsMatched = 0;

    for (const d of dialogs) {
      const entity = d.entity;
      if (!entity || entity.className === "User") continue;
      const username = normalizeUsername(entity.username);
      const groupTitle = ALLOWED_MAP.get(username);
      if (!groupTitle) continue;

      groupsMatched++;
      const msgs = await fetchGroupMessagesWithFloodGuard(client, entity, opts.limit);
      if (msgs === null) {
        // Flood wait exceeded cap: stop fetching more groups cleanly
        break;
      }

      for (const m of msgs) {
        const text = String(m.message || "").trim();
        const hasPhoto = Boolean(m.photo && m.photo.id);
        if (!text && !hasPhoto) continue;
        const msgDate = m.date ? new Date(m.date * 1000) : new Date();
        if (msgDate.getTime() < cutoffMs) continue;
        const link = `https://t.me/${username}/${m.id}`;
        const reactions =
          m.reactions && Array.isArray(m.reactions.results)
            ? m.reactions.results.reduce((sum, r) => sum + (Number(r.count) || 0), 0)
            : 0;
        const replies = m.replies && Number(m.replies.replies) ? Number(m.replies.replies) : 0;

        collected.push({
          chat: username,
          chatTitle: groupTitle,
          text,
          link,
          date: msgDate,
          dateSql: msgDate.toISOString().replace("T", " ").slice(0, 19),
          reactions,
          replies,
        });
      }
    }

    if (opts.dryRun) {
      const newsCandidates = collected.filter(
        (m) =>
          m.text.length >= 55 &&
          !/^Channel (created|name was changed)/i.test(m.text) &&
          !RECAP_RE.test(m.text.slice(0, 260)),
      ).length;
      console.log(
        `[tg-archive-worker] dry-run ok: groups=${groupsMatched} scanned=${collected.length} news_candidates=${newsCandidates}`,
      );
      return 0;
    }

    const upsertMsg = db.prepare(
      `INSERT INTO tg_messages (chat, chat_title, text, link, date, reactions, replies)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(link) DO UPDATE SET
         reactions = excluded.reactions,
         replies = excluded.replies,
         text = CASE WHEN trim(COALESCE(tg_messages.text, '')) = '' THEN excluded.text ELSE tg_messages.text END`,
    );

    const insertNews = db.prepare(
      `INSERT OR IGNORE INTO news_items (project_id, source, title, url, body, category, important, day)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)`,
    );

    let msgChanges = 0;
    let newsChanges = 0;

    const tx = db.transaction((items) => {
      for (const m of items) {
        const res = upsertMsg.run(
          m.chat,
          m.chatTitle,
          m.text,
          m.link,
          m.dateSql,
          m.reactions,
          m.replies,
        );
        msgChanges += res.changes;

        // Deterministic news extraction for substantive non-recap posts
        if (
          m.text.length >= 55 &&
          !/^Channel (created|name was changed)/i.test(m.text) &&
          !RECAP_RE.test(m.text.slice(0, 260))
        ) {
          const title = cleanTitle(m.text) || m.chatTitle;
          const cat = classifyNewsCategory(m.text);
          const important = IMPORTANT_RE.test(m.text) ? 1 : 0;
          const day = toWibDay(m.date);
          const nres = insertNews.run(
            `tg:${m.chatTitle}`,
            title,
            m.link,
            m.text.slice(0, 700),
            cat,
            important,
            day,
          );
          newsChanges += nres.changes;
        }
      }
    });
    tx(collected);

    const cutLeak = db
      .prepare(`DELETE FROM tg_messages WHERE lower(chat) NOT IN (${ALLOWED_SQL_IN})`)
      .run().changes;
    const cutOld = db
      .prepare("DELETE FROM tg_messages WHERE date IS NULL OR datetime(date) < datetime('now', '-365 days')")
      .run().changes;

    console.log(
      `[tg-archive-worker] ok: groups=${groupsMatched} scanned=${collected.length} msg_changes=${msgChanges} news_added=${newsChanges} pruned=${cutLeak + cutOld}`,
    );
    return 0;
  } finally {
    if (client) {
      try {
        await client.destroy();
      } catch {
        // ignore client shutdown errors
      }
    }
    if (db) {
      try {
        db.close();
      } catch {
        // ignore db close errors
      }
    }
    releaseLock(opts.lockPath);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err) => {
    const safeMsg = err && err.message ? String(err.message).slice(0, 120) : "unknown_error";
    console.error(`[tg-archive-worker] error: ${safeMsg}`);
    process.exit(1);
  });
