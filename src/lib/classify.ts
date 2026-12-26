import type { Category } from "./types";

export interface ClassifyInput {
  name?: string | null;
  title?: string | null;
  body?: string | null;
  url?: string | null;
  reasons?: string | null;
  llmType?: string | null;
}

const VALID_CATEGORIES = new Set<string>([
  "testnet",
  "mainnet",
  "retro",
  "quest",
  "nft",
  "waitlist",
  "node",
  "social",
  "bot",
  "other",
]);

export function normalizeCategory(v: unknown): Category | null {
  const s = String(v ?? "").toLowerCase().trim();
  return VALID_CATEGORIES.has(s) ? (s as Category) : null;
}

/**
 * Klasifikasi jenis garapan/peluang secara konsisten (single source of truth
 * buat tab Peluang, aksi Garap/adopt, maupun deteksi otomatis Garapan).
 */
export function classifyOpportunity(input: ClassifyInput): Category {
  const name = (input.name ?? "").trim();
  const title = (input.title ?? "").trim();
  const body = (input.body ?? "").trim();
  const url = (input.url ?? "").trim();
  const reasons = (input.reasons ?? "").trim();

  const core = `${name}\n${title}\n${body}\n${url}`;
  const t = core.toLowerCase();
  const u = url.toLowerCase();
  const r = reasons.toLowerCase();
  const nm = name.toLowerCase();

  // Buang footer generik seperti "Airdrop Finder Bot: https://t.me/myAirdropFinderBot"
  // supaya project non-bot tidak salah masuk kategori bot.
  const cleanedT = t.replace(/airdrop\s*finder\s*bot\s*:\s*https?:\/\/\S+/g, "");

  // 1. Telegram Bot / Mining App
  const urlIsBot = /t\.me\/[a-z0-9_]*bot\b|t\.me\/[^/\s]+\/app\?startapp|[?&]startapp=/i.test(u);
  const bodyHasRealBot =
    !u &&
    /t\.me\/(?!myairdropfinderbot\b)[a-z0-9_]*bot\b|t\.me\/[^/\s]+\/app\?startapp|[?&]startapp=/i.test(cleanedT);
  const textIsBot =
    /_bot\b/.test(nm) ||
    /\b(telegram\s+(mining\s+)?bot|tap[- ]?to[- ]?earn|start\s+mine|mining\s+and\s+earn|buy\s+\w+\s+for\s+mining)\b/.test(
      cleanedT,
    ) ||
    /https?:\/\/mine\./.test(cleanedT) ||
    /\b(bot\s+mining\s+telegram|mining\s+bot\s+telegram|bot\s+telegram\s+mining|bot\s+mining\s+ton)\b/.test(r);

  if (urlIsBot || bodyHasRealBot || textIsBot) return "bot";

  // 2. Node / Validator / DePIN Node
  if (
    /\b(run(ning)?\s+(a\s+)?node|validator|depin\s+node|docker\s+node|vps\s+node|light\s+node|node\s+runner)\b/.test(t)
  ) {
    return "node";
  }

  // 3. Testnet / Devnet (hanya cek core text/url — jangan ketipu kalimat negatif di reasons)
  if (/\b(testnet|devnet|sepolia|holesky|amoy|faucet)\b|testnet[-./]/.test(t)) {
    return "testnet";
  }

  // 4. NFT (Mint, Freemint, GTD, Supply NFT <= 100k, .art, OpenSea/MagicEden, Genesis WL, Punks/Apes/Toons/ASCII)
  let supplyNft = false;
  const supplyRe = /supply\s*[:=]?\s*(\d[\d,.]*|tba)\b/g;
  for (const m of t.matchAll(supplyRe)) {
    const idx = m.index ?? 0;
    const before = t.slice(Math.max(0, idx - 6), idx);
    if (before.includes("%")) continue; // skip tokenomics seperti "5% supply"
    const val = m[1];
    if (val === "tba") {
      if (/mint|nft|\bwl\b|whitelist|waitlist/.test(t)) supplyNft = true;
    } else {
      const num = Number(val.replace(/[,.]/g, ""));
      if (num >= 10 && num <= 100_000) supplyNft = true;
    }
  }
  if (/\b\d{2,5}\s+supply\b/.test(t)) supplyNft = true;

  const nftDomain = /https?:\/\/[^/\s]+\.art\b|opensea\.io|magiceden|tensor\.trade|blur\.io/.test(t);
  const nftExplicit =
    /\bnfts?\b|free\s*mint|paid\s*mint|\bmint\s+(price|date|here|live|game|pass|wl|now|on\b)|\bminting\b|\bgtd\b|nft[-_ ]?whitelist|ordinals?|\bordi\b|\bpfp\b|og\s+pass|genesis\s+(whitelist|wl|pass|mint|nft)|\/wl\.html\b/.test(
      t,
    );
  const nftCollectionWords =
    /\b(punks?|apes?|toons?|ascii)\b/.test(t) && /whitelist|waitlist|\bwl\b|mint|mission|supply|nft/.test(t);
  const nftReason =
    /(waitlist|freemint|koleksi|proyek|projek)\s+nft\b|nft\s+freemint|mint\s+nft|art\/mint/.test(r) &&
    !/bukan\s+(proyek\s+)?nft/.test(r);

  if (nftExplicit || nftDomain || supplyNft || nftCollectionWords || nftReason) {
    return "nft";
  }

  // 5. Mainnet (explicit mainnet atau aksi on-chain DEX/bridge live)
  if (
    /\bmainnet\b/.test(t) ||
    (/\bbridge\s+to\b/.test(t) && /\b(uniswap|pancakeswap|swap|sell\s+on|airdrop)\b/.test(t))
  ) {
    return "mainnet";
  }

  // 6. Social spesifik (creator video / X premium)
  if (/\b(creator\s+video|post\s+your\s+video\s+on\s+x|x\s+premium\s+user)\b/.test(t)) {
    return "social";
  }

  // 7. Platform Quest khusus (Galxe, Zealy, Layer3, TaskOn, QuestN, Intract, Carv, Superboard, Rally, Guild, Gate activity)
  if (
    /(galxe\.com|zealy\.io|layer3\.xyz|crew3|questn\.com|taskon\.xyz|intract\.io|carv\.io|superboard\.xyz|rally\.fun|guild\.xyz|web3\.gate\.com\/[^\s]*activity|\bquest\.[a-z0-9-]+|\/(quests?|campaigns?|missions?)\/)/.test(
      t,
    )
  ) {
    return "quest";
  }

  // 8. Waitlist / Whitelist non-NFT / Allowlist / Pre-launch / Early Access / Limited Spots
  const explicitWaitlist =
    /\b(waitlist|whitelist|allowlist|pre[- ]?launch|early[- ]?access|\d+\s+spots?)\b|waitlist\.|\/(waitlist|whitelist|early-access|prelaunch)\b/.test(
      t,
    );
  const closedEarlyAccess = /early\s+access\s+applications?\s+(are|is)\s+(officially\s+)?closed/.test(t);
  const eligibilityOnly = /\bcheck\s+(your\s+)?(eligibility|points?|allocation)\b/.test(t) && !/whitelist|waitlist/.test(t);
  const hasNewTasks = /\bhave\s+(\d+\s+)?new\s+(tasks?|quests?)\b/.test(t);
  if (explicitWaitlist && !closedEarlyAccess && !eligibilityOnly && !hasNewTasks) {
    return "waitlist";
  }

  // 9. Quest / Points / Daily Tasks / Campaigns / Reward Pools
  if (
    /\b(quests?|missions?|campaigns?|new\s+tasks?|daily\s+(task|check[- ]?in|login)|check[- ]?in\s+(everyday|minimal)|open\s+(box|crate)|advent\s+\d|season\s+\d|week\s+\d|claim\s+points|earn\s+points|reward\s*pool|spin\s+and\s+open|task\s+update\s+every\s+day)\b|\/(tasks?|xp|rewards?)\b/.test(
      t,
    )
  ) {
    return "quest";
  }

  // 10. Social umum (connect X & TG, follow, retweet, KYC)
  if (
    /connect\s+(your\s+)?(x|twitter)\s*(&|and)\s*(telegram|tg)\b|follow|retweet|\brt\b|\bsocials\b|\bkyc\b|connect\s+(with\s+)?x\b/.test(
      t,
    )
  ) {
    return "social";
  }

  // 11. Retroactive
  if (/\bretro(active)?\b/.test(t)) return "retro";

  // 12. Fallback ke kategori LLM hanya jika bukan other & tidak bertentangan
  const llm = normalizeCategory(input.llmType);
  if (llm && llm !== "other" && llm !== "nft" && llm !== "mainnet" && llm !== "testnet") {
    return llm;
  }

  return "other";
}

