import { NextResponse } from "next/server";
import db from "@/lib/db";
import {
  canonicalCampaignKey,
  cleanOpportunityName,
  isGenericHostName,
  isRecapOrDigestText,
  resolveBestOpportunityUrl,
} from "@/lib/adoptOpp";
import { isDuplicateNewsItem } from "@/lib/taskSync";
import {
  ALLOWED_TG_SQL_IN,
  canonicalTgGroupLabel,
  isAllowedTgChat,
  isAllowedTgSource,
  normalizeTgUsername,
} from "@/lib/tgSources";
import { getCurrentWorkspaceId } from "@/lib/workspaceAuth";

interface NewsSourceRef {
  group: string;
  username: string;
  link: string;
  date: string;
}

interface RawNewsRow {
  id: number;
  project_id: number | null;
  project_name: string | null;
  source: string;
  title: string;
  url: string;
  body: string;
  category: string;
  important: number;
  day: string;
  created_at: string;
}

interface RawTgMsgRow {
  id: number;
  chat: string;
  chat_title: string;
  text: string;
  link: string;
  date: string;
  created_at: string;
  reactions: number;
  replies: number;
}

export interface MergedNewsItem {
  id: number;
  project_id: number | null;
  project_name: string | null;
  source: string;
  sources: NewsSourceRef[];
  title: string;
  url: string;
  action_url: string;
  body: string;
  category: string;
  important: number;
  reactions: number;
  replies: number;
  day: string;
  created_at: string;
}

const INFO_KEYWORD_RE =
  /\b(tge|snapshot|listing|listed|claim|checker|eligib\w*|deadline|mainnet|testnet|waitlist|whitelist|airdrop|reward|tokenomics|funding|raised|seed|vesting|update|resubmit|launch|mint|freemint|live|register|quest|task|point|points|bonus|giveaway|alert|warning|important|pengumuman|info|cek|garap|buka|tutup|selesai|akhir)\b/i;

