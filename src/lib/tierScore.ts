import db from "./db";
import { ALLOWED_TG_SQL_IN, canonicalTgGroupLabel, isAllowedTgSource, normalizeTgUsername } from "./tgSources";
import { buildStrictHints, isMultiProjectDigest, RECAP_REGEX, strictMatchesProject, type ProjectIdentity, type StrictHints } from "./taskSync";
import { GENERIC_WORDS, type Enrichment } from "./types";

export type TierLetter = "S" | "A" | "B" | "C";

export interface TgGroupHit {
  username: string;
  group: string;
  link: string;
  msgs: number;
  replies: number;
  reactions: number;
  firstDate: string;
}

export interface Tg3GroupStats {
  groups: TgGroupHit[];
  groupsCount: number;
  totalMsgs: number;
  totalReplies: number;
  totalReactions: number;
  detectedFunding: string;
  detectedX: string;
}

export interface CompositeTierResult {
  tier: TierLetter;
  score: number;
  reason: string;
  signals: {
    funding: string;
    fundingUsdM: number;
    hasClearFunding: boolean;
    hasTier1Backer: boolean;
    hasInstantMoney: boolean;
    xFollowers: string;
    xCount: number;
    isXRame: boolean;
    groupsCount: number;
    totalReplies: number;
    totalReactions: number;
    totalMsgs: number;
    isKomentarBanyak: boolean;
  };
}

const INSTANT_MONEY_SPAM_RE = /\b(dana\s*kaget|shopee|shoope|voucher|slot\s+gacor|judol|togel|pinjol)\b/i;
const INSTANT_MONEY_RE =
  /(?:\b(?:instant|instan)\s*(?:reward|rewards|pay|payout|money|cash|usdt|usdc|usd|withdraw|wd|cair|bonus|profit|airdrop|\$\s*\d+|\d+\s*(?:\$|usd|usdt|usdc|rb|ribu|k|rp))|\$\s*\d+(?:[.,]\d+)?\s*(?:instant|instan|langsung\s*cair)|\b\d+(?:[.,]\d+)?\s*(?:usdt|usdc|usd|\$)\s*(?:instant|instan|langsung\s*(?:cair|wd|withdraw))|\b(?:langsung|auto)\s*(?:cair|wd|withdraw|masuk\s*(?:wallet|saldo|rek|binance|bybit|okx))|\b(?:get|earn|reward|bonus|dapat|free)\s+(?:instant|instan)\b)/i;

/** Deteksi garapan bertema instant money / instant reward (e.g. "Instant $10", "instan cair", "$5 USDT instant"). */
export function detectInstantMoney(rawText: string | null | undefined): boolean {
  const s = String(rawText ?? "").trim();
  if (!s || INSTANT_MONEY_SPAM_RE.test(s)) return false;
  return INSTANT_MONEY_RE.test(s);
}

export interface ProjectTelegramIntel {
  tier: TierLetter | null;
  tierReason: string;
  funding: string | null;
  xFollowers: string | null;
  sources: Array<{ group: string; link: string; replies?: number; msgs?: number }>;
  tgStats: Tg3GroupStats;
}

/* ---------------- Cached 3-Group Snapshots (Fast Dashboard & Peluang Loads) ---------------- */

interface CachedTgRow {
  chat: string;
  link: string;
  date: string;
  reactions: number;
  replies: number;
  fullRaw: string;
  fullLower: string;
}

interface CachedOppRow {
  id: number;
  name: string;
  url: string;
  tier: string;
  funding: string;
  tokenomics: string;
  x_followers: string;
  source: string;
  link: string;
  created_at: string;
  hints: StrictHints;
}

const CACHE_TTL_MS = 5 * 60_000;
interface TgArchiveSnapshot {
  ts: number;
  sig: string;
  rows: CachedTgRow[];
  tokenIndex: Map<string, number[]>;
}
let tgCache: TgArchiveSnapshot | null = null;
let oppCache: { ts: number; sig: string; rows: CachedOppRow[] } | null = null;

const INDEX_STOP_TOKENS = new Set([
  "www", "http", "https", "com", "xyz", "org", "net", "app", "web", "airdrop", "new",
  "the", "and", "for", "you", "your", "with", "that", "this", "from", "are", "was", "have",
  "all", "here", "now", "more", "get", "win", "end", "day", "days", "live", "open",
  "link", "join", "free", "claim", "task", "tasks", "quest", "quests", "info", "update",
  "updates", "bot", "tge", "status", "done", "complete", "completed", "source", "check",
  "verify", "submit", "register", "mainnet", "testnet", "waitlist", "whitelist",
  "reward", "rewards", "token", "tokens", "point", "points", "wallet", "network",
  "protocol", "finance", "exchange", "chain", "crypto", "galxe", "guild", "twitter",
  "discord", "telegram", "daily", "beta", "alpha", "early", "access", "portal",
]);

