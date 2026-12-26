/**
 * Single source of truth untuk 3 grup/channel Telegram sumber yang diizinkan.
 * Pesan pribadi (DM), bot pribadi, maupun grup/channel lain WAJIB ditolak
 * di semua tahap (userbot archive, news/opportunity pipeline, backfill, & API).
 */

export interface AllowedTgGroup {
  username: string;
  label: string;
}

export const ALLOWED_TG_GROUPS: readonly AllowedTgGroup[] = [
  { username: "airdropfind", label: "Airdrop Finder" },
  { username: "bangpateng_airdrop", label: "BANG PATENG | AIRDROP" },
  { username: "airdropasc", label: "AIRDROP ASC" },
] as const;

export const ALLOWED_TG_USERNAMES = new Set<string>(
  ALLOWED_TG_GROUPS.map((g) => g.username.toLowerCase()),
);

/** SQL IN-clause literal (safe constant strings) untuk query tg_messages. */
export const ALLOWED_TG_SQL_IN = ALLOWED_TG_GROUPS.map((g) => `'${g.username}'`).join(",");

function normalizeFancyText(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9\s|_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const ALLOWED_NORMALIZED_TITLES = new Set<string>([
  "airdrop finder",
  "bang pateng | airdrop",
  "bang pateng airdrop",
  "airdrop asc",
]);

/** Bersihkan username Telegram: buang prefix tg:, @, atau https://t.me/ */
export function normalizeTgUsername(raw: string | null | undefined): string {
  return String(raw ?? "")
    .trim()
    .replace(/^tg:/i, "")
    .replace(/^https?:\/\/(?:t\.me|telegram\.me)\/(?:s\/)?/i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0]
    .trim()
    .toLowerCase();
}

/** True HANYA jika username chat termasuk dalam 3 grup Telegram yang diizinkan. */
export function isAllowedTgChat(username: string | null | undefined): boolean {
  const u = normalizeTgUsername(username);
  return u.length > 0 && ALLOWED_TG_USERNAMES.has(u);
}

/**
 * True jika field `source` di opportunities/news_items berasal dari salah satu 3 grup
 * (menerima format "tg:airdropfind", "tg:Airdrop Finder", maupun judul Unicode "tg:𝗕𝗔𝗡𝗚 𝗣𝗔𝗧𝗘𝗡𝗚 | 𝗔𝗜𝗥𝗗𝗥𝗢𝗣").
 */
export function isAllowedTgSource(source: string | null | undefined): boolean {
  const s = String(source ?? "").trim();
  if (!s) return false;
  if (isAllowedTgChat(s)) return true;
  const stripped = s.replace(/^tg:/i, "").trim();
  if (isAllowedTgChat(stripped)) return true;
  const norm = normalizeFancyText(stripped);
  return ALLOWED_NORMALIZED_TITLES.has(norm);
}

/** True jika link t.me/... berasal dari salah satu 3 grup yang diizinkan. */
export function isAllowedTgLink(link: string | null | undefined): boolean {
  const s = String(link ?? "").trim();
  if (!/^https?:\/\/(?:t\.me|telegram\.me)\//i.test(s)) return false;
  return isAllowedTgChat(s);
}

/** Label rapi & konsisten buat tampilan web dan pesan bot Telegram. */
export function canonicalTgGroupLabel(chatOrSource: string | null | undefined): string {
  const u = normalizeTgUsername(chatOrSource);
  const hit = ALLOWED_TG_GROUPS.find((g) => g.username === u);
  if (hit) return hit.label;
  const stripped = String(chatOrSource ?? "").replace(/^tg:/i, "").trim();
  const norm = normalizeFancyText(stripped);
  if (norm === "airdrop finder") return "Airdrop Finder";
  if (norm === "bang pateng | airdrop" || norm === "bang pateng airdrop") return "BANG PATENG | AIRDROP";
  if (norm === "airdrop asc") return "AIRDROP ASC";
  return stripped || u;
}