const URL_RE = /https?:\/\/[^\s<>"'`)\]]+/i;

function classifyTgNews(text: string): { category: string; important: number } {
  const s = text.toLowerCase();
  if (/\b(tge|token\s+generation)\b/.test(s)) return { category: "tge", important: 1 };
  if (/\bsnapshot\b/.test(s)) return { category: "snapshot", important: 1 };
  if (/\b(listing|listed\s+on|binance\s+alpha|bybit|okx|kucoin|gate\.io|bitget)\b/.test(s)) {
    return { category: "listing", important: 1 };
  }
  if (/\b(claim|checker|eligib|allocation|alokasi)\b/.test(s)) return { category: "claim", important: 1 };
  if (/\b(deadline|last\s+day|ends?\s+(?:in|today|tomorrow)|hari\s+terakhir|tutup)\b/.test(s)) {
    return { category: "deadline", important: 1 };
  }
  if (/\b(mainnet|live\s+on\s+mainnet)\b/.test(s)) return { category: "mainnet", important: 1 };
  if (/\b(raised|funding|seed\s+round|series\s+[abc]|investor|backed\s+by)\b/.test(s)) {
    return { category: "funding", important: 0 };
  }
  if (/\b(tokenomics|vesting|total\s+supply|allocation)\b/.test(s)) {
    return { category: "tokenomics", important: 0 };
  }
  if (/\b(waitlist|whitelist|early\s+access)\b/.test(s)) return { category: "waitlist", important: 0 };
  if (/\b(testnet|faucet|devnet)\b/.test(s)) return { category: "testnet", important: 0 };
  return { category: "other", important: 0 };
}

function extractHeadline(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstMeaningful =
    lines.find((l) => l.replace(/https?:\/\/\S+/g, "").replace(/[^\p{L}\p{N}]+/gu, "").length >= 3) ??
    lines[0] ??
    "Info Telegram";
  const cleaned = firstMeaningful.replace(/https?:\/\/\S+/g, "").replace(/[ \t]+/g, " ").trim();
  const base = cleaned || firstMeaningful;
  return base.length > 140 ? `${base.slice(0, 137).replace(/\s+\S*$/, "")}…` : base;
}

function extractTopicName(headline: string, actionUrl: string): string | null {
  const stripped = headline
    .replace(
      /^(?:\[(?:new\s+\w+|update|info|reminder|alert|giveaway|waitlist|whitelist|testnet|airdrop)\]\s*|(?:new\s+)?(?:airdrops?|waitlist|whitelist|testnet|mainnet|update|reminder|info|giveaway|claim|listing|snapshot|tge|alert|cek)\s*[:–—-]\s*|update\s+|reminder\s+)/i,
      "",
    )
    .replace(/\s*[-–—|]\s*(?:new\s+)?airdrops?\s*$/i, "")
    .trim();
  const candidate = cleanOpportunityName(stripped, headline, actionUrl);
  if (candidate && candidate.length >= 2 && candidate.length <= 36 && !isGenericHostName(candidate)) {
    // Only treat short leading project-like labels as project badges
    const words = candidate.split(/\s+/);
    if (words.length <= 4) return candidate;
  }
  if (actionUrl) {
    const fromUrl = cleanOpportunityName("", "", actionUrl);
    if (fromUrl && fromUrl.length >= 2 && fromUrl.length <= 28 && !isGenericHostName(fromUrl)) {
      return fromUrl;
    }
  }
  return null;
}

interface PublicNewsCache {
  sig: string;
  ts: number;
  items: MergedNewsItem[];
}
const PUBLIC_NEWS_TTL_MS = 120_000;
let publicNewsCache: PublicNewsCache | null = null;

function buildPublicNewsFeed(): MergedNewsItem[] {
  const stat = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m
       FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})`,
    )
    .get() as { c: number; m: number };
  const sig = `${stat.c}:${stat.m}`;
  if (publicNewsCache && publicNewsCache.sig === sig && Date.now() - publicNewsCache.ts < PUBLIC_NEWS_TTL_MS) {
    return publicNewsCache.items;
  }

  const rows = db
    .prepare(
      `SELECT id, chat, chat_title, text, link, date, created_at,
              COALESCE(reactions, 0) AS reactions,
              COALESCE(replies, 0) AS replies
       FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})
         AND COALESCE(date, created_at) >= datetime('now', '-90 days')
         AND trim(COALESCE(text, '')) != ''
       ORDER BY date DESC, id DESC
       LIMIT 1200`,
    )
    .all() as RawTgMsgRow[];

  const merged: MergedNewsItem[] = [];
  const keyToIdx = new Map<string, number>();

  for (const r of rows) {
    const username = normalizeTgUsername(r.chat);
    if (!isAllowedTgChat(username)) continue;
    const rawText = (r.text ?? "").trim();
    if (!rawText) continue;
    if (isRecapOrDigestText(rawText)) continue;

    const hasUrl = URL_RE.test(rawText);
    const hasKeyword = INFO_KEYWORD_RE.test(rawText);
    // Buang promo mobile-only (apk / play store / app store)
    if (/\b(play\.google\.com\/store|apps\.apple\.com|testflight\.apple\.com|\.apk\b|mobile[\s-]+only)\b/i.test(rawText)) {
      continue;
    }
    // Buang obrolan receh/balasan santai 1 baris (seperti "13 btc jir", "pantau aja x nya bang soalnya fcfs")
    if (!hasUrl && rawText.length < 75 && !hasKeyword) continue;
    if (!hasUrl && rawText.length < 55) continue;
    if (rawText.length < 110 && /^(pantau aja|info bang|coba cek|gas bang|kudu konek|nungguin|iya bang|udah bang)\b/i.test(rawText)) {
      continue;
    }

    const group = canonicalTgGroupLabel(username);
    const actionUrl = resolveBestOpportunityUrl({
      bodies: [rawText],
      followArchiveContext: false,
    });
    const title = extractHeadline(rawText);
    const topicName = extractTopicName(title, actionUrl);
    const { category, important: catImportant } = classifyTgNews(rawText);
    const important = catImportant;
    const tgLink = r.link?.trim() || `https://t.me/${username}`;
    const dayStr = (r.date || r.created_at || "").trim();

    const campaignKey = actionUrl ? canonicalCampaignKey(actionUrl) : "";
    const titleNorm = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 5)
      .join(" ");
    const dayBucket = dayStr.slice(0, 10);
    const dedupeKey =
      campaignKey && dayBucket
        ? `u:${campaignKey}:${dayBucket}`
        : titleNorm.length >= 22
          ? `t:${titleNorm}:${dayBucket}`
          : "";

    const existingIdx = dedupeKey ? keyToIdx.get(dedupeKey) : undefined;
    if (existingIdx !== undefined) {
      const target = merged[existingIdx];
      // Anti-melenceng: jangan gabung jika keduanya punya nama topik berbeda
      const aName = (target.project_name ?? "").trim().toLowerCase();
      const bName = (topicName ?? "").trim().toLowerCase();
      if (aName && bName && aName !== bName) {
        // biarkan terpisah agar sumber & judul tetap 100% akurat
      } else {
        if (!target.sources.some((s) => s.username === username)) {
          target.sources.push({ group, username, link: tgLink, date: dayStr });
        }
        target.reactions = Math.max(target.reactions, r.reactions);
        target.replies = Math.max(target.replies, r.replies);
        if (important && !target.important) target.important = 1;
        if (!target.action_url && actionUrl) target.action_url = actionUrl;
        if (!target.project_name && topicName) target.project_name = topicName;
        if (rawText.length > target.body.length) target.body = rawText;
        if (target.sources.length > 1) {
          target.source = `tg:${target.sources[0].group} (+${target.sources.length - 1} grup)`;
        }
        continue;
      }
    }

    const item: MergedNewsItem = {
      id: r.id,
      project_id: null,
      project_name: topicName,
      source: `tg:${group}`,
      sources: [{ group, username, link: tgLink, date: dayStr }],
      title,
      url: tgLink,
      action_url: actionUrl,
      body: rawText,
      category,
      important,
      reactions: r.reactions,
      replies: r.replies,
      day: dayStr,
      created_at: r.created_at || dayStr,
    };

    if (dedupeKey) keyToIdx.set(dedupeKey, merged.length);
    merged.push(item);
    if (merged.length >= 350) break;
  }

  publicNewsCache = { sig, ts: Date.now(), items: merged };
  return merged;
}