function extractIndexTokens(lowerText: string): string[] {
  const seen = new Set<string>();
  const parts = lowerText.split(/[^a-z0-9]+/);
  for (const p of parts) {
    if (p.length >= 3 && p.length <= 40) seen.add(p);
  }
  return [...seen];
}

export function invalidateTierIntelCache(): void {
  tgCache = null;
  oppCache = null;
}

function getTgArchiveSnapshot(): TgArchiveSnapshot {
  const stat = db
    .prepare(
      `SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m
       FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})`,
    )
    .get() as { c: number; m: number };
  const sig = `${stat.c}:${stat.m}`;
  const now = Date.now();
  if (tgCache && tgCache.sig === sig && now - tgCache.ts < CACHE_TTL_MS) return tgCache;

  const raw = db
    .prepare(
      `SELECT lower(chat) AS chat, text, ocr_text, link, COALESCE(date, '') AS date,
              COALESCE(reactions, 0) AS reactions, COALESCE(replies, 0) AS replies
       FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})
         AND date IS NOT NULL
         AND date >= datetime('now', '-365 days')
       ORDER BY date ASC`,
    )
    .all() as Array<{
    chat: string;
    text: string;
    ocr_text: string;
    link: string;
    date: string;
    reactions: number;
    replies: number;
  }>;

  const rows: CachedTgRow[] = [];
  const tokenIndex = new Map<string, number[]>();
  for (const r of raw) {
    const fullRaw = `${r.text ?? ""} ${r.ocr_text ?? ""}`.trim();
    if (!fullRaw || RECAP_REGEX.test(fullRaw.slice(0, 260)) || isMultiProjectDigest(fullRaw)) continue;
    const fullLower = fullRaw.toLowerCase();
    const idx = rows.length;
    rows.push({
      chat: r.chat,
      link: r.link,
      date: r.date,
      reactions: Number(r.reactions) || 0,
      replies: Number(r.replies) || 0,
      fullRaw,
      fullLower,
    });
    for (const tok of extractIndexTokens(fullLower)) {
      let bucket = tokenIndex.get(tok);
      if (!bucket) {
        bucket = [];
        tokenIndex.set(tok, bucket);
      }
      bucket.push(idx);
    }
  }

  tgCache = { ts: now, sig, rows, tokenIndex };
  return tgCache;
}

function getAllowedOppSnapshot(): CachedOppRow[] {
  const stat = db
    .prepare("SELECT COUNT(*) AS c, COALESCE(MAX(id), 0) AS m FROM opportunities")
    .get() as { c: number; m: number };
  const sig = `${stat.c}:${stat.m}`;
  const now = Date.now();
  if (oppCache && oppCache.sig === sig && now - oppCache.ts < CACHE_TTL_MS) return oppCache.rows;

  const raw = db
    .prepare(
      `SELECT id, name, url, tier, funding, tokenomics, x_followers, source, link, created_at
       FROM opportunities
       WHERE name != '' OR url != ''
       ORDER BY created_at ASC`,
    )
    .all() as Array<{
    id: number;
    name: string;
    url: string;
    tier: string;
    funding: string;
    tokenomics: string;
    x_followers: string;
    source: string;
    link: string;
    created_at: string;
  }>;

  const rows: CachedOppRow[] = [];
  for (const r of raw) {
    if (!isAllowedTgSource(r.source)) continue;
    rows.push({
      ...r,
      hints: buildStrictHints({ id: r.id, name: r.name, url: r.url }),
    });
  }

  oppCache = { ts: now, sig, rows };
  return rows;
}

/* ---------------- Signal Parsers (Funding, Tier-1 VC, X Followers) ---------------- */

const INVALID_SIGNAL_RE = /^(unknown|not\s+disclosed|undisclosed|none|n\/a|tba|belum|tidak\s+ada|-|—|\?)\b/i;

const TIER1_VC_RE =
  /\b(a16z|andreessen|paradigm|polychain|binance(\s+labs)?|yzi(\s+labs)?|coinbase(\s+ventures)?|sequoia|multicoin|dragonfly|pantera|framework(\s+ventures)?|jump(\s+crypto)?|animoca(\s+brands)?|okx(\s+ventures)?|bybit|electric\s+capital|variant|galaxy(\s+digital)?|hashed|delphi|hack\s+vc|spartan|bitkraft|founders\s+fund|ribbit|lightspeed|circle\s+ventures|consensys|wintermute|amber\s+group|shima|placeholder|maven\s*11|robot\s+ventures)\b/i;

