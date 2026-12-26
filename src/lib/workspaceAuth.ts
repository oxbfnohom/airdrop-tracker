import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { keccak_256 } from "@noble/hashes/sha3.js";
import db from "./db";

export const SESSION_COOKIE = "at_ws";
export const SESSION_TTL_DAYS = 30;
export const ADMIN_WORKSPACE_ID = 1;

export interface WorkspaceRow {
  id: number;
  label: string;
  wallet_address: string | null;
  bot_token_enc: string;
  bot_username: string;
  bot_chat_id: string;
  bot_webhook_secret: string;
  is_admin: number;
  created_at: string;
}

export interface PublicWorkspace {
  id: number;
  label: string;
  walletAddress: string | null;
  botUsername: string | null;
  botConnected: boolean;
  botSimulated: boolean;
  isAdmin: boolean;
  createdAt: string;
}

export interface SessionInfo {
  tokenHash: string;
  deviceLabel: string;
  authMethod: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export function toPublicWorkspace(w: WorkspaceRow): PublicWorkspace {
  const isSimulated = Boolean(w.bot_chat_id && w.bot_chat_id.startsWith("local_"));
  return {
    id: w.id,
    label: w.label || (w.wallet_address ? shortAddr(w.wallet_address) : w.bot_username ? `@${w.bot_username}` : `User #${w.id}`),
    walletAddress: w.wallet_address,
    botUsername: w.bot_username || null,
    botConnected: Boolean(w.bot_token_enc && w.bot_chat_id && !isSimulated),
    botSimulated: isSimulated,
    isAdmin: Boolean(w.is_admin),
    createdAt: w.created_at,
  };
}

export function shortAddr(addr: string): string {
  return addr.length > 12 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr;
}

export function getRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || req.headers.get("host")?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto || new URL(req.url).protocol.replace(":", "") || "http";
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

export function isLocalRequest(req?: Request): boolean {
  if (!req || process.env.NODE_ENV === "production") return false;
  // Never trust proxy-forwarded headers for local privilege checks
  if (req.headers.get("x-forwarded-host") || req.headers.get("x-forwarded-for")) return false;
  const rawHost = (req.headers.get("host") || "").trim().toLowerCase();
  const hostname = rawHost.startsWith("[")
    ? rawHost.slice(0, rawHost.indexOf("]") + 1)
    : rawHost.split(":")[0];
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1" || hostname === "[::1]";
}

/**
 * Strict stealth guard for server-level admin endpoints (userbot 3-group reader,
 * global bot test, global maintenance/sync). Returns 404 (not 403) so non-admins
 * cannot discover where admin routes live.
 */
export async function requireAdminOrNotFound(): Promise<NextResponse | null> {
  const sess = await getCurrentSession();
  if (!sess || !sess.workspace.is_admin) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return null;
}

/* ---------------- AES-256-GCM Secret Encryption (Bot Tokens) ---------------- */

function getMasterKey(): Buffer {
  const envSecret = process.env.WORKSPACE_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash("sha256").update(envSecret).digest();
  }
  const existing = db.prepare("SELECT value FROM settings WHERE key = 'ws_master_key'").get() as
    | { value: string }
    | undefined;
  if (existing?.value && existing.value.length === 64) {
    return Buffer.from(existing.value, "hex");
  }
  const fresh = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('ws_master_key', ?)").run(fresh);
  return Buffer.from(fresh, "hex");
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload: string): string {
  if (!payload) return "";
  try {
    const [ivHex, tagHex, dataHex] = payload.split(":");
    if (!ivHex || !tagHex || !dataHex) return "";
    const key = getMasterKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
    return dec.toString("utf8");
  } catch {
    return "";
  }
}

export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/* ---------------- Device Label & Session Helpers ---------------- */

export function parseDeviceLabel(ua: string | null): string {
  const s = ua ?? "";
  if (/iphone/i.test(s)) return "iPhone";
  if (/android/i.test(s)) return "Android";
  if (/ipad/i.test(s)) return "iPad";
  if (/windows/i.test(s)) return "Windows PC";
  if (/macintosh|mac os/i.test(s)) return "Mac";
  if (/linux/i.test(s)) return "Linux";
  return "Browser";
}

