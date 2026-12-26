import db from "./db";
import { GENERIC_WORDS, localDay, nameTokens, type Enrichment } from "./types";
import { ALLOWED_TG_SQL_IN, canonicalTgGroupLabel, isAllowedTgChat } from "./tgSources";

export interface ProjectIdentity {
  id: number;
  name: string;
  url: string;
  notes?: string;
  enrichment?: string | null;
}

export interface StrictHints {
  name: string;
  primaryBrand: string;
  brandPhrase: string;
  /** Kata kunci unik yang cukup kuat berdiri sendiri (mis. "nulora", "etherbubu", "hypest", "dachain") */
  strongTokens: string[];
  /** Handle X & channel TG resmi project */
  handle: string | null;
  /** Domain inti (mis. "actionmodel.com", "jumper.xyz", "umbra-web-v2.vercel.app") */
  domain: string | null;
  /** Stem domain non-generik (mis. "dachain" dari dachain.tech agar dachain.io ikut ke-track) */
  domainStem: string | null;
  /** Khusus platform seperti guild.xyz/etherbubu/... atau app.galxe.com/quest/AGNTHub/... — segmen unik */
  pathBrand: string | null;
  /** ID unik/path quest di host berbagi (mis. "gczjdtzu7d", "galxe.com/quest/coincamps") */
  urlKeys: string[];
}

export interface TaskSeed {
  title: string;
  freq: "daily" | "weekly" | "once";
  onchain?: boolean;
  chain?: string;
  link?: string;
  source?: string;
  date?: string;
}

/** Pesan ringkasan harian/mingguan/digest grup — bukan berita/task garapan spesifik. */
export const RECAP_REGEX =
  /daily\s+recap|weekly\s+recap|rekap(\s|harian)|ringkasan\s+(hari|harian)|recap\s+-|\bmint\s+today\b|\blist\s+mint\b|\btoday'?s?\s+mints?\b|\btop\s+airdrops?\s+list\b/i;

export const CLOSED_OR_NO_AIRDROP_REGEX =
  /\b(campaign\s+has\s+ended|allocations?\s+are\s+now\s+being\s+calculated|snapshots?\s+(?:are|is|has\s+been)\s+complete|are\s+officially\s+closed|officially\s+closed|wl\s+is\s+closed|closed\s+with|discontinuation\s+notice|no\s+airdrop(?:\s+allocation)?|dev\s+menghilang|rug\s*pull|scam\s+alert|less\s+than\s+\d+\s+hours?\s+left|ends?\s+in\s+\d+\s+hours?|winner\s*list|congratulations\s+to\s+(?:the\s+)?winners?)\b/i;

export function isClosedOrNoAirdrop(text: string): boolean {
  return Boolean(text && CLOSED_OR_NO_AIRDROP_REGEX.test(text));
}

export const GENERIC_HOSTS = new Set([
  "t.me", "telegram.me", "telegram.dog", "telegram.org", "x.com", "twitter.com", "t.co", "linktr.ee",
  "discord.gg", "discord.com", "youtube.com", "youtu.be", "google.com", "play.google.com", "apps.apple.com",
  "docs.google.com", "forms.gle", "bit.ly", "cutt.ly", "github.com", "gitlab.com", "medium.com",
  "mirror.xyz", "paragraph.xyz", "substack.com", "gitbook.io", "notion.site", "notion.so", "airtable.com",
  "tally.so", "typeform.com", "lu.ma", "luma.com", "coingecko.com", "coinmarketcap.com",
  "galxe.com", "zealy.io", "layer3.xyz", "intract.io", "carv.io", "taskon.xyz",
  "questn.com", "guild.xyz", "superboard.xyz", "rally.fun", "opensea.io", "magiceden.io", "blur.io",
  "alphabot.app", "premint.xyz", "heymint.xyz", "subber.xyz", "warpcast.com", "farcaster.xyz",
  "gate.com", "bgw.live", "binance.com", "okx.com", "bybit.com", "bitget.com",
]);

/** PaaS / hosting publik: subdomain adalah identitas project (umbra-web-v2.vercel.app ≠ vercel.app, drowzy-apes-story.surge.sh ≠ surge.sh). */
export const PAAS_ROOTS = new Set([
  "vercel.app", "netlify.app", "pages.dev", "github.io", "web.app", "surge.sh",
  "firebaseapp.com", "herokuapp.com", "railway.app", "fly.dev", "onrender.com",
]);

const SUBDOMAIN_PREFIX_RE =
  /^(www|app|testnet|dev|devnet|portal|quest|dashboard|airdrop|earn|waitlist|whitelist|checker|apply|train|join|interstellar|genesis|origin|points?|fanpass|fanszn|claim|trade|beta|alpha|early|web3|x)\./i;

const TG_RESERVED_PATHS = new Set(["joinchat", "proxy", "share", "addstickers", "iv", "c", "s", "addlist"]);
const X_RESERVED_PATHS = new Set([
  "home", "search", "i", "intent", "share", "hashtag", "explore", "settings", "compose", "notifications", "messages",
]);
const GENERIC_ORG_SEGMENTS = new Set([
  "quest", "quests", "explore", "home", "dashboard", "invite", "join", "rewards", "badges", "space", "spaces",
  "loyalty", "communities", "bounties", "overview", "collection", "collections", "item", "assets", "drop", "drops",
  "forms", "viewform", "activity", "detail", "share", "campaign", "campaigns", "event", "events", "d", "e", "u", "s", "c", "id", "en",
]);

/** True jika URL adalah permalink pesan/invite di Telegram (bukan website/bot/mini-app resmi project). */
export function isTgPostPermalink(rawUrl: string): boolean {
  try {
    const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host !== "t.me" && host !== "telegram.me" && host !== "telegram.dog") return false;
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs.length === 0) return true;
    const first = segs[0].toLowerCase();
    if (first.startsWith("+") || TG_RESERVED_PATHS.has(first)) return true;
    // Permalink pesan grup/channel: t.me/<chat>/<msgId> atau t.me/c/<id>/<msgId>
    if (segs.length >= 2 && /^\d+$/.test(segs[1])) return true;
    // Izinkan mini-app bot resmi: t.me/<name>bot/<appSlug>
    if (segs.length === 2 && /bot$/i.test(first) && /^[a-z0-9_]+$/i.test(segs[1])) return false;
    if (segs.length >= 2) return true;
    return false;
  } catch {
    return /t\.me\/(?:s\/|c\/|\+|joinchat\/|[^/\s]+\/\d+)/i.test(rawUrl);
  }
}

/** True jika host adalah platform hosting/sosial/quest bersama (bukan domain brand tunggal). */
export function isGenericHost(host: string): boolean {
  const h = host.replace(/^www\./, "").toLowerCase();
  const parts = h.split(".");
  const apex = parts.length >= 2 ? parts.slice(-2).join(".") : h;
  const stripped = h.replace(SUBDOMAIN_PREFIX_RE, "");
  return GENERIC_HOSTS.has(h) || GENERIC_HOSTS.has(apex) || GENERIC_HOSTS.has(stripped) || PAAS_ROOTS.has(apex);
}

/** True jika pesan terlihat seperti daftar multi-project / digest (mis. "Mint Today" atau >= 4 domain project unik). */
export function isMultiProjectDigest(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 260);
  if (RECAP_REGEX.test(head)) return true;
  if (/^\s*(?:daily|weekly)\s+recap\b|^\s*(?:mint\s+today|list\s+mint|today'?s?\s+mints?)\b/im.test(head)) return true;

  const urls = extractUrls(text);
  const projectHosts = new Set<string>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      const parts = host.split(".");
      const apex = parts.length >= 2 ? parts.slice(-2).join(".") : host;
      if (GENERIC_HOSTS.has(host) || GENERIC_HOSTS.has(apex)) continue;
      if (PAAS_ROOTS.has(apex)) {
        projectHosts.add(host);
      } else {
        projectHosts.add(host.replace(SUBDOMAIN_PREFIX_RE, ""));
      }
    } catch {
      /* ignore */
    }
  }
  return projectHosts.size >= 4;
}

function escRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Bangun identitas brand yang KETAT untuk sebuah garapan:
 * - "Nulora Genesis Whitelist" → primaryBrand "nulora", domain "nulora.io" (JANGAN cocokkan "genesis"/"whitelist"!)
 * - "EtherBubu x Conso Freemint WL" → primaryBrand "etherbubu", pathBrand "etherbubu" (JANGAN cocokkan "conso" sendirian / "freemint"!)
 * - "Action Model" → brandPhrase "action model", domain "actionmodel.com", alias "actionfi"
 * - "DAC Quantum Blockchain (Dachain)" → strongTokens ["dac", "dachain", "dacscan"], domain "dachain.tech"
 * - "Titan Exchange" → brandPhrase "titan exchange" (JANGAN nyasar ke project lain!)
 * - "TitanX" → primaryBrand "titanx", domain "titanx.cc"
 */