export function cleanSignalText(raw: string | null | undefined): string {
  const s = String(raw ?? "").trim();
  if (!s || INVALID_SIGNAL_RE.test(s)) return "";
  return s;
}

/** Parse dollar figure into USD millions (e.g. "$6.9M" → 6.9, "12M$" → 12, "$500K" → 0.5, "$1.2B" → 1200). */
export function parseFundingAmountM(raw: string | null | undefined): number {
  const s = cleanSignalText(raw);
  if (!s) return 0;
  const m =
    s.match(/\$\s*(\d+(?:[.,]\d+)?)\s*(b|bn|billion|m|mn|million|k)\b/i) ??
    s.match(/\b(\d+(?:[.,]\d+)?)\s*(b|bn|billion|m|mn|million|k)\s*(?:\$|usd|usdc|usdt)\b/i) ??
    s.match(/(?:raised|funding|seed|series\s+[a-d]|round)\D{0,16}\$?\s*(\d+(?:[.,]\d+)?)\s*(b|bn|m|mn|k)\b/i);
  if (!m) return 0;
  const num = parseFloat(m[1].replace(/,/g, ""));
  if (Number.isNaN(num) || num <= 0) return 0;
  const unit = m[2].toLowerCase();
  if (unit.startsWith("b")) return num * 1000;
  if (unit.startsWith("m")) return num;
  if (unit === "k") return num / 1000;
  return 0;
}

export function hasTier1Backer(raw: string | null | undefined): boolean {
  const s = cleanSignalText(raw);
  return s ? TIER1_VC_RE.test(s) : false;
}

/** Parse X followers string ("120k", "~300k", "1.2M", "45,000") → integer count. */
export function parseXFollowers(raw: string | null | undefined): number {
  const s = cleanSignalText(raw);
  if (!s) return 0;
  const m = s.match(/(\d[\d.,]*)\s*(k|m)\b/i);
  if (m) {
    const n = parseFloat(m[1].replace(/,/g, ""));
    if (!Number.isNaN(n)) return Math.round(m[2].toLowerCase() === "k" ? n * 1000 : n * 1_000_000);
  }
  const plain = s.match(/\b(\d[\d,]{3,})\b/);
  if (plain) {
    const n = parseInt(plain[1].replace(/,/g, ""), 10);
    if (!Number.isNaN(n)) return n;
  }
  return 0;
}

/**
 * Ekstrak klaim funding nyata dari isi pesan 3 grup Telegram (mis. "DAC Raised $1M",
 * "~$6.5M raised · YZi Labs + Animoca Brands", "Funding: $12M").
 * Sengaja mengabaikan "Reward pool: $100,000" agar pool hadiah tidak dikira VC funding.
 */
export function extractFundingFromTexts(texts: string[]): string {
  let bestLabel = "";
  let bestAmt = 0;

  for (const raw of texts) {
    if (!raw || RECAP_REGEX.test(raw.slice(0, 260)) || isMultiProjectDigest(raw)) continue;
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      if (/\b(reward\s*pool|prize\s*pool|giveaway|raffle|pool\s*:|voucher|total\s+raised\s+by|unlike|compared?\s+to)\b/i.test(line)) continue;
      if (!/\b(raised|funding|backed\s+by|seed\s+round|series\s+[a-d]|pre-?seed|strategic\s+round|investors?|vc)\b/i.test(line)) {
        continue;
      }
      const amtMatch =
        line.match(/(?:~?\s*\$\s*\d+(?:[.,]\d+)?\s*(?:[BMK]|bn|mn|million|billion)\b|\b\d+(?:[.,]\d+)?\s*[BMK]\s*\$)/i);
      const vcMatches = [...line.matchAll(new RegExp(TIER1_VC_RE.source, "gi"))].map((m) => m[0]);
      const uniqVcs = [...new Set(vcMatches.map((v) => v.trim()))].slice(0, 2);

      if (amtMatch) {
        const cleanAmt = amtMatch[0].replace(/^~\s*/, "").replace(/^(\d+(?:[.,]\d+)?)\s*([BMK])\s*\$$/i, "$$$1$2").trim();
        const amtM = parseFundingAmountM(cleanAmt);
        const label = uniqVcs.length > 0 ? `${cleanAmt} — ${uniqVcs.join(", ")}` : cleanAmt;
        if (amtM > bestAmt || (!bestLabel && label)) {
          bestAmt = amtM;
          bestLabel = label;
        }
      } else if (uniqVcs.length > 0 && !bestLabel) {
        bestLabel = `Backed by ${uniqVcs.join(", ")}`;
      }
    }
  }
  return bestLabel;
}

