import db from "./db";
import { parseLink } from "./parse";
import { classifyOpportunity } from "./classify";
import { enrichProject, llmConfigured } from "./enrich";
import { deepBackfillProject, dismissRelatedOpportunities } from "./news";
import { syncProjectFromArchive } from "./taskSync";
import { isAllowedTgLink } from "./tgSources";
import { invalidateTierIntelCache } from "./tierScore";
import { ADMIN_WORKSPACE_ID } from "./workspaceAuth";
import { notifyWorkspaceProjectAdded } from "./workspaceBot";
import type { Enrichment } from "./types";

export type OppAction = "adopt" | "dismiss";

/* ---------------- Shared Opportunity URL / Name / Recap Hygiene ---------------- */

const RECAP_OR_DIGEST_RE =
  /daily\s+recap|rekap(\s+harian)?|ringkasan\s+(hari|harian)|recap\s*[-–:]|weekly\s+recap|roundup|mint\s+today\b[\s\S]{0,400}\bfreemint\b[\s\S]{0,400}\bfreemint\b/i;

const MULTI_PROJECT_DIGEST_RE =
  /(?:^|\n)\s*➜\s*(?:airdrop|giveaway|waitlist|update\s*&\s*info)\b/i;

const GENERIC_HOST_ROOTS = new Set([
  "github", "gitlab", "surge", "vercel", "netlify", "pages", "superboard", "rally",
  "galxe", "galaxy", "zealy", "crew3", "layer3", "questn", "taskon", "intract", "carv",
  "guild", "opensea", "docs", "google", "forms", "discord", "telegram", "twitter", "x",
  "t", "linktr", "medium", "mirror", "notion", "gitbook", "youtube", "youtu", "bit",
  "cutt", "gate", "bgw", "binance", "okx", "bybit", "perp", "airdrop asc",
  "airdrop finder", "bang pateng", "bang pateng | airdrop", "naxweb3",
  "myairdropfinderbot", "www", "app", "beta", "alpha", "testnet", "mainnet", "portal",
]);

const SHARED_HOST_ROOTS = new Set([
  "galxe.com", "galaxy.eco", "zealy.io", "crew3.xyz", "layer3.xyz", "questn.com",
  "taskon.xyz", "intract.io", "carv.io", "superboard.xyz", "rally.fun", "guild.xyz",
  "opensea.io", "docs.google.com", "forms.gle", "google.com", "gate.com", "bgw.live",
  "github.com", "gitlab.com", "discord.com", "discord.gg", "x.com", "twitter.com",
  "t.me", "telegram.me", "telegram.dog", "linktr.ee", "medium.com", "mirror.xyz",
  "notion.site", "gitbook.io", "bit.ly", "cutt.ly", "t.co", "youtube.com", "youtu.be",
  "binance.com", "okx.com", "bybit.com", "play.google.com", "apps.apple.com",
  "coingecko.com", "coinmarketcap.com", "tghub.org",
]);

const PAAS_SUFFIXES = new Set([
  "surge.sh", "vercel.app", "netlify.app", "pages.dev", "github.io", "web.app",
  "firebaseapp.com", "herokuapp.com", "railway.app", "fly.dev", "onrender.com",
]);

const TWO_PART_TLDS = new Set([
  "co.uk", "org.uk", "com.au", "co.id", "web.id", "or.id", "com.br", "co.jp", "co.kr", "com.sg",
]);

const UTILITY_SUBDOMAINS = new Set([
  "www", "app", "testnet", "dev", "devnet", "portal", "quest", "quests", "dashboard",
  "docs", "play", "airdrop", "earn", "waitlist", "whitelist", "join", "apply", "train",
  "checker", "point", "points", "genesis", "origin", "interstellar", "fanpass", "fanszn",
  "claim", "trade", "beta", "alpha", "early", "web3", "promo", "os", "mint", "hub",
]);

const NAME_PREFIX_RE =
  /^(?:\[(?:new\s+airdrops?|new\s+testnet|new\s+whitelist|new\s+waitlist|update|whitelist|waitlist|airdrop)\]\s*|(?:new\s+)?(?:guaranteed\s+)?(?:airdrops?|whitelist|waitlist|early\s+access|testnet|update|reminder)\s*[:–—-]\s*|update\s+|reminder\s+|apply\s+for\s+)/i;