export function buildStrictHints(p: ProjectIdentity): StrictHints {
  const rawName = (p.name ?? "").trim();

  // Jika nama berbentuk kolaborasi "BrandA x BrandB ...", brand utama adalah sisi kiri ("BrandA")
  const preCollab = rawName.split(/\s+[x×]\s+/i)[0]?.trim() || rawName;

  // Bersihkan isi kurung & kata generik untuk mendapatkan frasa brand inti
  const withoutParens = preCollab.replace(/\([^()]*\)/g, " ");
  const brandWords = (withoutParens.match(/[A-Za-z0-9]+/g) ?? []).filter(
    (w) => /[a-z]/i.test(w) && !GENERIC_WORDS.has(w.toLowerCase()),
  );
  const fullWords = (rawName.replace(/\([^()]*\)/g, " ").match(/[A-Za-z0-9]+/g) ?? []).filter(
    (w) => w.length >= 2 && /[a-z]/i.test(w) && !GENERIC_WORDS.has(w.toLowerCase()),
  );

  // JANGAN PERNAH jatuh ke kata kerja/generik ("Complete", "Instant", "New Nft", "404")!
  // Bila semua kata individualnya generik, biarkan kosong agar hanya mencocokkan domain/URL spesifik.
  const brandPhrase =
    brandWords.length > 0
      ? brandWords.join(" ").toLowerCase()
      : fullWords.length >= 2
        ? fullWords.slice(0, 2).join(" ").toLowerCase()
        : "";

  const primaryBrand = (brandWords[0] ?? brandPhrase).toLowerCase();

  const strongSet = new Set<string>();
  // Isi kurung & ticker ALL-CAPS (mis. (Dachain), DAC — WAJIB minimal 2 huruf, tolak angka murni seperti "200"/"1000")
  for (const paren of rawName.matchAll(/\(([^()]+)\)/g)) {
    for (const w of paren[1].match(/[A-Za-z0-9]+/g) ?? []) {
      const lw = w.toLowerCase();
      if (lw.length >= 2 && /[a-z]{2}/.test(lw) && !GENERIC_WORDS.has(lw)) strongSet.add(lw);
    }
  }
  for (const w of preCollab.match(/\b[A-Z]{2,6}\b/g) ?? []) {
    const lw = w.toLowerCase();
    if (!GENERIC_WORDS.has(lw)) strongSet.add(lw);
  }
  // Kata brand utama yang non-generik:
  // - Untuk nama multi-kata (mis. "Kin Identity", "Action Model"), hanya masukkan token jika panjang >= 6
  //   agar kata biasa seperti "identity" atau ticker 3 huruf tidak nyasar ke pesan project lain.
  const isMultiWord = brandWords.length >= 2;
  for (const w of brandWords) {
    const lw = w.toLowerCase();
    if (GENERIC_WORDS.has(lw) || !/[a-z]{2}/.test(lw)) continue;
    if (isMultiWord ? lw.length >= 6 : lw.length >= 4) strongSet.add(lw);
  }
  // Khusus "Action Model": di grup sering disebut "ActionFi" / "Action Models"
  if (rawName.toLowerCase() === "action model") {
    strongSet.add("actionfi");
    strongSet.add("actionmodel");
  }
  // Khusus "DAC Quantum Blockchain (Dachain)": juga pakai dacscan.io / da chain
  if (strongSet.has("dachain") || strongSet.has("dac")) {
    strongSet.add("dacscan");
  }

  let domain: string | null = null;
  let domainStem: string | null = null;
  let pathBrand: string | null = null;
  const urlKeys = new Set<string>();
  try {
    const rawUrl = (p.url ?? "").trim();
    if (rawUrl) {
      const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      const parts = host.split(".");
      const apex = parts.length >= 2 ? parts.slice(-2).join(".") : host;
      const stripped = host.replace(SUBDOMAIN_PREFIX_RE, "");

      if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
        const segs = u.pathname.split("/").filter(Boolean);
        // Hanya bot/channel resmi project (1 segmen, bukan permalink pesan t.me/grup/12345)
        if (segs.length === 1 && /^[a-z0-9_]{4,32}$/i.test(segs[0]) && !TG_RESERVED_PATHS.has(segs[0].toLowerCase())) {
          urlKeys.add(`t.me/${segs[0].toLowerCase()}`);
        }
      } else if (host === "github.com" || host === "gitlab.com") {
        // Repo GitHub/GitLab: JANGAN pernah pakai "github"/"gitlab" sebagai identitas project!
        const segs = u.pathname.split("/").filter(Boolean);
        if (segs.length >= 2) {
          const org = segs[0].toLowerCase();
          const repo = segs[1].toLowerCase().replace(/\.git$/, "");
          urlKeys.add(`${host}/${org}/${repo}`);
          const orgClean = org.replace(/-(labs|protocol|network|xyz|hq|org|io|finance|foundation|dev|team)$/i, "");
          if (orgClean.length >= 4 && !GENERIC_WORDS.has(orgClean)) {
            pathBrand = orgClean;
          } else if (repo.length >= 4 && !GENERIC_WORDS.has(repo)) {
            pathBrand = repo;
          }
        }
      } else if (PAAS_ROOTS.has(apex)) {
        // Subdomain PaaS utuh = identitas unik project (mis. drowzy-apes-story.surge.sh)
        if (host !== apex) {
          domain = host;
          urlKeys.add(host);
          const sub = parts[0].toLowerCase();
          if (sub && sub.length >= 4 && !GENERIC_WORDS.has(sub) && !sub.includes("-")) {
            strongSet.add(sub);
          }
        }
      } else if (!GENERIC_HOSTS.has(host) && !GENERIC_HOSTS.has(apex) && !GENERIC_HOSTS.has(stripped)) {
        // Domain project langsung (mis. train.actionmodel.com → actionmodel.com, waitlist.jumper.xyz → jumper.xyz)
        const isCollab = /\s+[x×]\s+/i.test(rawName);
        const root = apex.split(".")[0];
        const preSlug = preCollab.toLowerCase().replace(/[^a-z0-9]+/g, "");
        const rootMatchesPreCollab =
          !isCollab ||
          (root.length >= 3 && (preSlug.includes(root) || root.includes(primaryBrand.replace(/[^a-z0-9]/g, ""))));
        const partnerParam = u.searchParams.get("partner")?.trim().toLowerCase() ?? "";

        if (rootMatchesPreCollab) {
          domain = stripped.includes(".") ? stripped : apex;
          urlKeys.add(domain);
          if (apex !== domain && !GENERIC_HOSTS.has(apex)) urlKeys.add(apex);
          if (root && root.length >= 4 && !GENERIC_WORDS.has(root)) {
            domainStem = root;
            strongSet.add(root);
          }
        } else if (partnerParam && partnerParam.length >= 3) {
          // Collab quest di domain partner (mis. quest.dogeos.com/quests?partner=moar-finance):
          // JANGAN masukkan domainStem partner ("dogeos") ke strongTokens agar quest DogeOS lain tidak nyasar!
          urlKeys.add(`${host}${u.pathname.toLowerCase()}?partner=${partnerParam}`);
          urlKeys.add(`partner=${partnerParam}`);
        }
      } else {
        // Platform quest/sosial bersama (galxe.com, guild.xyz, zealy.io, superboard.xyz, docs.google.com, web3.gate.com, dll.)
        const segs = u.pathname.split("/").filter(Boolean);
        for (const s of segs) {
          const ls = s.toLowerCase();
          // ID campaign/form/quest unik panjang campuran huruf+angka (mis. GCUMBtZjzn, 1FAIpQLSfo..., 0xC438afF2)
          if (s.length >= 8 && /[a-z]/i.test(s) && /\d/.test(s)) {
            urlKeys.add(ls);
          }
        }
        // Query ID unik di platform aktivitas bersama (mis. web3.gate.com/id/activity/detail?id=735)
        const qId = u.searchParams.get("id") || u.searchParams.get("campaign");
        if (qId && qId.length >= 2) {
          urlKeys.add(`${host}${u.pathname.toLowerCase()}?id=${qId.toLowerCase()}`);
        }
        // Segmen brand/space HANYA di platform quest yang memang punya namespace org/project!
        const ORG_NAMESPACE_HOSTS = new Set([
          "galxe.com", "guild.xyz", "zealy.io", "layer3.xyz", "taskon.xyz", "questn.com", "intract.io", "superboard.xyz",
        ]);
        if (ORG_NAMESPACE_HOSTS.has(apex)) {
          const brandSeg = segs.find(
            (s) => {
              const ls = s.toLowerCase();
              return (
                s.length >= 4 &&
                s.length <= 36 &&
                !GENERIC_WORDS.has(ls) &&
                !GENERIC_ORG_SEGMENTS.has(ls) &&
                /^[a-z][a-z0-9_-]*$/i.test(s) &&
                !(s.length >= 10 && /[A-Z]/.test(s) && /[a-z]/.test(s) && /\d/.test(s))
              );
            },
          );
          if (brandSeg) {
            pathBrand = brandSeg.toLowerCase();
            urlKeys.add(`${apex}/${brandSeg.toLowerCase()}`);
            if (segs[0]?.toLowerCase() === "quest") {
              urlKeys.add(`${apex}/quest/${brandSeg.toLowerCase()}`);
            }
            if (segs[0]?.toLowerCase() === "quests") {
              urlKeys.add(`${apex}/quests/${brandSeg.toLowerCase()}`);
            }
          }
        }
      }
    }
  } catch {
    /* ignore bad url */
  }

  let handle: string | null = null;
  try {
    const enr: Enrichment | null = p.enrichment ? JSON.parse(p.enrichment) : null;
    const rawHandle = enr?.x?.match(/(?:x|twitter)\.com\/([A-Za-z0-9_]+)/i)?.[1]?.toLowerCase() ?? null;
    if (rawHandle && !X_RESERVED_PATHS.has(rawHandle) && !GENERIC_WORDS.has(rawHandle)) {
      handle = rawHandle;
    }
  } catch {
    /* ignore broken enrichment */
  }

  return {
    name: rawName,
    primaryBrand,
    brandPhrase,
    strongTokens: [...strongSet],
    handle,
    domain,
    domainStem,
    pathBrand,
    urlKeys: [...urlKeys],
  };
}