/** Ekstrak klaim jumlah follower X dari pesan grup jika disebut eksplisit (mis. "120k followers"). */
export function extractXFromTexts(texts: string[]): string {
  let bestCount = 0;
  let bestLabel = "";
  for (const raw of texts) {
    if (!raw) continue;
    const m =
      raw.match(/(\d+(?:[.,]\d+)?\s*[kKmM])\s*\+?\s*(?:followers?|follow(?:ing)?\s+(?:on\s+)?(?:x|twitter))/i) ??
      raw.match(/(?:x|twitter)\s*(?:followers?|folls?)\s*[:=-]?\s*~?(\d+(?:[.,]\d+)?\s*[kKmM])/i);
    if (!m) continue;
    const label = m[1].replace(/\s+/g, "");
    const count = parseXFollowers(label);
    if (count > bestCount) {
      bestCount = count;
      bestLabel = label;
    }
  }
  return bestLabel;
}

/* ---------------- 3-Group Telegram Scanner (Domain + Strict Brand) ---------------- */

/** Quick substring pre-filter agar scan 10k pesan super ngebut (<2ms per project). */
function quickCandidateTest(lowerText: string, h: StrictHints): boolean {
  if (h.domain && lowerText.includes(h.domain)) return true;
  for (const k of h.urlKeys) {
    if (k.length >= 5 && lowerText.includes(k)) return true;
  }
  if (h.domainStem && h.domainStem.length >= 4 && lowerText.includes(h.domainStem)) return true;
  if (h.handle && lowerText.includes(`@${h.handle}`)) return true;
  if (h.pathBrand && lowerText.includes(h.pathBrand)) return true;
  if (h.brandPhrase.length >= 4 && lowerText.includes(h.brandPhrase)) return true;
  for (const tok of h.strongTokens) {
    if (tok.length >= 3 && lowerText.includes(tok)) return true;
  }
  if (h.name.length >= 3 && lowerText.includes(h.name.toLowerCase())) return true;
  return false;
}

/**
 * Scan arsip 3 grup Telegram terkunci berdasarkan DOMAIN URL (utamanya untuk link manual)
 * dan identitas brand ketat. Mengembalikan daftar grup yang bahas + total komentar/reaksi.
 */
export function scanTg3GroupIntel(identity: {
  name: string;
  url?: string;
  notes?: string;
  enrichment?: string | null;
}): Tg3GroupStats {
  const hints = buildStrictHints({
    id: 0,
    name: identity.name ?? "",
    url: identity.url ?? "",
    notes: identity.notes ?? "",
    enrichment: identity.enrichment ?? null,
  });

  const snapshot = getTgArchiveSnapshot();
  const { rows: snapRows, tokenIndex } = snapshot;

  // Kumpulkan token pencarian untuk inverted index → ~5-80 kandidat alih-alih 11.300 baris!
  const lookupTokens = new Set<string>();
  const addHintTokens = (raw: string | null | undefined, minLen = 3) => {
    if (!raw) return;
    for (const part of raw.toLowerCase().split(/[^a-z0-9]+/)) {
      if (part.length >= minLen && part.length <= 40 && !INDEX_STOP_TOKENS.has(part)) {
        lookupTokens.add(part);
      }
    }
  };
  addHintTokens(hints.domain);
  addHintTokens(hints.domainStem, 4);
  addHintTokens(hints.handle);
  addHintTokens(hints.pathBrand);
  addHintTokens(hints.brandPhrase);
  for (const k of hints.urlKeys) {
    // Ambil segmen terpanjang dari urlKey (mis. id quest galxe / slug) agar selektif
    const segs = k.toLowerCase().split(/[^a-z0-9]+/).filter((s) => s.length >= 4 && !INDEX_STOP_TOKENS.has(s));
    if (segs.length > 0) {
      segs.sort((a, b) => b.length - a.length);
      lookupTokens.add(segs[0]);
    }
  }
  for (const tok of hints.strongTokens) {
    addHintTokens(tok, 3);
  }
  if (lookupTokens.size === 0 && hints.name.length >= 3) {
    addHintTokens(hints.name, 3);
  }

  // Ambil himpunan index baris kandidat yang terurut ascending agar firstDate tetap konsisten.
  // Hindari token super-umum (>800 baris) jika sudah ada token lebih spesifik (<=800 baris).
  let candidateIndices: number[] | null = null;
  if (lookupTokens.size > 0) {
    const buckets: number[][] = [];
    for (const tok of lookupTokens) {
      const bucket = tokenIndex.get(tok);
      if (bucket && bucket.length > 0) buckets.push(bucket);
    }
    if (buckets.length === 0) {
      return {
        groups: [],
        groupsCount: 0,
        totalMsgs: 0,
        totalReplies: 0,
        totalReactions: 0,
        detectedFunding: "",
        detectedX: "",
      };
    }
    const selective = buckets.filter((b) => b.length <= 800);
    const chosen = selective.length > 0 ? selective : [buckets.sort((a, b) => a.length - b.length)[0]];
    const idxSet = new Set<number>();
    for (const bucket of chosen) {
      for (const idx of bucket) idxSet.add(idx);
    }
    candidateIndices = [...idxSet].sort((a, b) => a - b);
  }

  const byChat = new Map<string, TgGroupHit>();
  const matchedTexts: string[] = [];
  let totalMsgs = 0;
  let totalReplies = 0;
  let totalReactions = 0;

  const inspectRow = (r: CachedTgRow) => {
    if (!quickCandidateTest(r.fullLower, hints)) return;
    if (!strictMatchesProject(r.fullRaw, hints)) return;

    totalMsgs++;
    totalReplies += r.replies;
    totalReactions += r.reactions;
    matchedTexts.push(r.fullRaw);

    const existing = byChat.get(r.chat);
    if (!existing) {
      byChat.set(r.chat, {
        username: r.chat,
        group: canonicalTgGroupLabel(r.chat),
        link: r.link,
        msgs: 1,
        replies: r.replies,
        reactions: r.reactions,
        firstDate: r.date,
      });
    } else {
      existing.msgs += 1;
      existing.replies += r.replies;
      existing.reactions += r.reactions;
    }
  };

  if (candidateIndices) {
    for (const idx of candidateIndices) inspectRow(snapRows[idx]);
  } else {
    for (const r of snapRows) inspectRow(r);
  }

  const groups = [...byChat.values()].sort((a, b) => a.firstDate.localeCompare(b.firstDate));
  return {
    groups,
    groupsCount: groups.length,
    totalMsgs,
    totalReplies,
    totalReactions,
    detectedFunding: extractFundingFromTexts(matchedTexts),
    detectedX: extractXFromTexts(matchedTexts),
  };
}