/**
 * Deteksi cepat kategori dari URL saja (dipakai parseLink & auto-hint form + Tambah).
 */
export function classifyUrlHint(rawUrl: string): Category {
  const s = (rawUrl ?? "").trim();
  if (!s) return "other";
  const lower = s.toLowerCase();

  if (/t\.me\/[a-z0-9_]*bot\b|t\.me\/[^/\s]+\/app\?startapp|[?&]startapp=|https?:\/\/mine\./.test(lower)) {
    return "bot";
  }
  if (/testnet|devnet|sepolia|holesky|amoy|faucet/.test(lower)) {
    return "testnet";
  }
  if (
    /opensea\.io|magiceden|tensor\.trade|blur\.io|https?:\/\/[^/\s]+\.art\b|freemint|free-mint|nft[-_]?whitelist|\/mint\b|\/wl\.html\b/.test(
      lower,
    )
  ) {
    return "nft";
  }
  if (
    /galxe\.com|galaxy\.eco|zealy\.io|crew3\.xyz|layer3\.xyz|questn\.com|taskon\.xyz|intract\.io|carv\.io|superboard\.xyz|rally\.fun|guild\.xyz|web3\.gate\.com\/.*activity|quest\.|\/(quests?|campaigns?|tasks?|missions?|xp)\b/.test(
      lower,
    )
  ) {
    return "quest";
  }
  if (/waitlist\.|\/(waitlist|whitelist|allowlist|early-access|prelaunch)\b/.test(lower)) {
    return "waitlist";
  }
  if (/mainnet/.test(lower)) {
    return "mainnet";
  }
  if (/validator|\/node\b/.test(lower)) {
    return "node";
  }
  return "other";
}