/**
 * Verifikasi KETAT apakah pesan Telegram benar-benar membahas garapan ini.
 * Mengembalikan "strong" jika pasti cocok, atau null jika tidak cocok.
 */
/** Cek apakah pesan jelas mengumumkan project LAIN di baris header atau domain utamanya bertentangan dengan project ini. */
function isOwnedByDifferentProject(rawText: string, t: string, h: StrictHints): boolean {
  const firstLine = (rawText.split(/\r?\n/).find((l) => l.trim().length > 0) ?? "").trim();
  const firstLower = firstLine.toLowerCase();
  const mentionsOursInHead =
    (h.domain && firstLower.includes(h.domain)) ||
    (h.domainStem && h.domainStem.length >= 4 && !GENERIC_WORDS.has(h.domainStem) && firstLower.includes(h.domainStem)) ||
    (h.brandPhrase && h.brandPhrase.length >= 4 && !GENERIC_WORDS.has(h.brandPhrase) && firstLower.includes(h.brandPhrase)) ||
    (h.pathBrand && h.pathBrand.length >= 4 && !GENERIC_WORDS.has(h.pathBrand) && firstLower.includes(h.pathBrand)) ||
    (h.strongTokens.some((tok) => tok.length >= 4 && !GENERIC_WORDS.has(tok) && new RegExp(`\\b${escRe(tok)}\\b`, "i").test(firstLower)));

  if (!mentionsOursInHead) {
    const isOtherAnnouncementHeader =
      /^(?:\[\s*)?(?:new\s+air\s*drops?|instant\s+[a-z0-9]|new\s+waitlist|new\s+whitelist|new\s+testnet)\b/i.test(firstLine) ||
      /\b(?:-\s*\$\d+\s*giveaway|public\s+beta|testnet\s+live|early\s+access\s+is\s+open)\b/i.test(firstLine);
    if (isOtherAnnouncementHeader) return true;
  }

  // Jika project punya dedicated domain dan pesan TIDAK menyebut domain/stem kita sama sekali,
  // cek apakah URL utama pesan adalah domain dedicated milik project lain!
  if (h.domain && !t.includes(h.domain) && (!h.domainStem || !t.includes(h.domainStem)) && !h.urlKeys.some((k) => k.length >= 5 && t.includes(k))) {
    const urls = extractUrls(rawText);
    const otherDedicated = urls.some((u) => {
      try {
        const host = new URL(u).hostname.replace(/^www\./, "").toLowerCase();
        const apex = host.split(".").slice(-2).join(".");
        const isOurAliasHost = h.strongTokens.some(
          (tok) => tok.length >= 4 && !GENERIC_WORDS.has(tok) && host.includes(tok),
        );
        return !GENERIC_HOSTS.has(host) && !GENERIC_HOSTS.has(apex) && !PAAS_ROOTS.has(apex) && !host.includes(h.domain!) && !isOurAliasHost;
      } catch {
        return false;
      }
    });
    if (otherDedicated && !mentionsOursInHead) return true;
  }

  return false;
}

export function strictMatchesProject(rawText: string, h: StrictHints): "strong" | null {
  if (!rawText) return null;
  // Daily recap / multi-project digest bukan berita/task untuk 1 project spesifik!
  if (RECAP_REGEX.test(rawText.slice(0, 260))) return null;
  if (isMultiProjectDigest(rawText)) return null;

  const t = rawText.toLowerCase();

  // Rule B: tolak pengumuman milik project lain (mis. Chimera Wallet, RaidLords, AX1 Public Beta, RobinScribe)
  if (isOwnedByDifferentProject(rawText, t, h)) return null;

  // Guard khusus kata bahasa Inggris/Indonesia umum "ethos" di artikel berita umum
  if (h.primaryBrand === "ethos") {
    const hasExplicitEthos =
      t.includes("ethos.network") ||
      t.includes("ethosnetwork") ||
      t.includes("ethos_network") ||
      t.includes("ethos-foundation") ||
      t.includes("@ethos");
    if (hasExplicitEthos) return "strong";
    // Tolak frasa non-project seperti "ethos permissionless", "work ethos", "crypto ethos"
    if (/\bethos\s+(permissionless|crypto|web3|decentraliz|budaya)\b|\b(work|crypto|web3)\s+ethos\b/i.test(t)) {
      return null;
    }
    if (/\bethos\b/i.test(t) && /\b(airdrop|guild|role|vouch|nft|meow|cair|tge|testnet|mainnet|xp|points?|claim|quest)\b/i.test(t)) {
      return "strong";
    }
    return null;
  }

  // Guard khusus Titan Exchange (Solana) vs TitanX (Canton Network)
  if (h.name.toLowerCase() === "titan exchange") {
    if (t.includes("testnet.titanx.cc") || /\btitanx\b/i.test(t) || /\bcanton\s+network\b/i.test(t)) {
      if (!t.includes("titan.exchange")) return null;
    }
    if (t.includes("titan.exchange") || /\btitan\s+exchange\b/i.test(t)) {
      if (/^new\s+airdrop\s+(?!titan)/i.test(rawText.trim())) return null;
      return "strong";
    }
    return null;
  }

  // Guard khusus AGNT Hub vs agnt.trade (Cookafun) & pengumuman generik Galxe sunset
  if (h.name.toLowerCase().includes("agnt hub") || h.pathBrand === "agnthub") {
    if (t.includes("agnt.trade") || t.includes("cookafun")) return null;
    if (t.includes("agnthub") || /\bagnt\s+hub\b/i.test(t)) return "strong";
    if (h.urlKeys.some((k) => k.length >= 8 && !k.includes("/") && t.includes(k))) return "strong";
    return null;
  }

  // 1. Domain resmi, URL quest/campaign key, atau @handle resmi = bukti mutlak!
  if (h.domain && t.includes(h.domain)) return "strong";
  for (const key of h.urlKeys) {
    if (key.length < 5) continue;
    // Pakai boundary di akhir key agar "galxe.com/agnthub" tidak nyantol "galxe.com/agnthub2"
    if (new RegExp(`${escRe(key)}(?=$|[\\s/?"'&.,;:!)\\]])`, "i").test(t)) return "strong";
  }
  if (
    h.domainStem &&
    h.domainStem.length >= 4 &&
    !GENERIC_WORDS.has(h.domainStem) &&
    new RegExp(`\\b${escRe(h.domainStem)}\\.(?:io|xyz|com|gg|cc|fun|art|app|tech|network|finance|exchange|org|ai|cash)\\b`, "i").test(t)
  ) {
    return "strong";
  }
  if (h.handle && t.includes(`@${h.handle}`)) return "strong";
  if (h.pathBrand && !GENERIC_WORDS.has(h.pathBrand) && !GENERIC_ORG_SEGMENTS.has(h.pathBrand) && new RegExp(`\\b${escRe(h.pathBrand)}\\b`, "i").test(t)) {
    return "strong";
  }

  // 2. Nama lengkap atau frasa brand inti (mis. "action model", "action models", "da chain")
  // Tolak frasa 1 kata generik (mis. "mayan", "perp", "pump", "github", "surge") agar tidak nyangkut!
  const lowerName = h.name.toLowerCase();
  if (h.name.length >= 3 && !GENERIC_WORDS.has(lowerName) && new RegExp(`\\b${escRe(h.name)}\\b`, "i").test(t)) {
    return "strong";
  }
  if (
    h.brandPhrase.length >= 4 &&
    !GENERIC_WORDS.has(h.brandPhrase) &&
    (h.brandPhrase.includes(" ") || h.brandPhrase.length >= 5) &&
    new RegExp(`\\b${escRe(h.brandPhrase)}s?\\b`, "i").test(t)
  ) {
    return "strong";
  }

  // 3. Token brand kuat (non-generik, sudah dibersihkan dari whitelist/freemint/genesis/partner collab/platform)
  for (const tok of h.strongTokens) {
    if (tok.length < 3 || GENERIC_WORDS.has(tok)) continue;
    if (new RegExp(`\\b${escRe(tok)}\\b`, "i").test(t)) return "strong";
  }

  // 4. Khusus DAC ticker 3 huruf ("dac") — harus dekat konteks crypto/chain/crate/task
  if (h.strongTokens.includes("dac") && /\bdac\b/i.test(t)) {
    if (/\b(chain|mainnet|testnet|crate|box|task|tge|interstellar|entropico|dacscan|buzzdrop|quantum|airdrop|wallet)\b/i.test(t)) {
      return "strong";
    }
  }

  return null;
}

/* ---------------- Deterministic + Cross-Group Unified Task Extractor & Merger ---------------- */

const STOP_WORDS = new Set([
  "dan", "yang", "di", "ke", "dari", "untuk", "dengan", "atau", "the", "and", "for", "with",
  "app", "web", "site", "ini", "itu", "your", "baru", "lagi", "now", "you", "can", "all",
  "here", "complete", "completed", "done", "link", "open", "go", "to", "on", "in", "of", "is",
  "are", "be", "the", "update", "new", "airdrop", "airdrops", "via", "akan", "sudah", "udah",
  "buat", "pada", "dalam", "halaman", "situs", "resmi", "langsung", "testnet", "mainnet", "fitur",
]);

export function extractUrls(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) {
    const clean = m[0].replace(/[.,;:!?)]+$/, "");
    if (clean && !out.includes(clean)) out.push(clean);
  }
  // Juga tangkap domain telanjang seperti "dacscan.io", "join.actionmodel.com", "nulora.io/marketplace"
  for (const m of text.matchAll(/(?<![a-z0-9/@.-])((?:[a-z0-9-]+\.)+(?:io|xyz|com|gg|cc|fun|art|network|exchange|finance|org|ai|app|tech|cash|sh)(?:\/[^\s<>"')\]]*)?)(?![a-z0-9-])/gi)) {
    const candidate = m[1].replace(/[.,;:!?)]+$/, "");
    if (!candidate || candidate.includes("..") || /^(?:t\.me|x\.com|twitter\.com)\b/i.test(candidate)) continue;
    const withProto = `https://${candidate}`;
    if (!out.some((u) => u.toLowerCase().includes(candidate.toLowerCase()))) {
      out.push(withProto);
    }
  }
  return out;
}

/**
 * Pilih URL terbaik untuk sebuah project/peluang/task dari teks pesan:
 * - Menolak permalink pesan t.me/<group>/<id>, YouTube, shortener t.co, dan Bitget share promo
 * - Jika `hints` diberikan, mengutamakan URL yang domain/path/brand-nya cocok dengan project!
 * - Menolak link koleksi OpenSea atau repo GitHub milik project lain.
 */
export function pickBestProjectUrl(text: string, hints?: StrictHints | null): string {
  const urls = extractUrls(text);
  if (urls.length === 0) return "";

  const candidates = urls.filter((u) => {
    if (isTgPostPermalink(u)) return false;
    if (/https?:\/\/(?:www\.)?(?:youtu\.be|youtube\.com|t\.co)\b/i.test(u)) return false;
    if (/web3\.bgw\.live\/share\b/i.test(u)) return false;
    if (/https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^/\s]+\/status\//i.test(u)) return false;
    if (/https?:\/\/discord\.com\/channels\//i.test(u)) return false;
    return true;
  });

  if (candidates.length === 0) return "";

  const scoreUrl = (raw: string): number => {
    let score = 0;
    const lower = raw.toLowerCase();
    let host = "";
    let apex = "";
    let path = "";
    try {
      const u = new URL(raw);
      host = u.hostname.replace(/^www\./, "").toLowerCase();
      const parts = host.split(".");
      apex = parts.length >= 2 ? parts.slice(-2).join(".") : host;
      path = u.pathname.toLowerCase();
    } catch {
      return -999;
    }

    if (hints) {
      if (hints.domain && lower.includes(hints.domain)) score += 120;
      if (hints.urlKeys.some((k) => k.length >= 5 && lower.includes(k))) score += 100;
      if (hints.domainStem && hints.domainStem.length >= 4 && !GENERIC_WORDS.has(hints.domainStem) && (host.includes(hints.domainStem) || path.includes(hints.domainStem))) score += 70;
      if (hints.pathBrand && hints.pathBrand.length >= 4 && !GENERIC_WORDS.has(hints.pathBrand) && (host.includes(hints.pathBrand) || path.includes(hints.pathBrand))) score += 60;
      const slug = hints.primaryBrand.replace(/[^a-z0-9]/g, "");
      if (slug.length >= 4 && !GENERIC_WORDS.has(slug) && (host.includes(slug) || path.includes(slug))) score += 50;

      // Penalti kuat untuk domain project yang jelas berbeda!
      if (hints.name.toLowerCase() === "titan exchange" && (host.includes("titanx") || lower.includes("titanx.cc"))) {
        return -999;
      }
      if (host === "opensea.io" && path.includes("/collection/") && slug.length >= 4 && !lower.replace(/[^a-z0-9]/g, "").includes(slug)) {
        return -999;
      }
    }

    if (host === "t.me" || host === "telegram.me" || host === "telegram.dog") {
      // Bot/channel resmi 1-segmen boleh, tapi selalu kalah dari website/quest asli
      score += 5;
    } else if (host === "x.com" || host === "twitter.com") {
      score -= 30;
    } else if (host === "discord.gg" || host === "discord.com") {
      score -= 20;
    } else if (host === "github.com" || host === "gitlab.com" || host === "docs.google.com" || host === "forms.gle") {
      score += 12;
    } else if (GENERIC_HOSTS.has(host) || GENERIC_HOSTS.has(apex)) {
      // Platform quest bersama (galxe, guild, taskon, superboard, zealy, layer3, ...)
      score += 15;
    } else if (PAAS_ROOTS.has(apex)) {
      score += 25;
    } else {
      // Website / app project langsung
      score += 30;
    }

    return score;
  };

  const scored = candidates
    .map((url) => ({ url, score: scoreUrl(url) }))
    .filter((c) => c.score > -15)
    .sort((a, b) => b.score - a.score);

  return scored[0]?.url ?? "";
}

/** Pilih URL halaman tugas terbaik (BUKAN link pesan Telegram / X source / YouTube / project lain). */
function pickTaskUrl(text: string, hints?: StrictHints | null): string {
  const best = pickBestProjectUrl(text, hints);
  if (!best) return "";
  if (/https?:\/\/(?:www\.)?(?:t\.me|telegram\.me|x\.com|twitter\.com|youtu\.be|youtube\.com|discord\.gg|discord\.com)\b/i.test(best)) {
    return "";
  }
  return best;
}

/** Normalisasi URL tugas biar link dengan beda ref/code/trailing-slash dianggap 1 task yang sama. */
export function normalizeTaskUrl(rawUrl: string | null | undefined): string {
  const s = String(rawUrl ?? "").trim();
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    let path = u.pathname.replace(/\/+$/, "").toLowerCase();
    // Referral slug pendek di root (mis. join.actionmodel.com/ESKRIMM atau waitlist.jumper.xyz/r/JMP-xxx)
    if (/^\/r\/[a-z0-9_-]+$/i.test(path)) {
      path = "";
    } else if (/^\/[a-z0-9_-]{3,16}$/i.test(path) && !/^\/(waitlist|whitelist|quests?|campaigns?|rewards?|marketplace|crate|apply|check|checker|early-access|tasks?|mint|xp)$/i.test(path)) {
      if (host.startsWith("join.") || host.startsWith("app.") || host.startsWith("testnet.") || host.startsWith("waitlist.")) {
        path = "";
      }
    }
    return `${host}${path}`;
  } catch {
    return s.toLowerCase().replace(/\/+$/, "");
  }
}

/** Ekstrak kode rahasia/promo kalau ada di pesan quest ("Code : weekly tech show", "Invite Code ...", "promotion code: ACTIONFI5"). */
function extractCodeHint(text: string): string {
  const m = text.match(/(?:promotion\s+code|promo\s+code|secret\s+code|\bcode)\s*[:=»>→-]+\s*([^\n|•➖📌]{2,32})/i);
  if (!m) return "";
  const val = m[1].trim().replace(/\s+/g, " ");
  if (/^(http|none|tba|n\/a)/i.test(val)) return "";
  return val;
}

/** Bersihkan teks baris dari emoji dekoratif & URL mentah. */
function cleanLine(s: string): string {
  return s
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}➡️▶️👉⭕➖📌■○•✅🏷️🏆🎟️🪂💧🔔📖]+/gu, " ")
    .replace(/^\s*[-–—:*•·>]+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const BOILERPLATE_PREFIX_RE =
  /^(?:\[\s*(?:update|new\s+guaranteed\s+air\s*drops?|new\s+air\s*drops?|new\s+waitlist|new\s+whitelist|new\s+testnet|new\s+mainnet|new\s+quest|air\s*drop|testnet|waitlist|whitelist|reminder|hot|urgent|alert|info)\s*\]|new\s+guaranteed\s+air\s*drops?|guaranteed\s+air\s*drops?|new\s+air\s*drops?|new\s+waitlist|new\s+whitelist|new\s+testnet|update|air\s*drop|reminder|hot|urgent|alert|info)\s*[:|–—-]*\s*/i;

const ACTION_WORD_RE =
  /\b(check|cek|claim|klaim|daftar|register|isi|fill|mint|freemint|swap|stake|join|buka|open|kumpulkan|collect|submit|connect|complete|selesaikan|follow|verify|link|bridge|deposit|deploy|trade|vote|refer|start|mulai|apply|play|earn|kerjakan|quest|waitlist|whitelist|wl|checker|badge|role|faucet|feedback|week\s*\d+)\b/i;

export function stripTaskBoilerplate(s: string): string {
  let out = s.trim();
  for (let i = 0; i < 4; i++) {
    const next = out.replace(BOILERPLATE_PREFIX_RE, "").trim();
    if (next === out) break;
    out = next;
  }
  return out.replace(/\s+[—–-]\s+complete\s+tasks$/i, "").trim();
}

function stripBoilerplate(s: string): string {
  return stripTaskBoilerplate(s);
}

function isBareOrNoiseTitle(title: string, projectName: string): boolean {
  const clean = stripBoilerplate(cleanLine(title)).toLowerCase();
  if (!clean || clean.length < 4) return true;
  const pLower = projectName.toLowerCase().trim();
  const shortProj = projectName.split(/\s+[x×]\s+/i)[0].replace(/\([^()]*\)/g, "").trim().toLowerCase();
  if (clean === pLower || clean === shortProj || clean === `${shortProj} chain`) return true;
  if (/^(?:pada mau|ngemint gak|every qe counts|have new task|ada task baru|cek grup|link diatas)/i.test(clean)) return true;
  if (!ACTION_WORD_RE.test(clean) && clean.split(/\s+/).length <= 2) return true;
  return false;
}

/**
 * Ekstrak task actionable secara deterministik dari SATU pesan Telegram (tanpa butuh LLM).
 * Menggabungkan langkah-langkah dalam satu flow menjadi 1 task rapi dengan URL tugas + sumber grup.
 */
export function extractDeterministicTasks(
  projectName: string,
  text: string,
  sourceLink: string,
  date?: string,
  hints?: StrictHints | null,
): TaskSeed[] {
  if (!text || RECAP_REGEX.test(text.slice(0, 260)) || isMultiProjectDigest(text)) return [];

  const t = text.toLowerCase();
  const taskUrl = pickTaskUrl(text, hints);
  const code = extractCodeHint(text);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstClean = cleanLine(lines[0] ?? "");
  const shortProj = projectName.split(/\s+[x×]\s+/i)[0].replace(/\([^()]*\)/g, "").trim();

  // 0. Tolak keras pengumuman pasif / sudah tutup / expired / chatter / reminder tanpa aksi
  if (
    isClosedOrNoAirdrop(t) ||
    /\b(cair\s+kah|terpantau|kayak\s+elig|besok|prepare\s+tge|jualan\s+dulu|secondary\s+trading|marketplace\s+is\s+live|first\s+snapshot\s+will|second\s+snapshot|holders?\s+will\s+receive|pada\s+mau\s+ngemint|every\s+qe\s+counts)\b/i.test(
      t,
    )
  ) {
    return [];
  }
  if (/^(?:reminder|mint\s+today|list\s+mint)\b/i.test(firstClean) && !/daily\s+check|open\s+crate|complete\s+all\s+task/i.test(t)) {
    return [];
  }
  // Tolak pesan pointer-only seperti "ELYON Have new task https://t.me/..." tanpa link task & tanpa instruksi konkret
  if (!taskUrl && /\b(have\s+new\s+task|new\s+task\s*[:!]*$|cek\s+post|cek\s+di\s+atas)\b/i.test(t) && lines.length <= 2) {
    return [];
  }
  // Tolak link OpenSea / halaman koleksi milik project LAIN (mis. digest "Mint Today" yang URL pertamanya topfloor)
  const brandSlug = shortProj.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    taskUrl &&
    /opensea\.io\/collection\/([a-z0-9_-]+)/i.test(taskUrl) &&
    brandSlug.length >= 4 &&
    !taskUrl.toLowerCase().replace(/[^a-z0-9]/g, "").includes(brandSlug)
  ) {
    return [];
  }

  const tasks: TaskSeed[] = [];

  // 1. Multi-week points series ("Titan Exchange Point Week 7 Distributed Lanjut Week 8")
  const weekMatch = text.match(/lanjut\s+week\s*(\d+)|started\s+week\s*(\d+)|week\s*(\d+)\s+(?:is\s+live|now\s+live)/i);
  if (weekMatch) {
    const wk = weekMatch[1] || weekMatch[2] || weekMatch[3];
    tasks.push({
      title: `Kumpulkan poin mingguan ${shortProj} (Week ${wk})`.slice(0, 80),
      freq: "weekly",
      link: taskUrl,
      source: sourceLink,
      date,
    });
    return tasks;
  }

  // 2. Eligibility / Mainnet Activity Checker (wajib sinyal checker aktif, bukan kalimat pasif "eligible holders will receive")
  if (
    /\b(check\s+(?:your\s+)?[\w\s]{0,18}eligib|eligibility\s+checker|\bchecker\b|check\s+your\s+activity\s+on\s+.*mainnet|how\s+to\s+check\s+your\s+activity)\b/i.test(
      t,
    ) &&
    (taskUrl || /\b(paste\s+your\s+(?:wallet\s+)?address|dacscan)\b/i.test(t))
  ) {
    const isDacscan = /\bdacscan\b/i.test(t);
    const isMainnetActivity = /\bactivity\s+on\s+.*mainnet\b/i.test(t) || isDacscan;
    tasks.push({
      title: isDacscan
        ? `Cek aktivitas mainnet ${shortProj} di dacscan.io`
        : isMainnetActivity
          ? `Cek aktivitas mainnet ${shortProj}`
          : `Cek eligibility ${shortProj}`,
      freq: "once",
      link: taskUrl,
      source: sourceLink,
      date,
    });
    return tasks;
  }

  // 3. Named partner / campaign quest ("Update Etherbubu New Quest | Etherbubu x Jadebound", "Action Models x Sweep", "Conditional Badge is live")
  if (/\b(new\s+quest|quest|journey|campaign|badge\s+is\s+live|new\s+role|max\s+role|open\s+(?:geton\s+)?crate|quantum\s+crates?|new\s+task|daily\s+check[- ]?in)\b/i.test(t)) {
    // Cari sub-judul spesifik di baris 2 jika baris 1 generik ("Update Etherbubu New Quest")
    let titleBase = firstClean;
    const secondClean = cleanLine(lines[1] ?? "");
    if (/^(?:update\s+)?[\w\s]{2,25}(?:new\s+quest|new\s+task|update)$/i.test(firstClean) && secondClean.length >= 4 && secondClean.length <= 65 && !/^(go to|complete|open|register|task)/i.test(secondClean)) {
      titleBase = secondClean;
    }
    titleBase = stripBoilerplate(titleBase);

    // Check-in harian (JANGAN hardcode "buka crate" kecuali pesannya beneran nyebut crate/box!)
    if (/daily\s+check[- ]?in|open\s+box\s+3x|open\s+crate\s+daily/i.test(t)) {
      const hasChip = /chip\s+entropico/i.test(t);
      const hasCrate = /\b(open\s+box\s+3x|open\s+crate|quantum\s+crates?|crate)\b/i.test(t);
      tasks.push({
        title: hasChip
          ? `Daily check-in, open box 3x & start Chip Entropico`
          : hasCrate
            ? `Daily check-in & buka crate ${shortProj}`
            : `Daily check-in ${shortProj}`,
        freq: "daily",
        link: taskUrl,
        source: sourceLink,
        date,
      });
      return tasks;
    }

    if (/open\s+geton\s+crate/i.test(t)) {
      tasks.push({
        title: `Buka Geton Crate gratis di Interstellar ${shortProj}`,
        freq: "once",
        link: taskUrl,
        source: sourceLink,
        date,
      });
      return tasks;
    }

    if (/conditional\s+badge/i.test(t)) {
      tasks.push({
        title: `Klaim Conditional Badge ${shortProj}`,
        freq: "once",
        link: taskUrl,
        source: sourceLink,
        date,
      });
      return tasks;
    }

    if (/guild\.xyz\/base\/ethosnetwork|new\s+role.*ethos/i.test(t)) {
      tasks.push({
        title: `Join Guild Base x Ethos & klaim max role`,
        freq: "once",
        link: taskUrl,
        source: sourceLink,
        date,
      });
      return tasks;
    }

    if (!titleBase || isBareOrNoiseTitle(titleBase, projectName)) {
      if (!taskUrl) return [];
      titleBase = /\bnew\s+role|max\s+role\b/i.test(t)
        ? `Klaim role ${shortProj}`
        : `Kerjakan quest ${shortProj}`;
    }

    const withCode = code && !titleBase.toLowerCase().includes(code.toLowerCase()) ? `${titleBase} (Code: ${code})` : titleBase;
    const isDaily = /\bdaily\s+(?:check[- ]?in|login|task)\b/i.test(t);
    tasks.push({
      title: withCode.slice(0, 78),
      freq: isDaily ? "daily" : "once",
      link: taskUrl,
      source: sourceLink,
      date,
    });
    return tasks;
  }

  // 4. Registration / Waitlist / Whitelist / Freemint / Feedback / Testnet onboarding flow
  if (
    /\b(whitelist|waitlist|freemint|free\s*mint|early\s+access|register|feedback|incentiv|faucet|connect\s+wallet|create\s+wallet|submit\s+.*address)\b/i.test(
      t,
    ) &&
    (taskUrl || lines.length >= 2)
  ) {
    if (/\bfeedback\b/i.test(t)) {
      tasks.push({
        title: `Isi form feedback ${shortProj}`,
        freq: "once",
        link: taskUrl,
        source: sourceLink,
        date,
      });
      return tasks;
    }

    let headline = stripBoilerplate(firstClean);
    // Jika baris pertama cuma nama project atau boilerplate kosong, buat judul actionable yang jelas
    if (!headline || isBareOrNoiseTitle(headline, projectName)) {
      const isWl = /waitlist/i.test(t) || /waitlist/i.test(taskUrl);
      const isWh = /whitelist|\bwl\b/i.test(t);
      const isTest = /testnet/i.test(t) || /testnet/i.test(taskUrl);
      headline = isWl
        ? `Daftar ${shortProj} Waitlist`
        : isWh
          ? `Daftar ${shortProj} Whitelist`
          : isTest
            ? `Daftar testnet ${shortProj}`
            : `Daftar ${shortProj}`;
    }

    const steps: string[] = [];
    if (/create\s+wallet/i.test(t)) steps.push("buat wallet");
    if (/connect\s+(?:your\s+)?(?:x\b|twitter)/i.test(t)) steps.push("connect X");
    if (/connect\s+(?:new\s+|nulora\s+)?wallet/i.test(t)) steps.push("connect wallet");
    if (/open\s+the\s+form|fill.*form/i.test(t)) steps.push("isi form");
    if (/submit\s+(?:your\s+)?(sui|evm|eth|btc|sol)\s+address/i.test(t)) {
      const ch = t.match(/submit\s+(?:your\s+)?(sui|evm|eth|btc|sol)\s+address/i)?.[1]?.toUpperCase() ?? "wallet";
      steps.push(`submit ${ch}`);
    }
    if (/complete\s+(?:all|required)\s+tasks?/i.test(t) && steps.length < 2) steps.push("complete tasks");

    const suffix = steps.length > 0 ? ` — ${steps.slice(0, 3).join(", ")}` : "";
    const codePart = code ? ` (Code: ${code})` : "";
    const fullTitle = `${headline}${suffix}${codePart}`.slice(0, 80);

    tasks.push({
      title: fullTitle,
      freq: "once",
      link: taskUrl,
      source: sourceLink,
      date,
    });
    return tasks;
  }

  return tasks;
}