/* ---------------- Composite Tier Scoring Engine ---------------- */

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

/**
 * Mesin penilaian TIER gabungan (Funding Jelas + X Rame + Komentar Grup Banyak):
 * - TIER S: funding jelas + X rame + komentar grup banyak, ATAU funding besar/Tier-1 VC + ramai dibahas grup,
 *   ATAU konsensus viral lintas 3 grup dengan ratusan komentar.
 * - TIER A: minimal 2 sinyal solid (atau 1 sinyal kuat seperti funding jelas / X besar / komentar grup ramai).
 * - TIER B: ada sinyal sedang (dibahas di 1-2 grup / komentar cukup / funding awal).
 * - TIER C: sinyal tipis / 1 post sepi / belum teruji.
 */
export function computeCompositeTier(input: {
  funding?: string | null;
  tokenomics?: string | null;
  xFollowers?: string | null;
  hasXAccount?: boolean;
  hasClearAirdrop?: boolean;
  hasInstantMoney?: boolean;
  tgStats: Tg3GroupStats;
  category?: string | null;
  llmTier?: string | null;
}): CompositeTierResult {
  const funding = cleanSignalText(input.funding) || input.tgStats.detectedFunding;
  const tokenomics = cleanSignalText(input.tokenomics);
  const xFollowers = cleanSignalText(input.xFollowers) || input.tgStats.detectedX;
  const isNft = (input.category ?? "").toLowerCase() === "nft";
  const hasClearAirdrop = Boolean(input.hasClearAirdrop);
  const hasInstantMoney = Boolean(input.hasInstantMoney);

  // Pillar 1: Funding Clarity (0..40)
  const fundingUsdM = parseFundingAmountM(funding);
  const tier1Vc = hasTier1Backer(funding);
  const hasClearFunding = Boolean(funding) && (fundingUsdM >= 0.5 || tier1Vc || /\$\d|backed|labs|ventures|capital|seed|series/i.test(funding));

  let fundingScore = 0;
  if (fundingUsdM >= 15 || (fundingUsdM >= 5 && tier1Vc)) fundingScore = 40;
  else if (fundingUsdM >= 3 || tier1Vc) fundingScore = 32;
  else if (hasClearFunding) fundingScore = 24;
  else if (tokenomics) fundingScore = 10;

  // Pillar 2: X / Twitter Hype (0..30)
  const xCount = parseXFollowers(xFollowers);
  const isXRame = xCount >= 40_000;
  let xScore = 0;
  if (xCount >= 100_000) xScore = 30;
  else if (xCount >= 40_000) xScore = 24;
  else if (xCount >= 15_000) xScore = 16;
  else if (xCount >= 5_000) xScore = 8;
  else if (input.hasXAccount) xScore = 4;

  // Pillar 3: 3-Group Telegram Comments & Consensus (0..40)
  const { groupsCount, totalReplies, totalReactions, totalMsgs } = input.tgStats;
  const isKomentarBanyak = totalReplies >= 120 || (groupsCount >= 2 && totalReplies >= 60);

  let tgScore = 0;
  if (totalReplies >= 400 || (groupsCount >= 3 && totalReplies >= 180) || (groupsCount >= 2 && totalReplies >= 220)) tgScore = 40;
  else if (totalReplies >= 180 || (groupsCount >= 2 && totalReplies >= 90)) tgScore = 32;
  else if (totalReplies >= 70 || (groupsCount >= 2 && totalReplies >= 35)) tgScore = 24;
  else if (totalReplies >= 25 || totalMsgs >= 3 || groupsCount >= 2) tgScore = 16;
  else if (totalMsgs >= 1 && (totalReplies >= 8 || totalReactions >= 20)) tgScore = 9;
  else if (totalMsgs >= 1) tgScore = 4;

  // Bonus kejelasan airdrop (link aktif + reward/task/eligibility jelas)
  const clarityBonus = hasClearAirdrop ? 8 : 0;
  const score = Math.min(100, fundingScore + xScore + tgScore + clarityBonus);

  // Tentukan tier akhir berdasarkan aturan Boss:
  // TIER S = ramai di komentar + semua kejelasan airdropnya ada (atau funding/VC besar + buzz grup)
  let tier: TierLetter = "C";
  const allThreePillars = hasClearFunding && isXRame && isKomentarBanyak;
  const strongFundingAndBuzz = hasClearFunding && (fundingUsdM >= 5 || tier1Vc) && (totalReplies >= 60 || groupsCount >= 2);
  const fundingAndHighBuzz = hasClearFunding && groupsCount >= 2 && totalReplies >= 120;
  const fundingAndBigX = hasClearFunding && xCount >= 50_000 && (totalReplies >= 25 || totalMsgs >= 2);
  const viralClearAirdrop =
    hasClearAirdrop &&
    ((groupsCount >= 2 && totalReplies >= 150) || totalReplies >= 300 || (groupsCount >= 3 && totalReplies >= 90));
  const viral3Groups = (groupsCount >= 3 && totalReplies >= 600) || (totalReplies >= 1200 && totalReactions >= 600);

  if (
    hasInstantMoney ||
    allThreePillars ||
    strongFundingAndBuzz ||
    fundingAndHighBuzz ||
    fundingAndBigX ||
    viralClearAirdrop ||
    viral3Groups ||
    score >= 70
  ) {
    tier = "S";
  } else if (
    score >= 34 ||
    (hasClearFunding && (totalReplies >= 15 || groupsCount >= 2)) ||
    (hasClearAirdrop && (totalReplies >= 60 || (groupsCount >= 2 && totalReplies >= 30))) ||
    totalReplies >= 150 ||
    (xCount >= 50_000 && totalMsgs >= 1)
  ) {
    tier = "A";
  } else if (score >= 14 || totalMsgs >= 2 || totalReplies >= 20 || hasClearFunding || xCount >= 10_000) {
    tier = "B";
  } else {
    tier = "C";
  }

  // Guard NFT: koleksi NFT tanpa funding jelas, tanpa X rame, tanpa instant money & komentar < 300 maksimal Tier A
  if (isNft && !hasInstantMoney && !hasClearFunding && !isXRame && totalReplies < 300) {
    if (tier === "S") tier = "A";
    if (tier === "A" && totalReplies < 120 && xCount < 20_000) tier = "B";
  }

  // LLM tier hanya boleh sedikit mengangkat bila ada bukti dasar (bukan 0 sinyal)
  if (input.llmTier === "S" && tier === "B" && (hasClearFunding || isXRame || totalReplies >= 60)) {
    tier = "A";
  }

  // Bangun penjelasan singkat buat tooltip hover di TierBadge & deskripsi kartu tanpa LLM
  const parts: string[] = [];
  if (hasInstantMoney) {
    parts.push("⚡ Instant money");
  }
  if (funding) {
    const shortF = funding.length > 28 ? `${funding.slice(0, 26).trim()}…` : funding;
    parts.push(`Funding ${shortF}`);
  }
  if (xFollowers) {
    parts.push(`X ${xFollowers}`);
  }
  if (groupsCount > 0) {
    const repPart = totalReplies > 0 ? `${formatCompact(totalReplies)} komentar` : `${totalMsgs} post`;
    const reaPart = totalReactions >= 50 ? `, ${formatCompact(totalReactions)} reaksi` : "";
    parts.push(`${groupsCount} grup (${repPart}${reaPart})`);
  }
  if (hasClearAirdrop) {
    parts.push("Airdrop jelas");
  }
  const reason =
    parts.length > 0
      ? parts.join(" · ")
      : "Belum terdeteksi di 3 grup Telegram · sinyal awal";

  return {
    tier,
    score,
    reason,
    signals: {
      funding,
      fundingUsdM,
      hasClearFunding,
      hasTier1Backer: tier1Vc,
      hasInstantMoney,
      xFollowers,
      xCount,
      isXRame,
      groupsCount,
      totalReplies,
      totalReactions,
      totalMsgs,
      isKomentarBanyak,
    },
  };
}