const BRAND_STOP_WORDS = new Set([
  "new", "update", "updates", "claim", "free", "freemint", "mint", "minting",
  "airdrop", "airdrops", "guaranteed", "whitelist", "waitlist", "allowlist",
  "early", "access", "prelaunch", "pre", "launch", "live", "testnet", "mainnet",
  "devnet", "reminder", "check", "checker", "join", "apply", "collab", "collabs",
  "another", "season", "week", "phase", "epoch", "day", "daily", "weekly",
  "task", "tasks", "quest", "quests", "campaign", "campaigns", "event", "events",
  "reward", "rewards", "bonus", "social", "socials", "galxe", "zealy", "layer3",
  "taskon", "superboard", "guild", "opensea", "discord", "telegram", "twitter",
  "the", "and", "for", "get", "how", "now", "all", "on", "in", "of", "to", "x",
  "official", "chain", "network", "protocol", "finance", "project", "game",
  "token", "coin", "nft", "nfts", "wl", "gtd", "fcfs", "bot", "app", "hub",
  "portal", "github", "surge", "vercel", "netlify", "bgw", "gate",
]);

const TG_RESERVED_PATHS = new Set([
  "s", "c", "joinchat", "proxy", "share", "addstickers", "iv", "addlist",
]);

const BLOCKED_BOT_USERNAMES = new Set(["myairdropfinderbot", "botfather"]);

function safeParseUrl(raw: string): URL | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname || !u.hostname.includes(".")) return null;
    return u;
  } catch {
    return null;
  }
}