/* ---------------- Cross-Group Task Deduplication & Merging ---------------- */

function canonicalTopicKey(title: string, projectName: string): string | null {
  const t = title.toLowerCase();
  const pToks = new Set(nameTokens(projectName));

  // Weekly points series ("Week 2", "Week 8") -> satu slot mingguan yang selalu ter-update
  if (/\bweek\s*\d+\b/i.test(t) && /\b(poin|points?|mingguan)\b/i.test(t)) {
    return "series:weekly_points";
  }
  if (/\b(eligib(?:le|ility)|checker)\b/i.test(t) && !/mainnet|dacscan/i.test(t)) {
    return "action:eligibility_checker";
  }
  if (/\bdacscan\b|aktivitas\s+mainnet/i.test(t)) {
    return "action:mainnet_activity_checker";
  }
  if (/\bgeton\s+crate\b/i.test(t)) {
    return "action:geton_crate";
  }
  if (/\bchip\s+entropico\b|open\s+box\s+3x/i.test(t)) {
    return "action:daily_box_entropico";
  }
  if (/\bconditional\s+badge\b/i.test(t)) {
    return "action:conditional_badge";
  }
  if (/\bphase\s*2\s*wl\b/i.test(t)) {
    return "action:phase2_wl";
  }
  if (/\bquantum\s+waitlist\b/i.test(t)) {
    return "action:quantum_waitlist";
  }
  if (/\bgenesis\s+whitelist\b/i.test(t)) {
    return "action:genesis_whitelist";
  }
  if (/\bsweep\b/i.test(t) && /\b(150|pool|kampanye|action|points?)\b/i.test(t)) {
    return "action:sweep_campaign";
  }
  if (/\bguild\b/i.test(t) && /\brole\b/i.test(t)) {
    return "action:guild_role";
  }
  if (/\bchaingpt\b|\bbuzzdrop\b/i.test(t)) {
    return "action:chaingpt_buzzdrop";
  }
  if (/\bpre[- ]?regist/i.test(t) && /\binterstellar\b/i.test(t)) {
    return "action:interstellar_prereg";
  }
  if (/\bfeedback\b/i.test(t)) {
    return "action:feedback_form";
  }
  if (/\bwaitlist\b/i.test(t) && !/quantum|phase/i.test(t)) {
    // Generic initial waitlist registration
    const extra = t
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !pToks.has(w) && w !== "waitlist" && w !== "daftar");
    if (extra.length <= 2) return "action:initial_waitlist";
  }
  return null;
}