/* ---------------- Project ↔ 3-Group Domain + Opportunity Matcher ---------------- */

function oppNormKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 4)
    .join(" ");
}

function sameProjectByDomainOrBrand(pHints: StrictHints, opp: CachedOppRow): boolean {
  // Guard khusus Titan Exchange vs TitanX
  const pLower = pHints.name.toLowerCase();
  const oLower = opp.name.toLowerCase();
  if (
    (pLower === "titan exchange" && (oLower.includes("titanx") || (opp.url ?? "").toLowerCase().includes("titanx"))) ||
    (oLower === "titan exchange" && (pLower.includes("titanx") || pHints.domain?.includes("titanx")))
  ) {
    return false;
  }

  // Guard khusus AGNT Hub vs agnt.trade
  if (
    (pLower.includes("agnt hub") && (opp.url ?? "").toLowerCase().includes("agnt.trade")) ||
    (oLower.includes("agnt hub") && pHints.domain?.includes("agnt.trade"))
  ) {
    return false;
  }

  // 1. Domain / URL path key persis sama = garapan yang sama (kunci utama link manual!)
  if (pHints.domain && opp.hints.domain && pHints.domain === opp.hints.domain) return true;
  if (pHints.urlKeys.length > 0 && opp.hints.urlKeys.length > 0) {
    const oppKeySet = new Set(opp.hints.urlKeys);
    if (pHints.urlKeys.some((k) => k.length >= 5 && oppKeySet.has(k))) return true;
  }
  if (
    pHints.domainStem &&
    opp.hints.domainStem &&
    !GENERIC_WORDS.has(pHints.domainStem) &&
    pHints.domainStem === opp.hints.domainStem
  ) {
    return true;
  }
  // pathBrand hanya cocok jika tidak ada domain berbeda yang saling bertentangan
  if (
    pHints.pathBrand &&
    opp.hints.pathBrand &&
    !GENERIC_WORDS.has(pHints.pathBrand) &&
    pHints.pathBrand === opp.hints.pathBrand &&
    (!pHints.domain || !opp.hints.domain || pHints.domain === opp.hints.domain)
  ) {
    return true;
  }

  // Tolak fallback nama jika keduanya punya domain langsung yang jelas berbeda!
  if (pHints.domain && opp.hints.domain && pHints.domain !== opp.hints.domain) return false;

  // 2. Fallback pencocokan nama KETAT (normKey persis sama, atau primaryBrand + semua strongTokens cocok)
  const pk = oppNormKey(pHints.name);
  const ok = oppNormKey(opp.name);
  if (pk && ok && !GENERIC_WORDS.has(pk) && pk === ok) return true;

  if (
    pHints.strongTokens.length > 0 &&
    opp.hints.strongTokens.length > 0 &&
    !GENERIC_WORDS.has(pHints.primaryBrand) &&
    pHints.primaryBrand.length >= 4 &&
    pHints.primaryBrand === opp.hints.primaryBrand
  ) {
    const shorter = pHints.strongTokens.length <= opp.hints.strongTokens.length ? pHints.strongTokens : opp.hints.strongTokens;
    const longerSet = new Set(pHints.strongTokens.length <= opp.hints.strongTokens.length ? opp.hints.strongTokens : pHints.strongTokens);
    if (shorter.every((t) => longerSet.has(t))) return true;
  }

  return false;
}

