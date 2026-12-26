export type Freq = "daily" | "weekly" | "once";
export type Category =
  | "testnet"
  | "mainnet"
  | "retro"
  | "quest"
  | "nft"
  | "waitlist"
  | "node"
  | "social"
  | "bot"
  | "other";
export type Platform =
  | "galxe"
  | "zealy"
  | "layer3"
  | "questn"
  | "testnet"
  | "direct";

export const CATEGORIES: Category[] = [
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
];
export const FREQS: Freq[] = ["daily", "weekly", "once"];

export interface CategoryMeta {
  key: Category;
  label: string;
  color: string;
  tone: "neutral" | "accent" | "done" | "warn" | "danger";
  description: string;
}

/** Single source of truth untuk warna, label, dan deskripsi kategori antara Garapan & Peluang. */
export const CATEGORY_META: CategoryMeta[] = [
  {
    key: "retro",
    label: "Retro",
    color: "var(--warn)",
    tone: "warn",
    description: "Retroactive — farming interaksi historis on-chain",
  },
  {
    key: "mainnet",
    label: "Mainnet",
    color: "var(--tier-a)",
    tone: "done",
    description: "Garapan mainnet — bridge, swap, poin/aksi di mainnet",
  },
  {
    key: "testnet",
    label: "Testnet",
    color: "var(--tier-b)",
    tone: "accent",
    description: "Garapan testnet — faucet, tx/kontrak di jaringan testnet",
  },
  {
    key: "nft",
    label: "NFT",
    color: "var(--tier-s)",
    tone: "warn",
    description: "Mint/WL NFT — freemint, GTD, koleksi, pass NFT",
  },
  {
    key: "quest",
    label: "Quest",
    color: "var(--done)",
    tone: "done",
    description: "Quest & Poin — Galxe, Zealy, Layer3, TaskOn, daily check-in",
  },
  {
    key: "waitlist",
    label: "Waitlist",
    color: "var(--cat-waitlist)",
    tone: "accent",
    description: "Waitlist & Early Access — daftar awal, whitelist protokol, pre-launch",
  },
  {
    key: "node",
    label: "Node",
    color: "var(--danger)",
    tone: "danger",
    description: "Jalanin node / validator / DePIN",
  },
  {
    key: "social",
    label: "Social",
    color: "var(--cat-social)",
    tone: "neutral",
    description: "Task sosial — follow/RT, connect X & TG, creator video",
  },
  {
    key: "bot",
    label: "Bot",
    color: "var(--cat-bot)",
    tone: "neutral",
    description: "Bot mining Telegram & mini-app",
  },
  {
    key: "other",
    label: "Lainnya",
    color: "var(--tier-c)",
    tone: "neutral",
    description: "Jenis lainnya / belum spesifik",
  },
];

export const CATEGORY_BY_KEY: Record<Category, CategoryMeta> = Object.fromEntries(
  CATEGORY_META.map((m) => [m.key, m]),
) as Record<Category, CategoryMeta>;

export const CHAINS: Record<string, { name: string; etherscanId: number | null }> = {
  eth: { name: "Ethereum", etherscanId: 1 },
  sepolia: { name: "Ethereum Sepolia", etherscanId: 11155111 },
  holesky: { name: "Holesky", etherscanId: 17000 },
  arb: { name: "Arbitrum", etherscanId: 42161 },
  "arb-sepolia": { name: "Arbitrum Sepolia", etherscanId: 421614 },
  base: { name: "Base", etherscanId: 8453 },
  "base-sepolia": { name: "Base Sepolia", etherscanId: 84532 },
  op: { name: "Optimism", etherscanId: 10 },
  "op-sepolia": { name: "OP Sepolia", etherscanId: 11155420 },
  polygon: { name: "Polygon", etherscanId: 137 },
  amoy: { name: "Polygon Amoy", etherscanId: 80002 },
  bsc: { name: "BNB Chain", etherscanId: 56 },
  "bsc-testnet": { name: "BNB Testnet", etherscanId: 97 },
  zksync: { name: "zkSync Era", etherscanId: 324 },
  linea: { name: "Linea", etherscanId: 59144 },
  scroll: { name: "Scroll", etherscanId: 534352 },
  blast: { name: "Blast", etherscanId: 81457 },
  monad: { name: "Monad", etherscanId: 143 },
  sei: { name: "Sei", etherscanId: 1329 },
  aptos: { name: "Aptos", etherscanId: null },
  sui: { name: "Sui", etherscanId: null },
  solana: { name: "Solana", etherscanId: null },
};