function cleanTaskTokens(title: string, projectName: string): string[] {
  const pToks = new Set(nameTokens(projectName));
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !pToks.has(w));
}

function isSameTask(
  a: { title: string; link?: string | null; source?: string | null },
  b: { title: string; link?: string | null; source?: string | null },
  projectName: string,
): boolean {
  if (a.title.trim().toLowerCase() === b.title.trim().toLowerCase()) return true;

  // 0. Sumber pesan Telegram yang PERSIS sama (mis. airdropasc/93783) = 1 pesan = jangan digandakan
  const srcA = String(a.source ?? "").trim().toLowerCase();
  const srcB = String(b.source ?? "").trim().toLowerCase();
  if (srcA && srcB && srcA === srcB) return true;

  // 1. URL tugas identik (setelah strip ?ref / trailing slash / referral slug) —
  //    jangan gabungkan 2 langkah/kampanye berbeda yang kebetulan share root domain (mis. SIXR vs Sweep, Google login vs Trade)
  const urlA = normalizeTaskUrl(a.link);
  const urlB = normalizeTaskUrl(b.link);
  const hasSpecificPath = (u: string) => u.includes("/") && !/\/$/.test(u);
  const tokA = cleanTaskTokens(stripTaskBoilerplate(a.title), projectName);
  const tokB = cleanTaskTokens(stripTaskBoilerplate(b.title), projectName);
  const setA = new Set(tokA);
  let shared = 0;
  for (const w of tokB) if (setA.has(w)) shared++;
  const overlap = tokA.length > 0 && tokB.length > 0 ? shared / Math.min(tokA.length, tokB.length) : 0;

  if (
    urlA &&
    urlB &&
    urlA === urlB &&
    (hasSpecificPath(urlA) ||
      urlA.startsWith("checker.") ||
      urlA.startsWith("waitlist.") ||
      urlA.startsWith("apply.") ||
      urlA.startsWith("join.") ||
      urlA.startsWith("testnet."))
  ) {
    // Hanya merge by URL jika judul juga cukup mirip ATAU bukan 2 sub-step/kampanye berbeda di host yang sama
    const isGenericHostRoot = !hasSpecificPath(urlA);
    if (!isGenericHostRoot || overlap >= 0.35) return true;
  }

  // 2. Canonical topic key sama (mis. 3 grup semua posting "check Jumper eligibility")
  const keyA = canonicalTopicKey(a.title, projectName);
  const keyB = canonicalTopicKey(b.title, projectName);
  if (keyA && keyB && keyA === keyB) return true;

  // 2b. Secret/promo code yang sama ("Code: XYZ")
  const codeA = a.title.match(/\(code:\s*([^)]+)\)/i)?.[1]?.trim().toLowerCase();
  const codeB = b.title.match(/\(code:\s*([^)]+)\)/i)?.[1]?.trim().toLowerCase();
  if (codeA && codeB && codeA.length >= 3 && codeA === codeB) return true;

  // 3. Kemiripan token judul (>= 55% overlap)
  return overlap >= 0.55;
}