/**
 * Cari nama project resmi di arsip `opportunities` (3 grup terkunci) berdasarkan DOMAIN / URL
 * ketika user menambahkan link garapan secara manual.
 */
export function findTrackedOppByUrl(rawUrl: string): { name: string; funding: string; xFollowers: string; category?: string } | null {
  const hints = buildStrictHints({ id: 0, name: "", url: rawUrl });
  // Wajib punya identitas URL spesifik (domain langsung, PaaS subdomain, ID campaign/quest unik, atau namespace brand org)
  const specificKeys = hints.urlKeys.filter((k) => k.length >= 5);
  if (!hints.domain && specificKeys.length === 0 && (!hints.pathBrand || GENERIC_WORDS.has(hints.pathBrand))) {
    return null;
  }

  const opps = getAllowedOppSnapshot();
  for (let i = opps.length - 1; i >= 0; i--) {
    const o = opps[i];
    const domainHit = Boolean(hints.domain && o.hints.domain && hints.domain === o.hints.domain);
    const stemHit = Boolean(
      hints.domainStem &&
      o.hints.domainStem &&
      !GENERIC_WORDS.has(hints.domainStem) &&
      hints.domainStem === o.hints.domainStem,
    );
    const urlKeyHit =
      specificKeys.length > 0 &&
      o.hints.urlKeys.length > 0 &&
      specificKeys.some((k) => o.hints.urlKeys.includes(k));
    const pathHit = Boolean(
      hints.pathBrand &&
      o.hints.pathBrand &&
      !GENERIC_WORDS.has(hints.pathBrand) &&
      hints.pathBrand === o.hints.pathBrand &&
      (!hints.domain || !o.hints.domain || hints.domain === o.hints.domain),
    );
    if (domainHit || stemHit || urlKeyHit || pathHit) {
      return {
        name: o.name,
        funding: cleanSignalText(o.funding),
        xFollowers: cleanSignalText(o.x_followers),
      };
    }
  }
  return null;
}