/**
 * News feed:
 * - default / ?scope=public: live feed langsung dari 3 grup Telegram terkunci (tanpa login, isi asli + link tiap grup).
 * - ?scope=mine: khusus berita project aktif di workspace pengguna yang login (isolasi penuh per workspace_id).
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const projectId = Number(sp.get("project_id") ?? 0);
  const scope = sp.get("scope") === "mine" || projectId > 0 ? "mine" : "public";

  if (scope === "public") {
    const items = buildPublicNewsFeed();
    return NextResponse.json(
      { items, scope: "public" },
      { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=120" } },
    );
  }

  const wsId = await getCurrentWorkspaceId();
  if (!wsId) {
    return NextResponse.json({ items: [], scope: "mine", guest: true });
  }

  const raw = (
    projectId
      ? db
          .prepare(
            `SELECT n.*, p.name as project_name FROM news_items n
             JOIN projects p ON p.id = n.project_id AND p.workspace_id = ?
             WHERE n.project_id = ? AND n.day >= date('now', 'localtime', '-90 days')
             ORDER BY n.day DESC, n.id DESC LIMIT 200`,
          )
          .all(wsId, projectId)
      : db
          .prepare(
            `SELECT n.*, p.name as project_name FROM news_items n
             JOIN projects p ON p.id = n.project_id AND p.status = 'active' AND p.workspace_id = ?
             WHERE n.day >= date('now', 'localtime', '-90 days')
             ORDER BY n.day DESC, n.id DESC LIMIT 200`,
          )
          .all(wsId)
  ) as RawNewsRow[];

  const merged: MergedNewsItem[] = [];
  for (const n of raw) {
    if (!isAllowedTgSource(n.source)) continue;
    const username = normalizeTgUsername(n.url || n.source);
    const group = canonicalTgGroupLabel(n.source || n.url);
    const existing = merged.find((m) => isDuplicateNewsItem(m, n, n.project_name));
    if (existing) {
      if (!existing.sources.some((s) => s.group.toLowerCase() === group.toLowerCase())) {
        existing.sources.push({ group, username, link: n.url, date: n.day });
      }
      if (n.important && !existing.important) existing.important = 1;
      if (n.body && n.body.length > existing.body.length) existing.body = n.body;
      if (existing.sources.length > 1) {
        existing.source = `tg:${existing.sources[0].group} (+${existing.sources.length - 1} grup)`;
      }
      continue;
    }
    const actionUrl = resolveBestOpportunityUrl({
      bodies: [n.body || n.title],
      followArchiveContext: false,
    });
    merged.push({
      ...n,
      source: `tg:${group}`,
      sources: [{ group, username, link: n.url, date: n.day }],
      action_url: actionUrl,
      reactions: 0,
      replies: 0,
    });
  }

  return NextResponse.json({ items: merged.slice(0, 100), scope: "mine" });
}