/** Shared news dedupe helpers (cross-group within 7 days per project). */
const NEWS_STOP = new Set([
  "dan", "yang", "di", "ke", "dari", "untuk", "dengan", "atau", "the", "and", "for", "with", "that", "this",
  "are", "is", "on", "in", "of", "to", "a", "an", "by", "as", "at", "be", "it", "now", "new", "update",
  "airdrop", "airdrops", "source", "link", "via", "http", "https", "t", "me", "com", "xyz", "io",
  "secret", "code", "chain", "quest", "quests", "partnership", "partner", "live", "complete", "here",
  "register", "open", "claim", "check", "weekly", "socials", "day", "week", "finale", "task", "tasks",
]);

function extractNewsDistinctMarker(title: string, body: string): { kind: string; val: string } | null {
  const head = `${title} ${body.slice(0, 120)}`;
  const secret = head.match(/secret\s+code(?:\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)?\s*[:=-]?\s*([A-Z0-9]{4,24})\b/i);
  if (secret) return { kind: "secret", val: secret[1].toLowerCase() };
  const weekDay = head.match(/\bweek\s*(\d+)\s*[-–—]?\s*day\s*(\d+)\b/i);
  if (weekDay) return { kind: "weekday", val: `${weekDay[1]}_${weekDay[2]}` };
  const week = head.match(/\bweek\s*(\d+)\b/i);
  if (week) return { kind: "week", val: week[1] };
  return null;
}

function extractExternalNewsUrls(text: string): string[] {
  return extractUrls(text)
    .filter((u) => !/https?:\/\/(?:www\.)?(?:t\.me|telegram\.me|telegram\.dog|youtu\.be|youtube\.com)\b/i.test(u))
    .map((u) => normalizeTaskUrl(u))
    .filter((u) => u && u.includes("."));
}