export function createSession(workspaceId: number, authMethod: string, req?: Request): { rawToken: string; expiresAt: Date } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  const deviceLabel = parseDeviceLabel(req?.headers.get("user-agent") ?? null);

  db.prepare(
    `INSERT INTO sessions (token_hash, workspace_id, device_label, auth_method, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(tokenHash, workspaceId, deviceLabel, authMethod, expiresAt.toISOString());

  return { rawToken, expiresAt };
}

export function attachSessionCookie(res: NextResponse, rawToken: string, expiresAt: Date, req?: Request): void {
  const proto = (req?.headers.get("x-forwarded-proto") ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  const isHttps = proto === "https" || (req ? new URL(req.url).protocol === "https:" : false);
  res.cookies.set(SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    expires: expiresAt,
    path: "/",
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export function getSessionFromToken(rawToken: string | null | undefined): { workspace: WorkspaceRow; tokenHash: string } | null {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, w.*
       FROM sessions s
       JOIN workspaces w ON w.id = s.workspace_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as (WorkspaceRow & { token_hash: string; expires_at: string }) | undefined;
  if (!row) return null;
  if (Date.parse(row.expires_at) < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  db.prepare("UPDATE sessions SET last_seen_at = datetime('now') WHERE token_hash = ?").run(tokenHash);
  return { workspace: row, tokenHash };
}

export async function getCurrentSession(): Promise<{ workspace: WorkspaceRow; tokenHash: string } | null> {
  try {
    const store = await cookies();
    const raw = store.get(SESSION_COOKIE)?.value;
    return getSessionFromToken(raw);
  } catch {
    return null;
  }
}

export async function getCurrentWorkspaceId(): Promise<number | null> {
  const sess = await getCurrentSession();
  return sess ? sess.workspace.id : null;
}

export function listWorkspaceSessions(workspaceId: number, currentHash: string | null): SessionInfo[] {
  const rows = db
    .prepare(
      `SELECT token_hash, device_label, auth_method, created_at, last_seen_at, expires_at
       FROM sessions
       WHERE workspace_id = ? AND expires_at > ?
       ORDER BY last_seen_at DESC`,
    )
    .all(workspaceId, new Date().toISOString()) as Array<{
    token_hash: string;
    device_label: string;
    auth_method: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
  }>;

  return rows.map((r) => ({
    tokenHash: r.token_hash.slice(0, 12),
    deviceLabel: r.device_label,
    authMethod: r.auth_method,
    createdAt: r.created_at,
    lastSeenAt: r.last_seen_at,
    expiresAt: r.expires_at,
    current: r.token_hash === currentHash,
  }));
}

export function revokeCurrentSession(rawToken: string | null | undefined): void {
  if (!rawToken) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(rawToken));
}

export function revokeAllSessions(workspaceId: number): number {
  return db.prepare("DELETE FROM sessions WHERE workspace_id = ?").run(workspaceId).changes;
}

/* ---------------- Workspace Find-or-Create Helpers ---------------- */

export function getOrCreateWalletWorkspace(walletAddress: string): WorkspaceRow {
  const norm = walletAddress.trim().toLowerCase();
  const existing = db.prepare("SELECT * FROM workspaces WHERE lower(wallet_address) = ?").get(norm) as
    | WorkspaceRow
    | undefined;
  if (existing) return existing;

  const res = db
    .prepare("INSERT INTO workspaces (label, wallet_address) VALUES (?, ?)")
    .run(shortAddr(norm), norm);
  return db.prepare("SELECT * FROM workspaces WHERE id = ?").get(Number(res.lastInsertRowid)) as WorkspaceRow;
}

export function getWorkspaceById(id: number): WorkspaceRow | null {
  return (db.prepare("SELECT * FROM workspaces WHERE id = ?").get(id) as WorkspaceRow | undefined) ?? null;
}

export function getWorkspaceByBotUsername(username: string): WorkspaceRow | null {
  const clean = username.trim().replace(/^@/, "").toLowerCase();
  if (!clean) return null;
  return (
    (db.prepare("SELECT * FROM workspaces WHERE lower(bot_username) = ?").get(clean) as WorkspaceRow | undefined) ??
    null
  );
}

/* ---------------- EIP-191 Personal Sign Verification (@noble) ---------------- */

export function buildWalletSignMessage(walletAddress: string, nonce: string): string {
  return [
    "AirdropTracker — Login Workspace",
    "",
    "Sign pesan ini untuk menyimpan & membuka progres garapan lo di perangkat mana saja.",
    "Gratis (0 gas), bukan transaksi blockchain.",
    "",
    `Wallet: ${walletAddress.toLowerCase()}`,
    `Nonce: ${nonce}`,
  ].join("\n");
}

export function verifyEvmPersonalSignature(message: string, signatureHex: string, expectedAddress: string): boolean {
  try {
    const cleanHex = signatureHex.trim().replace(/^0x/i, "");
    if (cleanHex.length !== 130) return false;
    const raw = Buffer.from(cleanHex, "hex");
    if (raw.length !== 65) return false;

    const r = raw.subarray(0, 32);
    const s = raw.subarray(32, 64);
    let v = raw[64];
    if (v >= 27) v -= 27;
    if (v !== 0 && v !== 1) return false;

    const nobleSig = new Uint8Array(65);
    nobleSig[0] = v;
    nobleSig.set(r, 1);
    nobleSig.set(s, 33);

    const msgBytes = Buffer.from(message, "utf8");
    const prefix = Buffer.from(`\x19Ethereum Signed Message:\n${msgBytes.length}`, "utf8");
    const digest = keccak_256(Buffer.concat([prefix, msgBytes]));

    const recCompressed = secp256k1.recoverPublicKey(nobleSig, digest, { prehash: false });
    const recUncompressed = secp256k1.Point.fromBytes(recCompressed).toBytes(false);
    const recoveredAddr = "0x" + Buffer.from(keccak_256(recUncompressed.slice(1)).slice(-20)).toString("hex");
    return recoveredAddr.toLowerCase() === expectedAddress.trim().toLowerCase();
  } catch {
    return false;
  }
}

/* ---------------- Auth Nonce / Magic Link / 6-Digit Pair Code ---------------- */

export function cleanupExpiredNonces(): void {
  db.prepare("DELETE FROM auth_nonces WHERE expires_at < ?").run(new Date().toISOString());
}

export function createAuthNonce(params: {
  purpose: "wallet_login" | "bot_pair" | "magic_login" | "pair_code";
  ttlMs: number;
  workspaceId?: number | null;
  walletAddress?: string;
  botTokenEnc?: string;
  botUsername?: string;
  code?: string;
}): { nonce: string; code: string; expiresAt: Date } {
  cleanupExpiredNonces();
  const nonce = crypto.randomBytes(24).toString("base64url");
  const code = params.code ?? String(crypto.randomInt(100000, 999999));
  const expiresAt = new Date(Date.now() + params.ttlMs);

  db.prepare(
    `INSERT INTO auth_nonces (nonce, purpose, workspace_id, wallet_address, bot_token_enc, bot_username, code, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    nonce,
    params.purpose,
    params.workspaceId ?? null,
    (params.walletAddress ?? "").toLowerCase(),
    params.botTokenEnc ?? "",
    (params.botUsername ?? "").toLowerCase(),
    code,
    expiresAt.toISOString(),
  );

  return { nonce, code, expiresAt };
}