function registrableDomain(hostname: string): string {
  const h = hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  const parts = h.split(".").filter(Boolean);
  if (parts.length <= 2) return h;
  const last2 = parts.slice(-2).join(".");
  if (TWO_PART_TLDS.has(last2) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return last2;
}

/** True untuk daily recap / digest multi-proyek yang tidak boleh masuk tab Peluang atau Garapan. */
export function isRecapOrDigestText(text: string | null | undefined): boolean {
  const s = String(text ?? "").trim();
  if (!s) return false;
  if (RECAP_OR_DIGEST_RE.test(s)) return true;
  if (MULTI_PROJECT_DIGEST_RE.test(s)) return true;
  return false;
}

/** True jika URL adalah permalink posting grup Telegram (t.me/<grup>/<id>), BUKAN bot/miniapp. */
export function isTgPostPermalink(rawUrl: string | null | undefined): boolean {
  const u = safeParseUrl(String(rawUrl ?? ""));
  if (!u) return false;
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  if (h !== "t.me" && h !== "telegram.me" && h !== "telegram.dog") return false;
  const segs = u.pathname.split("/").filter(Boolean);
  if (segs.length >= 2 && segs[0].toLowerCase() === "c") return true;
  if (segs.length >= 3 && segs[0].toLowerCase() === "s" && /^\d+$/.test(segs[2])) return true;
  if (segs.length >= 2 && /^\d+$/.test(segs[1])) return true;
  return false;
}

/** True jika URL adalah bot Telegram nyata (bukan footer bot generic seperti myAirdropFinderBot). */
export function isTgBotUrl(rawUrl: string | null | undefined): boolean {
  const u = safeParseUrl(String(rawUrl ?? ""));
  if (!u) return false;
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  if (h !== "t.me" && h !== "telegram.me" && h !== "telegram.dog") return false;
  const segs = u.pathname.split("/").filter(Boolean);
  const first = (segs[0] ?? "").toLowerCase();
  if (!first || TG_RESERVED_PATHS.has(first) || BLOCKED_BOT_USERNAMES.has(first)) return false;
  return first.endsWith("bot") || u.searchParams.has("startapp");
}

/** True jika URL milik host berbagi multi-proyek (galxe, guild, docs.google, gate, t.me, surge.sh, dll.). */
export function isSharedHostUrl(rawUrl: string | null | undefined): boolean {
  const u = safeParseUrl(String(rawUrl ?? ""));
  if (!u) return false;
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  const reg = registrableDomain(h);
  if (SHARED_HOST_ROOTS.has(h) || SHARED_HOST_ROOTS.has(reg)) return true;
  if (PAAS_SUFFIXES.has(reg)) return true;
  return false;
}

/** True jika URL kosong atau hanya link lemah (TG post/grup, Discord channel, X status, promo QR Bitget). */
export function isWeakProjectUrl(rawUrl: string | null | undefined): boolean {
  const s = String(rawUrl ?? "").trim();
  if (!s) return true;
  const u = safeParseUrl(s);
  if (!u) return true;
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  const p = u.pathname.toLowerCase();
  if (h === "t.me" || h === "telegram.me" || h === "telegram.dog") {
    return !isTgBotUrl(s);
  }
  if (h === "discord.com" || h === "discord.gg" || h === "discordapp.com") return true;
  if (h === "x.com" || h === "twitter.com") return true;
  if (h === "web3.bgw.live" || h === "bgw.live" || h === "t.co" || h === "tghub.org" || h.endsWith(".tghub.org")) return true;
  if (h === "youtube.com" || h === "youtu.be") return true;
  if ((h === "gate.com" || h === "web3.gate.com") && /\/share\//.test(p)) return true;
  return false;
}

/** True jika nama hanya kata/root host generik (mis. "Github", "Surge", "Superboard", "Airdrop ASC"). */
export function isGenericHostName(rawName: string | null | undefined): boolean {
  const norm = String(rawName ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9| ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return !norm || GENERIC_HOST_ROOTS.has(norm);
}

/** Ekstrak URL bersih dari teks postingan grup (buang tanda baca ekor seperti ).,:;!). */
export function extractUrlsFromText(text: string | null | undefined): string[] {
  const s = String(text ?? "");
  const matches = s.match(/https?:\/\/[^\s<>"'`)\]]+/gi) ?? [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;:!?\]}>]+$/, "").trim();
    if (!cleaned || seen.has(cleaned.toLowerCase())) continue;
    if (!safeParseUrl(cleaned)) continue;
    seen.add(cleaned.toLowerCase());
    out.push(cleaned);
  }
  return out;
}

/**
 * Kunci kanonis unik buat dedup & pencocokan lintas grup.
 * Mengembalikan "" untuk URL berbagi tanpa ID kampanye unik (mis. X status, Discord, TG post, Bitget QR)
 * supaya dua project berbeda TIDAK PERNAH digabung jadi satu!
 */
export function canonicalCampaignKey(rawUrl: string | null | undefined): string {
  const u = safeParseUrl(String(rawUrl ?? ""));
  if (!u) return "";
  const h = u.hostname.toLowerCase().replace(/^www\./, "");
  const reg = registrableDomain(h);
  const segs = u.pathname.split("/").filter(Boolean);
  const lowerSegs = segs.map((s) => s.toLowerCase());

  // Telegram: hanya bot nyata yang unik (bukan post permalink / grup)
  if (h === "t.me" || h === "telegram.me" || h === "telegram.dog") {
    if (!isTgBotUrl(u.toString())) return "";
    return `tgbot:${lowerSegs[0]}`;
  }

  // Host sosial/chat/promo generik — tidak pernah jadi kunci kampanye
  if (
    h === "x.com" || h === "twitter.com" ||
    h === "discord.com" || h === "discord.gg" || h === "discordapp.com" ||
    h === "youtube.com" || h === "youtu.be" || h === "t.co" ||
    h === "bgw.live" || h === "web3.bgw.live" ||
    h === "bit.ly" || h === "cutt.ly"
  ) {
    return "";
  }

  // Platform quest multi-project: wajib punya space/ID kampanye spesifik
  if (reg === "galxe.com" || reg === "galaxy.eco") {
    if (lowerSegs[0] === "quest" && lowerSegs.length >= 3) return `galxe:${lowerSegs[1]}/${lowerSegs[2]}`;
    if (lowerSegs[0] === "quest" && lowerSegs.length >= 2) return `galxe:${lowerSegs[1]}`;
    if (lowerSegs.length >= 2 && lowerSegs[0] !== "spaces") return `galxe:${lowerSegs[0]}/${lowerSegs[1]}`;
    return "";
  }
  if (reg === "guild.xyz") {
    if (lowerSegs.length >= 2) return `guild:${lowerSegs[0]}/${lowerSegs[1]}`;
    if (lowerSegs.length === 1) return `guild:${lowerSegs[0]}`;
    return "";
  }
  if (reg === "taskon.xyz") {
    if (lowerSegs[0] === "quest" && lowerSegs[1]) return `taskon:${lowerSegs[1]}`;
    if (lowerSegs[0] === "space" && lowerSegs[1]) return `taskon:space/${lowerSegs[1]}`;
    return "";
  }
  if (reg === "superboard.xyz") {
    if ((lowerSegs[0] === "quests" || lowerSegs[0] === "quest") && lowerSegs[1]) return `superboard:${lowerSegs[1]}`;
    return "";
  }
  if (reg === "zealy.io" || reg === "crew3.xyz") {
    if (lowerSegs[0] === "c" && lowerSegs[1]) return `zealy:${lowerSegs[1]}`;
    if (lowerSegs[0] === "cw" && lowerSegs[1]) return `zealy:${lowerSegs[1]}`;
    return "";
  }
  if (reg === "layer3.xyz") {
    if (lowerSegs.length >= 2) return `layer3:${lowerSegs[0]}/${lowerSegs[1]}`;
    return "";
  }
  if (reg === "questn.com" || reg === "intract.io" || reg === "carv.io" || reg === "rally.fun") {
    if (lowerSegs.length >= 2) return `${reg.split(".")[0]}:${lowerSegs[0]}/${lowerSegs[1]}`;
    return "";
  }
  if (reg === "github.com" || reg === "gitlab.com") {
    if (lowerSegs.length >= 2) return `${reg.split(".")[0]}:${lowerSegs[0]}/${lowerSegs[1]}`;
    return "";
  }
  if (h === "docs.google.com") {
    const formIdx = lowerSegs.indexOf("d");
    if (formIdx >= 0 && segs[formIdx + 1]) {
      const id = segs[formIdx + 1] === "e" ? segs[formIdx + 2] : segs[formIdx + 1];
      if (id && id.length >= 10) return `gdocs:${id.toLowerCase()}`;
    }
    return "";
  }
  if (reg === "forms.gle") {
    return lowerSegs[0] ? `formsgle:${lowerSegs[0]}` : "";
  }
  if (reg === "gate.com") {
    const actIdx = lowerSegs.indexOf("activity");
    if (actIdx >= 0 && lowerSegs[actIdx + 1]) {
      const seg = lowerSegs[actIdx + 1];
      const qId = u.searchParams.get("id") || u.searchParams.get("activity_id") || u.searchParams.get("project_id") || "";
      if (seg === "detail" || seg === "details" || seg === "index" || seg === "list") {
        return qId ? `gate:activity/${qId.toLowerCase()}` : "";
      }
      return `gate:${lowerSegs.slice(actIdx + 1, actIdx + 3).join("/")}${qId ? `/${qId.toLowerCase()}` : ""}`;
    }
    return "";
  }
  if (reg === "opensea.io") {
    if (lowerSegs[0] === "collection" && lowerSegs[1]) return `opensea:${lowerSegs[1]}`;
    return "";
  }
  if (PAAS_SUFFIXES.has(reg)) {
    // Setiap subdomain PaaS adalah proyek berbeda (drowzy-apes-story.surge.sh ≠ foo.surge.sh)
    return h !== reg ? `host:${h}` : "";
  }
  if (SHARED_HOST_ROOTS.has(h) || SHARED_HOST_ROOTS.has(reg)) {
    return "";
  }

  // Domain khusus milik project — buang subdomain utilitas agar app.foo.xyz === genesis.foo.xyz === foo.xyz
  const subParts = h.split(".");
  if (subParts.length >= 3) {
    const first = subParts[0];
    if (UTILITY_SUBDOMAINS.has(first)) {
      return `domain:${subParts.slice(1).join(".")}`;
    }
  }
  return `domain:${reg}`;
}

/**
 * Kunci brand ketat untuk fallback pengelompokan jika URL kosong/lemah.
 * Mengembalikan "" jika tidak ada kata brand unik >= 3 huruf (cegah tabrakan "new"/"update"/"claim"!).
 */
export function brandNormKey(rawName: string | null | undefined): string {
  let s = String(rawName ?? "").trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(NAME_PREFIX_RE, "").trim();
    if (next === s) break;
    s = next;
  }
  // Hilangkan isi kurung untuk kunci primer; simpan cuma kalau luar kurung kosong
  const outer = s.replace(/\([^()]*\)/g, " ").trim();
  const base = outer || s;
  const tokens = base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length >= 2 && /[a-z]/.test(w) && !BRAND_STOP_WORDS.has(w));
  if (tokens.length === 0) return "";
  // Jika cuma 1 token dan kurang dari 3 huruf, terlalu berisiko bertabrakan
  if (tokens.length === 1 && tokens[0].length < 3) return "";
  return tokens.slice(0, 3).join(" ");
}

function titleCaseSegment(s: string): string {
  return s
    .replace(/[-_]+/g, " ")
    .replace(/\b(nft|wl|gtd|whitelist|waitlist|quest|quests|campaign)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(" ");
}

/**
 * Bersihkan nama opportunity: buang prefix generik ("New Airdrops:", "[Update]", dll.)
 * dan pulihkan nama brand asli bila tersimpan sebagai root host generik ("Github", "Surge", "Superboard").
 */
export function cleanOpportunityName(
  rawName: string | null | undefined,
  title?: string | null,
  url?: string | null,
): string {
  let cleaned = String(rawName ?? "").trim();
  for (let i = 0; i < 3; i++) {
    const next = cleaned.replace(NAME_PREFIX_RE, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  // Strip trailing generic noise like "— Airdrop"
  cleaned = cleaned.replace(/\s*[-–—|]\s*(?:new\s+)?airdrops?\s*$/i, "").trim();

  if (cleaned && !isGenericHostName(cleaned)) {
    return cleaned;
  }

  // 1. Coba pulihkan dari baris pertama judul postingan
  const firstLine = String(title ?? "").split(/\r?\n/)[0] ?? "";
  let fromTitle = firstLine.trim();
  for (let i = 0; i < 3; i++) {
    const next = fromTitle.replace(NAME_PREFIX_RE, "").trim();
    if (next === fromTitle) break;
    fromTitle = next;
  }
  fromTitle = fromTitle
    .replace(/\b(?:whitelist|waitlist|pre[- ]?launch|update|testnet|live|on\s+superboard|have\s+new\s+tasks?)\b.*$/i, "")
    .replace(/[:–—-]+$/, "")
    .trim();
  const isGiveawayHeader = /^\d+x\s+(?:wl|gtd|fcfs|nft|spots?)\b/i.test(fromTitle);
  if (fromTitle && !isGiveawayHeader && fromTitle.length >= 2 && fromTitle.length <= 42 && !isGenericHostName(fromTitle)) {
    return fromTitle;
  }

  // 2. Pulihkan dari URL spesifik (mis. drowzy-apes-story.surge.sh, superboard.xyz/quests/rgbvox-nft-whitelist, github.com/flop-labs/network)
  const u = safeParseUrl(String(url ?? ""));
  if (u) {
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    const reg = registrableDomain(h);
    const segs = u.pathname.split("/").filter(Boolean);
    if (PAAS_SUFFIXES.has(reg) && h !== reg) {
      const sub = h.slice(0, -(reg.length + 1));
      const candidate = titleCaseSegment(sub);
      if (candidate && !isGenericHostName(candidate)) return candidate;
    }
    if (reg === "superboard.xyz" && segs.length >= 2) {
      const candidate = titleCaseSegment(segs[1]);
      if (candidate && !isGenericHostName(candidate)) return candidate;
    }
    if ((reg === "github.com" || reg === "gitlab.com") && segs.length >= 1) {
      const org = segs[0].replace(/-?labs$/i, "");
      const candidate = titleCaseSegment(org);
      if (candidate && !isGenericHostName(candidate)) return candidate;
    }
    if (reg === "galxe.com" && segs.length >= 2) {
      const space = segs[0].toLowerCase() === "quest" ? segs[1] : segs[0];
      if (space && !isGenericHostName(space)) return space;
    }
    if (reg === "guild.xyz" && segs.length >= 1 && !isGenericHostName(segs[0])) {
      return titleCaseSegment(segs[0]);
    }
    if (!isSharedHostUrl(u.toString())) {
      const root = reg.split(".")[0];
      if (root && !isGenericHostName(root)) return root[0].toUpperCase() + root.slice(1);
    }
  }

  return cleaned || String(rawName ?? "").trim();
}

/**
 * Resolve URL project terbaik dari daftar URL eksplisit + isi body + (opsional) 1-hop arsip TG
 * ketika post hanya menaruh tautan konteks `t.me/<allowed_group>/<msg_id>`.
 * Tidak PERNAH mengembalikan permalink posting grup `t.me/<grup>/<id>` sebagai URL garapan!
 */
const ctxLinkCache = new Map<string, string>();
let ctxLinkCacheTs = 0;
const CTX_LINK_CACHE_TTL_MS = 5 * 60_000;

export function resolveBestOpportunityUrl(input: {
  urls?: Array<string | null | undefined>;
  bodies?: Array<string | null | undefined>;
  name?: string | null;
  followArchiveContext?: boolean;
}): string {
  const rawCandidates: string[] = [];
  const contextLinks: string[] = [];

  for (const u of input.urls ?? []) {
    const s = String(u ?? "").trim();
    if (!s) continue;
    rawCandidates.push(s);
    if (isTgPostPermalink(s) && isAllowedTgLink(s)) contextLinks.push(s);
  }
  for (const b of input.bodies ?? []) {
    for (const extracted of extractUrlsFromText(b)) {
      rawCandidates.push(extracted);
      if (isTgPostPermalink(extracted) && isAllowedTgLink(extracted)) contextLinks.push(extracted);
    }
  }

  const brandTokens = brandNormKey(input.name)
    .split(" ")
    .filter((t) => t.length >= 3);

  const scoreCandidate = (raw: string): number => {
    const u = safeParseUrl(raw);
    if (!u) return -999;
    const h = u.hostname.toLowerCase().replace(/^www\./, "");
    const reg = registrableDomain(h);
    const p = u.pathname.toLowerCase();

    if (isTgPostPermalink(raw)) return -500;
    if (h === "t.me" || h === "telegram.me" || h === "telegram.dog") {
      if (!isTgBotUrl(raw)) return -300;
      const bot = (p.split("/").filter(Boolean)[0] ?? "").toLowerCase();
      const brandHit = brandTokens.some((t) => bot.includes(t));
      return brandHit ? 72 : 60;
    }
    if (
      h === "web3.bgw.live" || h === "bgw.live" || h === "t.co" ||
      h === "youtube.com" || h === "youtu.be" || reg === "tghub.org"
    ) {
      return -200;
    }
    if (h === "x.com" || h === "twitter.com") {
      return -20; // X hanya fallback terakhir jika literally tidak ada web/quest lain
    }
    if (h === "discord.com" || h === "discord.gg" || h === "discordapp.com") {
      return -10;
    }

    const key = canonicalCampaignKey(raw);
    const fullLower = `${h}${p}`.toLowerCase();
    const brandHit = brandTokens.some((t) => fullLower.includes(t));

    if (!isSharedHostUrl(raw)) {
      return brandHit ? 110 : 82;
    }
    if (PAAS_SUFFIXES.has(reg) && key) {
      return brandHit ? 95 : 74;
    }
    if (
      (reg === "galxe.com" || reg === "guild.xyz" || reg === "superboard.xyz" ||
       reg === "taskon.xyz" || reg === "zealy.io" || reg === "layer3.xyz" ||
       reg === "questn.com" || reg === "intract.io" || reg === "carv.io") &&
      key
    ) {
      return brandHit ? 92 : 76;
    }
    if ((reg === "github.com" || reg === "gitlab.com") && key) {
      return brandHit ? 68 : 52;
    }
    if (key) {
      return brandHit ? 64 : 45;
    }
    return 10;
  };

  let bestUrl = "";
  let bestScore = -1;
  const seen = new Set<string>();
  for (const cand of rawCandidates) {
    const clean = cand.trim().replace(/[),.;:!?\]}>]+$/, "");
    const lk = clean.toLowerCase();
    if (!clean || seen.has(lk)) continue;
    seen.add(lk);
    const sc = scoreCandidate(clean);
    if (sc > bestScore) {
      bestScore = sc;
      bestUrl = clean;
    }
  }

  // 1-hop fallback: jika belum ada URL bagus dan body menunjuk ke posting grup konteks (mis. 0ops -> airdropfind/128140)
  if (bestScore < 40 && input.followArchiveContext && contextLinks.length > 0) {
    if (Date.now() - ctxLinkCacheTs > CTX_LINK_CACHE_TTL_MS || ctxLinkCache.size > 2000) {
      ctxLinkCache.clear();
      ctxLinkCacheTs = Date.now();
    }
    const stmt = db.prepare("SELECT text FROM tg_messages WHERE link = ? LIMIT 1");
    for (const ctxLink of contextLinks.slice(0, 2)) {
      const normalizedCtx = ctxLink.split("?")[0];
      let msgText = ctxLinkCache.get(normalizedCtx);
      if (msgText === undefined) {
        const msg = stmt.get(normalizedCtx) as { text: string } | undefined;
        msgText = msg?.text ?? "";
        ctxLinkCache.set(normalizedCtx, msgText);
      }
      if (!msgText || isRecapOrDigestText(msgText)) continue;
      for (const extracted of extractUrlsFromText(msgText)) {
        const lk = extracted.toLowerCase();
        if (seen.has(lk)) continue;
        seen.add(lk);
        const sc = scoreCandidate(extracted);
        if (sc > bestScore) {
          bestScore = sc;
          bestUrl = extracted;
        }
      }
    }
  }

  // Jangan pernah kembalikan permalink posting TG atau X/Discord sebagai URL utama jika tidak ada URL project asli
  if (bestScore <= 0) return "";
  return bestUrl;
}

/**
 * Inti aksi tombol Garap/Lewati — dipakai web API dan tombol inline Telegram.
 * Multi-user safe: status adopt/dismiss disimpan per workspace di `workspace_opps`,
 * sehingga Peluang tetap muncul utuh buat pengguna lain!
 */
export async function actOnOpportunity(
  id: number,
  action: OppAction,
  nameOverride?: string,
  workspaceId = ADMIN_WORKSPACE_ID,
): Promise<{ ok: boolean; status: number; project_id?: number; category?: string; tasksAdded?: string[]; duplicate?: boolean; error?: string }> {
  const opp = db.prepare("SELECT * FROM opportunities WHERE id = ?").get(Number(id)) as
    | {
        id: number;
        title: string;
        name: string;
        url: string;
        body: string;
        reasons: string;
        tier: string;
        status: string;
        link: string;
        quest_type: string;
      }
    | undefined;
  if (!opp) return { ok: false, status: 404, error: "peluang gak ketemu" };

  if (action === "dismiss") {
    db.prepare(
      `INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
       VALUES (?, ?, 'dismissed', NULL)`,
    ).run(workspaceId, opp.id);
    if (workspaceId === ADMIN_WORKSPACE_ID) {
      db.prepare("UPDATE opportunities SET status = 'dismissed' WHERE id = ?").run(opp.id);
      dismissRelatedOpportunities(opp.name, 0, opp.id);
    }
    invalidateTierIntelCache();
    return { ok: true, status: 200 };
  }

  if (action !== "adopt") return { ok: false, status: 400, error: "action harus adopt atau dismiss" };

  // Tolak otomatis jika ternyata baris ini adalah daily recap / digest multi-proyek
  if (isRecapOrDigestText(opp.title) || isRecapOrDigestText(opp.body)) {
    return { ok: false, status: 400, error: "postingan ini daily recap / digest multi-proyek, bukan 1 garapan spesifik" };
  }

  // Resolve URL project asli (JANGAN pernah pakai opp.link t.me/<grup>/<id> sebagai projects.url!)
  const resolvedUrl = resolveBestOpportunityUrl({
    urls: [opp.url],
    bodies: [opp.title, opp.body],
    name: opp.name,
    followArchiveContext: true,
  });
  const parsed = resolvedUrl ? parseLink(resolvedUrl) : null;
  const cleanedName = cleanOpportunityName(opp.name, opp.title, resolvedUrl);
  const name = (nameOverride?.trim() || cleanedName || parsed?.name || opp.title.slice(0, 60)).trim();

  // Cek duplikat di workspace ini berdasarkan nama (case-insensitive) ATAU kunci kampanye kanonis
  const resolvedKey = canonicalCampaignKey(parsed?.url ?? resolvedUrl);
  const wsProjects = db
    .prepare("SELECT id, name, url FROM projects WHERE status = 'active' AND workspace_id = ?")
    .all(workspaceId) as Array<{ id: number; name: string; url: string }>;
  const targetBrandKey = brandNormKey(name);
  const dup = wsProjects.find((p) => {
    if (p.name.trim().toLowerCase() === name.toLowerCase()) return true;
    if (resolvedKey && canonicalCampaignKey(p.url) === resolvedKey) return true;
    if (targetBrandKey && brandNormKey(p.name) === targetBrandKey && (!resolvedKey || !canonicalCampaignKey(p.url))) return true;
    return false;
  });
  if (dup) {
    db.prepare(
      `INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
       VALUES (?, ?, 'adopted', ?)`,
    ).run(workspaceId, opp.id, dup.id);
    if (workspaceId === ADMIN_WORKSPACE_ID) {
      db.prepare("UPDATE opportunities SET status = 'adopted', project_id = ? WHERE id = ?").run(dup.id, opp.id);
      dismissRelatedOpportunities(name, dup.id, opp.id);
    }
    invalidateTierIntelCache();
    return { ok: true, status: 200, project_id: dup.id, duplicate: true };
  }

  // Tentukan kategori project langsung dari klasifikasi peluang (NFT -> nft, Waitlist -> waitlist, dst.)
  const detectedCategory = classifyOpportunity({
    name,
    title: opp.title,
    body: opp.body,
    url: resolvedUrl,
    reasons: opp.reasons,
    llmType: opp.quest_type,
  });
  const finalCategory = detectedCategory !== "other" ? detectedCategory : (parsed?.category ?? "other");

  const finalUrl = parsed?.url ?? resolvedUrl ?? "";
  const info = db
    .prepare("INSERT INTO projects (workspace_id, name, url, platform, category, chains, notes) VALUES (?,?,?,?,?,?,?)")
    .run(
      workspaceId,
      name,
      finalUrl,
      parsed?.platform ?? "direct",
      finalCategory,
      parsed?.chains.join(",") ?? "",
      opp.body.slice(0, 500),
    );

  const projectId = Number(info.lastInsertRowid);
  db.prepare(
    `INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
     VALUES (?, ?, 'adopted', ?)`,
  ).run(workspaceId, opp.id, projectId);
  if (workspaceId === ADMIN_WORKSPACE_ID) {
    db.prepare("UPDATE opportunities SET status = 'adopted', project_id = ? WHERE id = ?").run(projectId, opp.id);
    dismissRelatedOpportunities(name, projectId, opp.id);
  }

  // Langsung tarik & gabungkan berita + task nyata dari arsip 3 grup Telegram (terverifikasi, dedupe lintas 3 grup, 0ms!)
  const synced = syncProjectFromArchive(projectId, { pruneWrongNews: true, pruneWrongTasks: true, maxTasks: 8 });
  if (synced.tasksAdded.length === 0) {
    db.prepare("INSERT INTO tasks (project_id, title, freq, source) VALUES (?, 'Daily task', 'daily', '')").run(projectId);
  }
  invalidateTierIntelCache();

  // Kirim notif garapan baru + kartu progres ke bot Telegram pribadi milik workspace ini
  void notifyWorkspaceProjectAdded(
    workspaceId,
    name,
    finalCategory,
    finalUrl,
    synced.tasksAdded,
    "peluang",
  );

  if (llmConfigured() && finalUrl) {
    void enrichProject(finalUrl, name)
      .then((e: Enrichment | null) => {
        if (e) {
          const safeEnrichedName = e.name && !isGenericHostName(e.name) ? e.name.trim() : name;
          db.prepare("UPDATE projects SET enrichment = ?, name = ? WHERE id = ? AND name = ?").run(
            JSON.stringify(e),
            safeEnrichedName,
            projectId,
            name,
          );
          invalidateTierIntelCache();
        }
      })
      .then(() => deepBackfillProject(projectId))
      .then((r) => {
        invalidateTierIntelCache();
        console.log(`[deep-backfill] adopted project ${projectId}: +${r.news} news, +${r.missions} missions`);
      })
      .catch((e: unknown) => console.error("[enrich] adopt background error:", e));
  }

  return { ok: true, status: 201, project_id: projectId, category: finalCategory, tasksAdded: synced.tasksAdded };
}