function newsTokens(title: string, body: string, projectName?: string | null): string[] {
  const pToks = new Set(projectName ? nameTokens(projectName) : []);
  const text = `${stripTaskBoilerplate(title)} ${body.slice(0, 260)}`
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ");
  const out: string[] = [];
  const seen = new Set<string>();
  for (const w of text.split(/\s+/)) {
    if (w.length < 3 || NEWS_STOP.has(w) || pToks.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

function dayDiffAbs(dayA: string, dayB: string): number {
  const a = Date.parse(String(dayA ?? "").slice(0, 10));
  const b = Date.parse(String(dayB ?? "").slice(0, 10));
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.abs(a - b) / (24 * 3600 * 1000);
}

export function isDuplicateNewsItem(
  a: { title: string; body: string; day: string; project_id?: number | null },
  b: { title: string; body: string; day: string; project_id?: number | null },
  projectName?: string | null,
): boolean {
  if (a.project_id !== undefined && b.project_id !== undefined && a.project_id !== b.project_id) return false;
  if (dayDiffAbs(a.day, b.day) > 7) return false;

  // Jangan merge dua berita dengan kode rahasia / Day / Week yang BERBEDA (mis. Secret Code A vs B, Week 2 Day 2 vs Day 3)
  const mkA = extractNewsDistinctMarker(a.title, a.body);
  const mkB = extractNewsDistinctMarker(b.title, b.body);
  if (mkA && mkB && mkA.kind === mkB.kind && mkA.val !== mkB.val) return false;

  const cleanA = stripTaskBoilerplate(cleanNewsTitle(a.title)).toLowerCase();
  const cleanB = stripTaskBoilerplate(cleanNewsTitle(b.title)).toLowerCase();
  if (cleanA && cleanB && cleanA.length >= 10 && cleanA === cleanB) return true;

  // Sama kode rahasia / Day+Week yang identik = duplikat lintas grup!
  if (mkA && mkB && mkA.kind === mkB.kind && mkA.val === mkB.val && (mkA.kind === "secret" || mkA.kind === "weekday")) {
    return true;
  }

  // External X status URL yang persis sama = 100% pengumuman yang sama lintas grup
  const urlsA = extractExternalNewsUrls(`${a.title}\n${a.body}`);
  const urlsB = extractExternalNewsUrls(`${b.title}\n${b.body}`);
  if (urlsA.length > 0 && urlsB.length > 0) {
    const setB = new Set(urlsB);
    if (urlsA.some((u) => setB.has(u) && /\/status\/\d+|\/quest\/|\/campaigns?\/[^/]+$/i.test(u) && !/find-the-secret-code/i.test(u))) {
      return true;
    }
  }

  // Kemiripan token judul+awal isi >= 60% (minimal 3 kata unik sama agar pesan pendek tidak salah merge)
  const tokA = newsTokens(a.title, a.body, projectName);
  const tokB = newsTokens(b.title, b.body, projectName);
  if (tokA.length < 3 || tokB.length < 3) return false;
  const setA = new Set(tokA);
  let shared = 0;
  for (const w of tokB) if (setA.has(w)) shared++;
  return shared >= 3 && shared / Math.min(tokA.length, tokB.length) >= 0.6;
}

function extractWeekNum(title: string): number {
  const m = title.match(/\bweek\s*(\d+)\b/i);
  return m ? Number(m[1]) : 0;
}

interface ExistingTaskRow {
  id: number;
  title: string;
  freq: string;
  link: string;
  source: string;
}

/**
 * Gabungkan batch task baru ke project secara rapi:
 * - Dedupe lintas 3 grup (tidak bikin duplikat untuk quest/link/aksi yang sama)
 * - Lengkapi link/source yang masih kosong pada task lama
 * - Upgrade nomor week terbaru untuk kampanye poin mingguan
 * - Hapus placeholder "Daily task" begitu task asli masuk
 */
export function mergeProjectTasks(projectId: number, projectName: string, seeds: TaskSeed[], maxAdd = 8): string[] {
  if (seeds.length === 0) return [];

  const existing = db
    .prepare("SELECT id, title, freq, link, source FROM tasks WHERE project_id = ? ORDER BY id ASC")
    .all(projectId) as ExistingTaskRow[];

  const added: string[] = [];
  const insStmt = db.prepare(
    "INSERT INTO tasks (project_id, title, freq, onchain, chain, link, source) VALUES (?,?,?,?,?,?,?)",
  );
  const updMetaStmt = db.prepare("UPDATE tasks SET link = ?, source = ? WHERE id = ?");
  const updTitleStmt = db.prepare("UPDATE tasks SET title = ?, link = ?, source = ? WHERE id = ?");

  for (const raw of seeds) {
    if (added.length >= maxAdd) break;
    const title = stripTaskBoilerplate(raw.title.trim()).slice(0, 80);
    if (!title) continue;

    let link = typeof raw.link === "string" && /^https?:\/\//.test(raw.link.trim()) ? raw.link.trim() : "";
    let source =
      typeof raw.source === "string" && /^https?:\/\/t\.me\//.test(raw.source.trim()) && isAllowedTgChat(raw.source.trim())
        ? raw.source.trim()
        : "";
    if (/t\.me|telegram\.(me|org)/i.test(link)) {
      if (!source && isAllowedTgChat(link)) source = link;
      link = "";
    }

    const hit = existing.find((e) => isSameTask(e, { title, link, source }, projectName));
    if (hit) {
      // Upgrade week series atau bersihkan boilerplate jika title baru lebih rapi
      const oldWk = extractWeekNum(hit.title);
      const newWk = extractWeekNum(title);
      const bestLink = hit.link || link;
      const bestSource = hit.source || source;
      const cleanedOld = stripTaskBoilerplate(hit.title);
      const shouldUpgradeTitle =
        (oldWk > 0 && newWk > oldWk) ||
        (cleanedOld !== hit.title && cleanedOld.length >= 4) ||
        (isBareOrNoiseTitle(hit.title, projectName) && !isBareOrNoiseTitle(title, projectName));
      const bestTitle =
        oldWk > 0 && newWk > oldWk
          ? title
          : isBareOrNoiseTitle(hit.title, projectName) && !isBareOrNoiseTitle(title, projectName)
            ? title
            : cleanedOld.length >= 4
              ? cleanedOld
              : hit.title;
      if (shouldUpgradeTitle && bestTitle !== hit.title) {
        updTitleStmt.run(bestTitle, bestLink, bestSource, hit.id);
        hit.title = bestTitle;
        hit.link = bestLink;
        hit.source = bestSource;
      } else if ((!hit.link && link) || (!hit.source && source)) {
        updMetaStmt.run(bestLink, bestSource, hit.id);
        hit.link = bestLink;
        hit.source = bestSource;
      }
      continue;
    }

    const res = insStmt.run(
      projectId,
      title,
      raw.freq,
      raw.onchain ? 1 : 0,
      raw.chain ?? "",
      link,
      source,
    );
    existing.push({ id: Number(res.lastInsertRowid), title, freq: raw.freq, link, source });
    added.push(title);
  }

  // Hapus placeholder "Daily task" kalau sudah ada task spesifik lain
  const hasReal = existing.some((e) => e.title.trim().toLowerCase() !== "daily task");
  if (hasReal) {
    db.prepare("DELETE FROM tasks WHERE project_id = ? AND lower(trim(title)) = 'daily task'").run(projectId);
  }

  return added;
}

function cleanNewsTitle(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function classifyNewsCategory(text: string): { category: string; important: boolean } {
  const checks: Array<[string, RegExp]> = [
    ["tge", /\b(tge|token generation|genesis sale|launchpool)\b/i],
    ["snapshot", /\bsnapshot\b/i],
    ["mainnet", /\bmainnet( launch| beta| live| migration)?\b/i],
    ["listing", /\b(listing|lists? \$|will list|perpetual)\b/i],
    ["claim", /\b(claim|airdrop (is )?live|airdrop open|check eligibility|checker)\b/i],
    ["deadline", /\b(deadline|last chance|ends? (in|on)|closes?)\b/i],
    ["tokenomics", /\b(tokenomics|token allocation|supply|allocation|emission|vesting|unlock schedule|airdrop %)\b/i],
    ["funding", /\b(raised|funding|seed round|series [abc]|investment|led by|strategic round)\b/i],
  ];
  for (const [cat, re] of checks) {
    if (re.test(text)) {
      return {
        category: cat,
        important: ["tge", "snapshot", "claim", "listing", "tokenomics", "funding"].includes(cat),
      };
    }
  }
  return { category: "other", important: false };
}

/**
 * Sinkronisasi penuh 1 project terhadap arsip 3 grup Telegram yang diizinkan:
 * 1. Bersihkan berita nyasar (salah project / luar 3 grup / Daily Recap)
 * 2. Tarik semua pesan valid dari 3 grup (strictMatchesProject) → masukkan ke news_items
 * 3. Ekstrak & gabungkan semua task dari 3 grup (plus catatan notes project) → 1 daftar task rapi tanpa duplikat!
 */
export function syncProjectFromArchive(
  projectId: number,
  opts?: { pruneWrongNews?: boolean; pruneWrongTasks?: boolean; maxTasks?: number },
): { newsAdded: number; newsPruned: number; tasksPruned: number; tasksAdded: string[] } {
  const p = db
    .prepare("SELECT id, name, url, notes, enrichment FROM projects WHERE id = ?")
    .get(projectId) as (ProjectIdentity & { notes: string }) | undefined;
  if (!p) return { newsAdded: 0, newsPruned: 0, tasksPruned: 0, tasksAdded: [] };

  const hint = buildStrictHints(p);
  let newsPruned = 0;
  let tasksPruned = 0;

  // 1. Opsional: bersihkan berita salah-atribusi, luar 3 grup, recap/digest, atau lewat 3 bulan (90 hari)
  const newsCutoffDay = localDay(new Date(Date.now() - 90 * 24 * 3600 * 1000));
  if (opts?.pruneWrongNews) {
    const existingNews = db
      .prepare("SELECT id, source, title, body, url, day FROM news_items WHERE project_id = ?")
      .all(projectId) as Array<{ id: number; source: string; title: string; body: string; url: string; day: string }>;
    const delNews = db.prepare("DELETE FROM news_items WHERE id = ?");
    for (const n of existingNews) {
      const fromAllowed =
        isAllowedTgChat(n.url) ||
        ["airdrop finder", "bang pateng | airdrop", "airdrop asc"].includes(
          canonicalTgGroupLabel(n.source).toLowerCase(),
        );
      const validMatch = strictMatchesProject(`${n.title}\n${n.body}`, hint) !== null;
      const freshEnough = !n.day || n.day.slice(0, 10) >= newsCutoffDay;
      if (!fromAllowed || !validMatch || !freshEnough || !n.title.trim()) {
        delNews.run(n.id);
        newsPruned++;
      }
    }
  }

  // 1b. Opsional: bersihkan task salah-project, provenance t.me tidak valid/bukan 3 grup, recap, closed/expired, atau duplikat
  if (opts?.pruneWrongTasks) {
    const existingTasks = db
      .prepare("SELECT id, title, link, source FROM tasks WHERE project_id = ? ORDER BY id ASC")
      .all(projectId) as Array<{ id: number; title: string; link: string; source: string }>;
    const findMsg = db.prepare(
      `SELECT text, ocr_text FROM tg_messages WHERE link = ? AND lower(chat) IN (${ALLOWED_TG_SQL_IN})`,
    );
    const delTask = db.prepare("DELETE FROM tasks WHERE id = ?");
    const moveLogs = db.prepare("UPDATE OR IGNORE task_logs SET task_id = ? WHERE task_id = ?");
    const delOrphanLogs = db.prepare("DELETE FROM task_logs WHERE task_id = ?");
    const updTask = db.prepare("UPDATE tasks SET title = ?, link = ?, source = ? WHERE id = ?");
    const kept: Array<{ id: number; title: string; link: string; source: string }> = [];

    for (const tk of existingTasks) {
      let bad = false;
      if (RECAP_REGEX.test(tk.title) || isClosedOrNoAirdrop(tk.title)) {
        bad = true;
      }
      if (!bad && hint.name.toLowerCase() === "titan exchange" && /titanx/i.test(`${tk.title} ${tk.link}`)) {
        bad = true;
      }
      if (!bad && hint.domain && tk.link) {
        try {
          const host = new URL(tk.link).hostname.replace(/^www\./, "").toLowerCase();
          const apex = host.split(".").slice(-2).join(".");
          const isDedicatedOther =
            !GENERIC_HOSTS.has(host) &&
            !GENERIC_HOSTS.has(apex) &&
            !PAAS_ROOTS.has(apex) &&
            !host.includes(hint.domain) &&
            !(hint.domainStem && host.includes(hint.domainStem));
          const lowerLink = tk.link.toLowerCase();
          const linkMentionsUs =
            hint.urlKeys.some((k) => k.length >= 5 && lowerLink.includes(k)) ||
            hint.strongTokens.some((tok) => tok.length >= 3 && !GENERIC_WORDS.has(tok) && new RegExp(`(?:^|[^a-z0-9])${escRe(tok)}(?:$|[^a-z0-9])`, "i").test(lowerLink));
          if (isDedicatedOther && !linkMentionsUs) {
            bad = true;
          }
        } catch {
          /* ignore invalid url */
        }
      }
      if (!bad && tk.source) {
        if (!isAllowedTgChat(tk.source)) {
          bad = true;
        } else {
          const msg = findMsg.get(tk.source) as { text: string; ocr_text: string } | undefined;
          if (!msg) {
            bad = true;
          } else {
            const full = `${msg.text ?? ""} ${msg.ocr_text ?? ""}`.trim();
            if (!strictMatchesProject(full, hint)) bad = true;
          }
        }
      }
      if (bad) {
        delOrphanLogs.run(tk.id);
        delTask.run(tk.id);
        tasksPruned++;
        continue;
      }

      const cleanedTitle = stripTaskBoilerplate(tk.title);
      const nextTitle = cleanedTitle.length >= 4 ? cleanedTitle : tk.title;
      const dup = kept.find((k) => isSameTask(k, { title: nextTitle, link: tk.link, source: tk.source }, p.name));
      if (dup) {
        moveLogs.run(dup.id, tk.id);
        delOrphanLogs.run(tk.id);
        delTask.run(tk.id);
        const bestLink = dup.link || tk.link;
        const bestSource = dup.source || tk.source;
        const oldWk = extractWeekNum(dup.title);
        const newWk = extractWeekNum(nextTitle);
        const bestTitle = oldWk > 0 && newWk > oldWk ? nextTitle : dup.title;
        if (bestTitle !== dup.title || bestLink !== dup.link || bestSource !== dup.source) {
          updTask.run(bestTitle, bestLink, bestSource, dup.id);
          dup.title = bestTitle;
          dup.link = bestLink;
          dup.source = bestSource;
        }
        tasksPruned++;
        continue;
      }

      if (nextTitle !== tk.title) {
        updTask.run(nextTitle, tk.link, tk.source, tk.id);
        tk.title = nextTitle;
      }
      kept.push(tk);
    }
  }

  // 2. Scan arsip 3 grup terkunci selama 1 tahun terakhir (365 hari) untuk task;
  //    berita (news_items) hanya disimpan jika masih dalam 3 bulan terakhir (90 hari).
  const msgs = db
    .prepare(
      `SELECT chat, chat_title, text, ocr_text, link, date FROM tg_messages
       WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})
         AND date IS NOT NULL
         AND date >= datetime('now', '-365 days')
       ORDER BY date DESC`,
    )
    .all() as Array<{ chat: string; chat_title: string; text: string; ocr_text: string; link: string; date: string }>;

  let newsAdded = 0;
  const candidateTasks: TaskSeed[] = [];

  // Sertakan juga notes awal project (dari peluang yg diadopsi) sebagai kandidat task pertama
  if (p.notes && p.notes.trim()) {
    const noteTasks = extractDeterministicTasks(p.name, p.notes, "", undefined, hint);
    candidateTasks.push(...noteTasks);
  }

  const insNews = db.prepare(
    "INSERT OR IGNORE INTO news_items (project_id, source, title, url, body, category, important, day) VALUES (?,?,?,?,?,?,?,?)",
  );
  const existingNewsForDedupe = db
    .prepare("SELECT project_id, title, body, day FROM news_items WHERE project_id = ? AND day >= ?")
    .all(projectId, newsCutoffDay) as Array<{ project_id: number; title: string; body: string; day: string }>;

  for (const m of msgs) {
    const full = `${m.text ?? ""} ${m.ocr_text ?? ""}`.trim();
    if (!full) continue;
    if (!strictMatchesProject(full, hint)) continue;

    const src = `tg:${canonicalTgGroupLabel(m.chat)}`;
    const day = (m.date || localDay()).slice(0, 16);
    if (day.slice(0, 10) >= newsCutoffDay) {
      const nTitle = cleanNewsTitle(full).slice(0, 120) || p.name;
      const nBody = full.slice(0, 700);
      const candNews = { project_id: projectId, title: nTitle, body: nBody, day };
      if (!existingNewsForDedupe.some((e) => isDuplicateNewsItem(e, candNews, p.name))) {
        const { category, important } = classifyNewsCategory(full);
        const r = insNews.run(
          projectId,
          src,
          nTitle,
          m.link,
          nBody,
          category,
          important ? 1 : 0,
          day,
        );
        if (r.changes > 0) {
          newsAdded++;
          existingNewsForDedupe.push(candNews);
        }
      }
    }

    const extracted = extractDeterministicTasks(p.name, full, m.link, m.date, hint);
    candidateTasks.push(...extracted);
  }

  // 3. Dedupe internal antar-kandidat (terbaru menang, link/source saling melengkapi) lalu merge ke DB
  const mergedCandidates: TaskSeed[] = [];
  for (const c of candidateTasks) {
    const prev = mergedCandidates.find((x) => isSameTask(x, c, p.name));
    if (prev) {
      if (!prev.link && c.link) prev.link = c.link;
      if (!prev.source && c.source) prev.source = c.source;
      const prevWk = extractWeekNum(prev.title);
      const curWk = extractWeekNum(c.title);
      if (curWk > prevWk) prev.title = c.title;
      continue;
    }
    mergedCandidates.push({ ...c });
  }

  const tasksAdded = mergeProjectTasks(projectId, p.name, mergedCandidates, opts?.maxTasks ?? 8);
  return { newsAdded, newsPruned, tasksPruned, tasksAdded };
}

/** Jalankan sinkronisasi ketat 3 grup + merge task untuk SEMUA garapan aktif sekaligus. */
export function syncAllProjectsFromArchive(opts?: {
  pruneWrongNews?: boolean;
  pruneWrongTasks?: boolean;
}): Array<{ id: number; name: string; newsAdded: number; newsPruned: number; tasksPruned: number; tasksAdded: string[] }> {
  const projects = db
    .prepare("SELECT id, name FROM projects WHERE status = 'active' ORDER BY id ASC")
    .all() as Array<{ id: number; name: string }>;
  return projects.map((p) => {
    const r = syncProjectFromArchive(p.id, opts);
    return { id: p.id, name: p.name, ...r };
  });
}