export function getSettingForWorkspace(workspaceId: number, key: string): string | null {
  const scopedKey = workspaceId === ADMIN_WORKSPACE_ID ? key : `ws:${workspaceId}:${key}`;
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(scopedKey) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSettingForWorkspace(workspaceId: number, key: string, value: string | null): void {
  const scopedKey = workspaceId === ADMIN_WORKSPACE_ID ? key : `ws:${workspaceId}:${key}`;
  if (value === null || value === "") {
    db.prepare("DELETE FROM settings WHERE key = ?").run(scopedKey);
  } else {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(scopedKey, value);
  }
}

/* ---------------- Telegram Bot Token Helpers ---------------- */

export const BOT_TOKEN_RE = /^\d{6,14}:[A-Za-z0-9_-]{30,60}$/;

export type BotTokenErrorCode =
  | "EMPTY_TOKEN"
  | "DEMO_LOCAL_ONLY"
  | "BOT_USERNAME_NOT_TOKEN"
  | "INVALID_FORMAT"
  | "INVALID_TOKEN"
  | "NETWORK_TIMEOUT"
  | "TELEGRAM_UNREACHABLE";

export function normalizeBotToken(raw: unknown): string {
  let s = String(raw ?? "");
  // Buang karakter tak terlihat (zero-width / BOM) dan trim whitespace/newline
  s = s.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  // Jika user menyalin baris dari .env (mis. BOT_TOKEN="..." atau export TELEGRAM_BOT_TOKEN=...)
  s = s.replace(/^(?:export\s+)?(?:TELEGRAM_)?BOT_TOKEN\s*=\s*/i, "").trim();
  // Buang kutip pembungkus ('...', "...", `...`)
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'") || (first === "`" && last === "`")) {
      s = s.slice(1, -1).trim();
    }
  }
  // Jika user menyalin URL Bot API (https://api.telegram.org/bot<TOKEN>/...)
  const apiUrlMatch = s.match(/^https?:\/\/api\.telegram\.org\/bot([^/?#\s]+)/i);
  if (apiUrlMatch) s = apiUrlMatch[1].trim();
  // Rapikan newline/tab yang terselip saat copy-paste dari Telegram mobile
  if (!s.includes(" ")) {
    s = s.replace(/[\r\n\t]+/g, "");
  }
  return s;
}

export async function verifyTelegramBotToken(
  token: string,
): Promise<{
  ok: boolean;
  username?: string;
  firstName?: string;
  simulated?: boolean;
  errorCode?: BotTokenErrorCode;
  error?: string;
}> {
  const clean = normalizeBotToken(token);

  if (!clean) {
    return {
      ok: false,
      errorCode: "EMPTY_TOKEN",
      error: "Tempel HTTP API Token dari @BotFather dulu (contoh: 123456789:AAH...).",
    };
  }

  // Mode simulasi lokal eksplisit (memudahkan Boss test pairing di localhost tanpa bikin bot baru)
  if (clean.toLowerCase().startsWith("demo:")) {
    const uname = clean
      .slice(5)
      .replace(/^@/, "")
      .replace(/[^a-zA-Z0-9_]/g, "")
      .toLowerCase();
    const finalName = uname.length >= 4 ? uname : `demo_airdrop_${crypto.randomInt(100, 999)}_bot`;
    return {
      ok: true,
      username: finalName.endsWith("bot") ? finalName : `${finalName}_bot`,
      firstName: "Demo Airdrop Bot",
      simulated: true,
    };
  }

  if (/^@[a-z0-9_]+$/i.test(clean) || /^https?:\/\/(?:t\.me|telegram\.me)\//i.test(clean)) {
    return {
      ok: false,
      errorCode: "BOT_USERNAME_NOT_TOKEN",
      error:
        "Itu username atau link bot, bukan token. Buka @BotFather lalu salin HTTP API Token (contoh: 123456789:AAH...).",
    };
  }

  if (!BOT_TOKEN_RE.test(clean)) {
    return {
      ok: false,
      errorCode: "INVALID_FORMAT",
      error: "Format token salah. Salin HTTP API Token lengkap dari @BotFather (contoh: 123456789:AAH...).",
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${clean}/getMe`, {
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: { username?: string; first_name?: string }; description?: string }
      | null;
    if (!res.ok || !data?.ok || !data.result?.username) {
      const desc = (data?.description ?? "").toLowerCase();
      const isRevokedOrInvalid =
        res.status === 401 || res.status === 404 || desc.includes("unauthorized") || desc.includes("not found");
      return {
        ok: false,
        errorCode: "INVALID_TOKEN",
        error: isRevokedOrInvalid
          ? "Token bot tidak valid atau sudah di-revoke di @BotFather. Cek ulang atau ambil token baru lewat /mybots."
          : `Token ditolak Telegram API${data?.description ? `: ${data.description}` : "."}`,
      };
    }
    return {
      ok: true,
      username: data.result.username.toLowerCase(),
      firstName: data.result.first_name || data.result.username,
      simulated: false,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") {
      return {
        ok: false,
        errorCode: "NETWORK_TIMEOUT",
        error: "Koneksi ke Telegram timeout. Periksa internet kamu lalu coba lagi.",
      };
    }
    return {
      ok: false,
      errorCode: "TELEGRAM_UNREACHABLE",
      error: "Gagal terhubung ke Telegram API. Pastikan koneksi internet aktif lalu coba lagi.",
    };
  }
}

/* ---------------- Per-Workspace Stats Helper ---------------- */

export function countWorkspaceData(workspaceId: number): { projects: number; tasks: number; wallets: number } {
  const projects = (
    db.prepare("SELECT COUNT(*) AS c FROM projects WHERE workspace_id = ? AND status = 'active'").get(workspaceId) as { c: number }
  ).c;
  const tasks = (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM tasks t
         JOIN projects p ON p.id = t.project_id
         WHERE p.workspace_id = ? AND p.status = 'active'`,
      )
      .get(workspaceId) as { c: number }
  ).c;
  const wallets = (db.prepare("SELECT COUNT(*) AS c FROM wallets WHERE workspace_id = ?").get(workspaceId) as { c: number }).c;
  return { projects, tasks, wallets };
}