export interface Project {
  id: number;
  name: string;
  url: string;
  platform: Platform;
  category: Category;
  chains: string;
  status: string;
  tge_date: string | null;
  notes: string;
  rss_url: string;
  enrichment: string | null;
  referral: string;
  /** Diisi kalau garapan ini ekosistem di dalam garapan lain (mainnet/testnet) — id project induknya. */
  parent_id?: number | null;
  created_at: string;
}

export interface Task {
  id: number;
  project_id: number;
  title: string;
  freq: Freq;
  onchain: number;
  chain: string;
  link: string;
  source: string;
  created_at: string;
}

export interface Enrichment {
  summary?: string;
  founder?: string;
  team?: string;
  funding?: string;
  investors?: string;
  whitepaper?: string;
  docs?: string;
  x?: string;
  tge_hint?: string;
  risk?: string;
  name?: string;
  telegram?: string;
}

export function localDay(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// kata generik yang gak boleh jadi penanda identitas project (mencegah false match lintas garapan)
export const GENERIC_WORDS = new Set([
  "airdrop", "airdrops", "blockchain", "chain", "network", "protocol", "foundation", "finance",
  "official", "testnet", "mainnet", "devnet", "quest", "quests", "labs", "lab", "dao", "the", "and",
  "app", "new", "token", "coin", "crypto", "quantum", "exchange", "model", "action",
  "whitelist", "waitlist", "allowlist", "freemint", "mint", "minting", "genesis", "pass", "passes",
  "wl", "gtd", "fcfs", "nft", "nfts", "mission", "missions", "campaign", "campaigns", "event", "events",
  "task", "tasks", "daily", "weekly", "season", "week", "phase", "epoch", "point", "points",
  "reward", "rewards", "pool", "pools", "bonus", "claim", "checker", "check", "early", "access",
  "prelaunch", "launch", "live", "update", "free", "open", "drop", "retro", "node", "bot", "miner",
  "mining", "game", "play", "earn", "social", "socials", "connect", "wallet", "address", "form",
  "forms", "apply", "register", "signup", "swap", "bridge", "stake", "staking", "trade", "trading", "studio",
  "world", "club", "hub", "pad", "group", "channel", "channels", "finder", "recap", "summary", "guide", "detail",
  "details", "info", "news", "alert", "reminder", "source", "code", "invite", "ref", "referral",
  "round", "tier", "rank", "score", "level", "badge", "role", "roles", "holder", "holders",
  "winner", "winners", "list", "winnerlist", "snapshot", "tge", "listing", "presale", "sale",
  "launchpad", "marketplace", "market", "collection", "series", "edition", "special", "limited",
  "spot", "spots", "pack", "packs", "box", "crate", "card", "cards", "gift", "gifts", "story",
  "complete", "completed", "instant", "instan", "acces", "misi", "seru", "finish", "finished",
  "submit", "verify", "verified", "visit", "follow", "retweet", "like", "comment", "reply", "vote",
  "share", "enter", "participate", "must", "only", "here", "today", "tomorrow", "christmas",
  "holiday", "happy", "merry", "error", "done", "click", "copy", "paste", "send", "make", "take",
  "give", "find", "join", "start", "stop", "keep", "wait", "read", "more", "best", "easy", "fast",
  "good", "great", "huge", "mini", "mega", "super", "ultra", "next", "last", "final", "chance",
  "redeem", "now", "you", "can", "your", "for", "with", "from", "that", "this", "will", "all",
  "get", "win", "end", "ends", "ending", "coming", "soon",
  "monero", "btc", "eth", "sol", "sui", "evm", "ton", "rh", "zama", "canton", "zksync",
  // Platform quest/sosial, PaaS/hosting & segmen URL umum (WAJIB generik biar lintas-project gak saling ketuker!)
  "galxe", "zealy", "layer3", "taskon", "intract", "guild", "questn", "carv", "opensea",
  "discord", "telegram", "twitter", "activity", "share", "space", "viewform", "formresponse",
  "superboard", "rally", "github", "gitlab", "vercel", "netlify", "pages", "surge",
  "firebaseapp", "herokuapp", "railway", "onrender", "google", "docs", "notion", "gitbook",
  "medium", "mirror", "paragraph", "substack", "youtube", "youtu", "linktr", "apple", "play",
  "coingecko", "coinmarketcap", "binance", "okx", "bybit", "gate", "bgw", "bitget",
  "explore", "home", "dashboard", "rewards", "badges", "spaces", "loyalty", "communities",
  "bounties", "overview", "collections", "assets", "drops", "quests", "campaigns", "items",
  // Nama grup TG sumber & admin (jangan pernah jadi nama/token project)
  "naxweb3", "airdropfind", "airdropasc", "bangpateng", "pateng",
  // Kata umum/slang ID & crypto generik yang sering bikin false match di chat grup
  "mayan", "pump", "farm", "farming", "cash", "draw", "punks", "punk", "bird", "perp",
  "exe", "eco", "ecosystem", "ritual", "base", "web3", "defi", "dex", "day", "alpha", "beta",
  "proof", "vault", "street", "stark", "chairs", "eggs", "egg", "dogs", "cats",
  // Kata bahasa Inggris/crypto umum yang sering nyasar lintas project (mis. "verify your identity" -> "Kin Identity")
  "identity", "public", "instant", "giveaway", "verify", "verified", "account", "profile", "human",
  "passport", "privacy", "private", "global", "digital", "agent", "agents", "capital", "venture",
  "ventures", "holdings", "media", "games", "gaming", "arena", "sports", "music", "video", "voice",
  "cloud", "server", "layer", "router", "oracle", "yield", "lending", "borrow", "credit", "margin",
  "perps", "futures", "options", "index", "tribe", "squad", "order", "verse", "realm", "oasis",
  "forge", "craft", "build", "stack", "block", "pulse", "spark", "flash", "boost", "power", "force",
  "core", "edge", "mesh", "flow", "wave", "rise", "peak", "apex", "prime", "omega", "delta", "sigma",
  "ultra", "hyper", "super", "mega", "meta", "omni", "nova", "aura", "echo", "flux", "void", "zero",
  "hero", "king", "lord", "lords", "soul", "mind", "life", "time", "zone", "grid", "data", "tech",
  "corp", "fund", "bank", "gold", "loot", "real", "true", "pure", "rare", "safe", "fast", "easy",
  "best", "next", "move", "send", "sync", "host", "port", "mail", "chat", "talk", "feed", "post",
  "read", "user", "users", "auto", "solo", "dual", "mono", "poly", "multi", "result", "results",
]);

/**
 * Token penanda nama project buat nyocokin mention di teks grup.
 * "DAC Quantum Blockchain (Dachain)" → ["dac", "dachain"] — jadi pesan
 * "DA Chain (DAC)" / "dachain" pun tetep ke-deteksi, gak perlu nama lengkap persis.
 */
export function nameTokens(name: string): string[] {
  const out = new Set<string>();

  // isi kurung = alias/ticker, hampir selalu penanda kuat: (Dachain), (DAC)
  for (const paren of name.matchAll(/\(([^()]+)\)/g)) {
    for (const w of paren[1].match(/[A-Za-z0-9]+/g) ?? []) {
      const lw = w.toLowerCase();
      if (lw.length >= 2 && /[a-z]/.test(lw) && !GENERIC_WORDS.has(lw)) out.add(lw);
    }
  }

  // kata biasa: kapital semua (ticker, mis. "DAC Quantum") lolos walau pendek,
  // kata normal harus >= 4 huruf, mengandung huruf (bukan angka murni), dan bukan kata generik
  const stripped = name.replace(/\([^()]*\)/g, " ");
  for (const w of stripped.match(/[A-Za-z0-9]+/g) ?? []) {
    const lw = w.toLowerCase();
    if (GENERIC_WORDS.has(lw) || !/[a-z]/.test(lw)) continue;
    const isTicker = /^[A-Z]{2,6}$/.test(w);
    if (isTicker || lw.length >= 4) out.add(lw);
  }

  // fallback: nama emang cuma kata generik ("Quantum") — pakai apa adanya asal mengandung huruf
  if (!out.size) {
    for (const w of name.match(/[A-Za-z0-9]+/g) ?? []) {
      if (w.length >= 3 && /[a-z]/i.test(w)) out.add(w.toLowerCase());
    }
  }
  return [...out];
}

/**
 * Ticker/alias tegas: isi kurung "(DAC)" + kata KAPITAL SEMUA 2-6 huruf ("DAC").
 * Penanda identitas paling kuat — dua nama yang share ticker ini hampir pasti
 * project yang sama ("DA Chain (DAC) Interstellar" ↔ "DAC Quantum Blockchain").
 */
export function tickerTokens(name: string): string[] {
  const out = new Set<string>();
  for (const paren of name.matchAll(/\(([^()]+)\)/g)) {
    for (const w of paren[1].match(/[A-Za-z0-9]+/g) ?? []) {
      const lw = w.toLowerCase();
      if (lw.length >= 2 && lw.length <= 8 && /[a-z]{2}/.test(lw) && !GENERIC_WORDS.has(lw)) out.add(lw);
    }
  }
  for (const w of name.match(/[A-Za-z0-9]+/g) ?? []) {
    if (/^[A-Z]{2,6}$/.test(w) && !GENERIC_WORDS.has(w.toLowerCase())) out.add(w.toLowerCase());
  }
  return [...out];
}