/**
 * Intel Telegram lengkap untuk SATU project di Garapan (termasuk link manual!):
 * - Track dari DOMAIN URL + brand ketat ke 3 grup Telegram (`tg_messages`) & `opportunities`
 * - Mengembalikan daftar grup mana saja yang bahas proyeknya (`sources`), tier komposit,
 *   penjelasan tier (`tierReason`), serta funding & X followers terbaik.
 */
export function getProjectTelegramIntel(
  p: ProjectIdentity & { category?: string | null },
): ProjectTelegramIntel {
  const hints = buildStrictHints(p);
  const tgStats = scanTg3GroupIntel(p);

  let enr: Enrichment | null = null;
  try {
    enr = p.enrichment ? (JSON.parse(p.enrichment) as Enrichment) : null;
  } catch {
    enr = null;
  }

  // Gabung sumber grup & sinyal dari opportunities (cocok lewat DOMAIN atau brand!)
  const oppRows = getAllowedOppSnapshot();
  const byChat = new Map<string, { group: string; link: string; replies?: number; msgs?: number }>();

  // 1. Masukkan semua grup yang ketemu dari scan domain/brand di tg_messages (3 grup)
  for (const g of tgStats.groups) {
    byChat.set(g.username, {
      group: g.group,
      link: g.link,
      replies: g.replies,
      msgs: g.msgs,
    });
  }

  let oppFunding = "";
  let oppTokenomics = "";
  let oppX = "";
  let bestOppTier: string | null = null;
  const rank: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };

  for (const o of oppRows) {
    if (!sameProjectByDomainOrBrand(hints, o)) continue;
    if (!oppFunding) oppFunding = cleanSignalText(o.funding);
    if (!oppTokenomics) oppTokenomics = cleanSignalText(o.tokenomics);
    if (!oppX) oppX = cleanSignalText(o.x_followers);
    if (rank[o.tier] !== undefined && (bestOppTier === null || rank[o.tier] < rank[bestOppTier])) {
      bestOppTier = o.tier;
    }
    const chat = normalizeTgUsername(o.source);
    if (chat && !byChat.has(chat)) {
      byChat.set(chat, { group: canonicalTgGroupLabel(chat), link: o.link });
    }
  }

  const finalFunding = cleanSignalText(enr?.funding) || oppFunding || tgStats.detectedFunding;
  const finalX = oppX || tgStats.detectedX;
  const hasXAccount = Boolean(enr?.x && /(?:x|twitter)\.com\/[A-Za-z0-9_]+/i.test(enr.x));

  const sources = [...byChat.values()];
  const hasAnyEvidence =
    tgStats.totalMsgs > 0 || sources.length > 0 || Boolean(finalFunding) || Boolean(finalX) || Boolean(bestOppTier);

  if (!hasAnyEvidence) {
    return {
      tier: "C",
      tierReason: "Belum ada pembahasan di 3 grup Telegram · sinyal awal",
      funding: null,
      xFollowers: null,
      sources: [],
      tgStats,
    };
  }

  const scored = computeCompositeTier({
    funding: finalFunding,
    tokenomics: oppTokenomics,
    xFollowers: finalX,
    hasXAccount,
    tgStats,
    category: p.category,
    llmTier: bestOppTier,
  });

  return {
    tier: scored.tier,
    tierReason: scored.reason,
    funding: finalFunding || null,
    xFollowers: finalX || null,
    sources,
    tgStats,
  };
}
