"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { PublicWorkspace, SessionInfo } from "@/lib/workspaceAuth";
import { BezelCard, SPRING_SNAPPY } from "./MotionPrimitives";
import { useTheme } from "./ThemeAmbient";
import { useToast } from "./ui/Toast";
import RubberSegment from "./reactbits/RubberSegment";
import SpecularButton from "./reactbits/SpecularButton";
import BrandLogo from "./BrandLogo";

export interface AuthStatePayload {
  authenticated: boolean;
  workspace: PublicWorkspace | null;
  stats: { projects: number; tasks: number; wallets: number } | null;
  sessions: SessionInfo[];
  localMode: boolean;
}

export type AuthTab = "bot" | "device";

interface PendingBotPair {
  nonce: string;
  code: string;
  botUsername: string;
  botFirstName: string;
  deepLink: string;
}

const TOKEN_FORMAT_RE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;
const EXAMPLE_PLACEHOLDER_TOKEN = "1234567890:AAH_CONTOH_BUKAN_TOKEN_ASLI_xY9z";

function normalizeTokenInput(value: string): string {
  let v = value.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  v = v.replace(/^["'`]+|["'`]+$/g, "").trim();
  const envMatch = v.match(/^(?:export\s+)?(?:TELEGRAM_)?BOT_TOKEN\s*=\s*(.+)$/i);
  if (envMatch) v = envMatch[1].replace(/^["'`]+|["'`]+$/g, "").trim();
  const urlMatch = v.match(/api\.telegram\.org\/bot([^/?#\s]+)/i);
  if (urlMatch) v = urlMatch[1];
  return v.replace(/[\r\n\t]+/g, "").trim();
}

function getTokenHint(raw: string): string | null {
  const v = normalizeTokenInput(raw);
  if (!v) return null;
  if (v.startsWith("@") || /(?:^|\/\/)(?:t\.me|telegram\.me)\//i.test(v)) {
    return "Itu username atau link bot, bukan token. Salin HTTP API Token dari @BotFather (format: 123456789:AAH…).";
  }
  if (/^\d{4,}$/.test(v)) {
    return "Kurang bagian setelah titik dua (:). Salin seluruh token dari @BotFather (format: 123456789:AAH…).";
  }
  if (v === EXAMPLE_PLACEHOLDER_TOKEN) {
    return "Itu hanya contoh ilustrasi. Buat bot Anda di @BotFather lalu salin token aslinya.";
  }
  if (!TOKEN_FORMAT_RE.test(v) && v.length >= 6) {
    return "Format belum cocok. Pastikan tidak ada spasi tambahan. Contoh: 123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";
  }
  return null;
}

function formatRelative(iso: string): string {
  const t = Date.parse(iso.includes("T") ? iso : `${iso.replace(" ", "T")}Z`);
  if (Number.isNaN(t)) return iso;
  const mins = Math.max(0, Math.round((Date.now() - t) / 60_000));
  if (mins < 1) return "baru saja";
  if (mins < 60) return `${mins}m lalu`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}j lalu`;
  return `${Math.round(hrs / 24)}h lalu`;
}

function SvgIcon({ children, size = 14, className = "" }: { children: React.ReactNode; size?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      {children}
    </svg>
  );
}

const IconCopy = () => (
  <SvgIcon size={12}>
    <rect x="9" y="9" width="13" height="13" rx="2.5" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </SvgIcon>
);

const IconCheck = () => (
  <SvgIcon size={12}>
    <path d="M20 6 9 17l-5-5" />
  </SvgIcon>
);

const IconClipboard = () => (
  <SvgIcon size={13}>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
  </SvgIcon>
);

const IconLock = () => (
  <SvgIcon size={11.5}>
    <rect x="4" y="11" width="16" height="10" rx="2.5" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </SvgIcon>
);

const IconExternal = () => (
  <SvgIcon size={12}>
    <path d="M15 3h6v6" />
    <path d="M10 14 21 3" />
    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </SvgIcon>
);

const IconChevron = ({ open }: { open: boolean }) => (
  <SvgIcon size={13} className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
    <path d="m6 9 6 6 6-6" />
  </SvgIcon>
);

const IconTelegram = ({ size = 14 }: { size?: number }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className="shrink-0"
  >
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </svg>
);

export function AuthPanel({
  auth,
  initialTab = "bot",
  onAuthenticated,
  onClose,
  standalone = false,
}: {
  auth: AuthStatePayload | null;
  initialTab?: AuthTab;
  onAuthenticated: () => void | Promise<void>;
  onClose?: () => void;
  standalone?: boolean;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const toast = useToast();
  const tokenInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pasteNotice, setPasteNotice] = useState("");
  const [copiedNewbot, setCopiedNewbot] = useState(false);
  const [guideExpanded, setGuideExpanded] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);

  // Bot pairing state
  const [botToken, setBotToken] = useState("");
  const [pendingBot, setPendingBot] = useState<PendingBotPair | null>(null);
  const [connectedBot, setConnectedBot] = useState<string | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  // Cross-device state
  const [pairCode, setPairCode] = useState<{ code: string; formattedCode: string } | null>(null);
  const [approveCode, setApproveCode] = useState("");
  const [magicBotUser, setMagicBotUser] = useState("");
  const [magicPreview, setMagicPreview] = useState<string | null>(null);

  const isAuthed = Boolean(auth?.authenticated);
  const showGuide = !isAuthed || guideExpanded;
  const inlineHint = getTokenHint(botToken);

  const finishAuth = useCallback(
    async (msg: string, botUsername?: string | null) => {
      const cleanUser = (botUsername ?? "").replace(/^@/, "");
      toast(msg, "done");
      setConnectedBot(cleanUser || "bot");
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (standalone) {
        closeTimerRef.current = setTimeout(() => {
          void onAuthenticated();
        }, 1600);
        return;
      }
      // Refresh dashboard immediately behind the modal, then auto-close cleanly
      await onAuthenticated();
      closeTimerRef.current = setTimeout(() => {
        onClose?.();
      }, 1600);
    },
    [onAuthenticated, onClose, standalone, toast],
  );

  // Auto-poll pairing status every 1.5s when waiting for real bot START click in Telegram
  useEffect(() => {
    if (!pendingBot) return;
    let cancelled = false;
    const t = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch("/api/auth/bot/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nonce: pendingBot.nonce }),
        });
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.ok) {
          clearInterval(t);
          setPendingBot(null);
          const uname = data.workspace?.botUsername ?? pendingBot.botUsername;
          await finishAuth(`Anda sudah terkoneksi dengan bot Telegram Anda (@${uname})!`, uname);
        }
      } catch {
        /* ignore transient poll error */
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [pendingBot, finishAuth]);

  // Poll 6-digit pairing code status when laptop displays a code
  useEffect(() => {
    if (!pairCode) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/auth/pair?code=${pairCode.code}`).then((x) => x.json()).catch(() => null);
      if (r?.status === "paired") {
        clearInterval(t);
        setPairCode(null);
        await finishAuth(
          "Anda sudah terkoneksi dengan bot Telegram Anda!",
          r?.workspace?.botUsername,
        );
      }
    }, 2000);
    return () => clearInterval(t);
  }, [pairCode, finishAuth]);

  async function copyNewbotCommand() {
    try {
      await navigator.clipboard.writeText("/newbot");
      setCopiedNewbot(true);
      toast("Perintah /newbot disalin — tempel ke chat @BotFather.", "done");
      setTimeout(() => setCopiedNewbot(false), 1800);
    } catch {
      toast("Salin manual: ketik /newbot di @BotFather.", "info");
    }
  }

  async function pasteTokenFromClipboard() {
    setErr("");
    setPasteNotice("");
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error("unavailable");
      }
      const text = await navigator.clipboard.readText();
      const cleaned = normalizeTokenInput(text);
      if (!cleaned) {
        setPasteNotice("Clipboard kosong — salin HTTP API Token dari @BotFather dulu.");
        tokenInputRef.current?.focus();
        return;
      }
      setBotToken(cleaned);
      const hint = getTokenHint(cleaned);
      if (hint) {
        setPasteNotice("");
        toast("Teks ditempel — cek format token di bawah kolom.", "info");
      } else {
        toast("Token ditempel. Klik Hubungkan & Masuk!", "done");
      }
      tokenInputRef.current?.focus();
    } catch {
      setPasteNotice("Akses clipboard diblokir browser — tekan Ctrl+V atau tahan lalu Tempel di kolom.");
      tokenInputRef.current?.focus();
    }
  }

  async function startBotPair(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = normalizeTokenInput(botToken);
    if (!cleaned) {
      setErr("Tempel HTTP API Token dari @BotFather dulu (format: 123456789:AAH…).");
      tokenInputRef.current?.focus();
      return;
    }
    const hint = getTokenHint(cleaned);
    if (hint) {
      setErr(hint);
      tokenInputRef.current?.focus();
      return;
    }
    setErr("");
    setPasteNotice("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/bot/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Token bot ditolak oleh Telegram.");
      // Bot lama yang sudah pernah verifikasi → langsung masuk tanpa klik START ulang!
      if (data?.instantLogin) {
        setBotToken("");
        const uname = data.botUsername ?? data.workspace?.botUsername;
        await finishAuth(`Anda sudah terkoneksi dengan bot Telegram Anda (@${uname})!`, uname);
        return;
      }
      setPendingBot(data);
      setBotToken("");
    } catch (e) {
      setErr((e as Error).message || "Gagal memverifikasi token bot.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmBotPair() {
    if (!pendingBot) return;
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/bot/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nonce: pendingBot.nonce }),
      });
      const data = await res.json();
      if (data?.pending) {
        toast(data.message || "Belum terdeteksi klik START — buka bot di Telegram lalu klik START.", "info");
        return;
      }
      if (!res.ok) throw new Error(data?.error || "Gagal konfirmasi bot.");
      setPendingBot(null);
      const uname = data.workspace?.botUsername ?? pendingBot.botUsername;
      await finishAuth(`Anda sudah terkoneksi dengan bot Telegram Anda (@${uname})!`, uname);
    } catch (e) {
      setErr((e as Error).message || "Gagal konfirmasi bot.");
    } finally {
      setBusy(false);
    }
  }

  async function generatePairCode() {
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/pair", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Gagal buat kode.");
      setPairCode({ code: data.code, formattedCode: data.formattedCode });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function approvePairCode(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/pair", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: approveCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Kode tidak valid.");
      setApproveCode("");
      toast(`Kode ${data.code} diizinkan! Perangkat baru otomatis masuk.`, "done");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function requestMagicLink(e?: React.FormEvent) {
    e?.preventDefault();
    setErr("");
    setBusy(true);
    setMagicPreview(null);
    try {
      const res = await fetch("/api/auth/magic", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botUsername: magicBotUser.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Gagal bikin Magic Link.");
      if (data.sentToTelegram) {
        toast("Magic Link terkirim ke chat bot Telegram lo! (Berlaku 5 menit)", "done");
      } else if (data.magicUrl) {
        setMagicPreview(data.magicUrl);
        toast("Magic Link siap dipakai (berlaku 5 menit).", "done");
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout(scope: "one" | "all") {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope }),
      });
      await onAuthenticated();
      toast(scope === "all" ? "Semua sesi perangkat diputus." : "Keluar ke mode Guest publik.", "info");
      onClose?.();
    } finally {
      setBusy(false);
    }
  }

  const normalizedInput = normalizeTokenInput(botToken);
  const canSubmitToken = Boolean(normalizedInput) && !busy;

  if (connectedBot !== null) {
    return (
      <BezelCard
        tilt={false}
        glow="hero"
        className="w-full max-w-[520px]"
        coreClassName="hero-command-core flex flex-col items-center gap-4 p-6 text-center sm:p-8"
      >
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={SPRING_SNAPPY}
          className="grid size-14 place-items-center rounded-full border border-done/50 bg-done/15 text-done-fg shadow-[0_0_28px_-6px_var(--done)]"
          aria-hidden="true"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </motion.div>

        <div className="space-y-1.5">
          <h2 className="font-display text-[20px] font-extrabold leading-tight tracking-[-0.02em] text-text">
            Anda sudah terkoneksi dengan bot Telegram Anda!
          </h2>
          <p className="text-[13px] leading-relaxed text-muted">
            {connectedBot && connectedBot !== "bot" ? (
              <>
                <span className="font-mono font-semibold text-done-fg">@{connectedBot}</span> berhasil terhubung. Menutup otomatis dan menampilkan dashboard…
              </>
            ) : (
              "Bot berhasil terhubung. Menutup otomatis dan menampilkan dashboard…"
            )}
          </p>
        </div>

        <div className="h-1.5 w-full max-w-[240px] overflow-hidden rounded-full bg-surface-2">
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 1.55, ease: "easeInOut" }}
            className="h-full origin-left rounded-full bg-done"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
            if (standalone) void onAuthenticated();
            else onClose?.();
          }}
          className="btn-primary min-h-10 cursor-pointer px-5 text-[13px] font-bold"
        >
          Buka Dashboard Sekarang →
        </button>
      </BezelCard>
    );
  }

  return (
    <BezelCard
      tilt={false}
      glow="hero"
      className={standalone ? "w-full max-w-[520px]" : "w-full max-w-[520px]"}
      coreClassName="hero-command-core space-y-4 overflow-x-clip p-4 sm:p-6"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo size={42} />
          <div className="min-w-0">
            <h2 className="font-display text-[19px] font-extrabold leading-tight tracking-[-0.03em] text-text">
              {isAuthed ? "Workspace & Perangkat" : "Masuk dengan Bot Telegram"}
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {isAuthed
                ? `Aktif sebagai ${auth?.workspace?.label}`
                : "Tanpa Google · Tanpa konek wallet · 1× pasang"}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-border bg-surface-2 text-xs text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            ✕
          </button>
        )}
      </div>

      {/* Mode Tabs */}
      <RubberSegment
        value={tab}
        onChange={(next) => {
          setTab(next);
          setErr("");
          setPasteNotice("");
        }}
        fullWidth
        ariaLabel="Metode masuk Telegram"
        items={[
          { value: "bot", label: "Bot Telegram" },
          { value: "device", label: "Perangkat Lain" },
        ]}
      />

      {err && (
        <div
          role="alert"
          className="rounded-[11px] border border-danger/40 bg-danger/10 px-3 py-2 font-mono text-[11px] leading-relaxed text-danger-fg"
        >
          {err}
        </div>
      )}

      {/* TAB 1: TELEGRAM BOT TOKEN (PRIMARY) */}
      {tab === "bot" && (
        <div className="space-y-3">
          {!pendingBot ? (
            <>
              {/* Logged-in compact workspace summary + toggle to expand bot setup */}
              {isAuthed && (
                <button
                  type="button"
                  onClick={() => setGuideExpanded((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[11px] border border-border bg-well/70 px-3 py-2 text-left text-xs transition-colors hover:border-border-strong hover:bg-surface-2"
                >
                  <span className="font-medium text-text">
                    {guideExpanded ? "Sembunyikan panduan token" : "Ganti atau hubungkan bot Telegram lain"}
                  </span>
                  <IconChevron open={guideExpanded} />
                </button>
              )}

              {/* Beginner-friendly 5-Step @BotFather Tutorial (always open for guests, collapsible when logged in) */}
              {showGuide && (
                <div className="space-y-3.5">
                  {/* Prominent Direct CTA to @BotFather */}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary flex min-h-11 w-full items-center justify-center gap-2 rounded-[12px] px-4 text-[13.5px] font-bold shadow-xs"
                  >
                    <IconTelegram size={16} />
                    <span>Buka @BotFather di Telegram ↗</span>
                  </a>

                  {/* 5 Crystal-Clear Indonesian Steps */}
                  <div className="rounded-[13px] border border-border bg-well/75 p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                        Panduan Pemula (5 Langkah · ±1 Menit)
                      </p>
                      <span className="shrink-0 rounded-full border border-done/35 bg-done/12 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-done-fg">
                        Gratis
                      </span>
                    </div>

                    <ol className="space-y-2.5 text-[12.5px] leading-snug text-text">
                      {/* Step 1 */}
                      <li className="flex items-start gap-2.5">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[7px] bg-accent/15 font-mono text-[10.5px] font-bold text-accent-fg ring-1 ring-inset ring-accent/35">
                          1
                        </span>
                        <p className="min-w-0 flex-1">
                          Tekan <strong className="font-semibold">Buka @BotFather</strong> di atas → lalu tekan tombol{" "}
                          <strong className="font-semibold text-accent-fg">START</strong> di Telegram.
                        </p>
                      </li>

                      {/* Step 2 */}
                      <li className="flex items-start gap-2.5 border-t border-border/60 pt-2.5">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[7px] bg-surface-2 font-mono text-[10.5px] font-bold text-text ring-1 ring-inset ring-border-strong">
                          2
                        </span>
                        <div className="min-w-0 flex-1">
                          <span>Klik tombol </span>
                          <button
                            type="button"
                            onClick={() => void copyNewbotCommand()}
                            title="Salin /newbot"
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 align-middle font-mono text-[11px] font-semibold transition-colors ${
                              copiedNewbot
                                ? "border-done/45 bg-done/15 text-done-fg"
                                : "border-accent/40 bg-accent/10 text-accent-fg hover:border-accent/65 hover:bg-accent/18"
                            }`}
                          >
                            <span>{copiedNewbot ? "Tersalin!" : "Salin /newbot"}</span>
                            {copiedNewbot ? <IconCheck /> : <IconCopy />}
                          </button>
                          <span> → tempel &amp; kirim ke </span>
                          <span className="font-mono text-[11.5px] font-semibold text-text">@BotFather</span>.
                        </div>
                      </li>

                      {/* Step 3 */}
                      <li className="flex items-start gap-2.5 border-t border-border/60 pt-2.5">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[7px] bg-surface-2 font-mono text-[10.5px] font-bold text-text ring-1 ring-inset ring-border-strong">
                          3
                        </span>
                        <p className="min-w-0 flex-1">
                          Ketik <strong className="font-semibold">nama bebas</strong> (contoh:{" "}
                          <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-text">
                            Airdrop Saya
                          </code>
                          ), lalu ketik <strong className="font-semibold">username berakhiran</strong>{" "}
                          <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-accent-fg">
                            bot
                          </code>{" "}
                          (contoh:{" "}
                          <code className="break-all rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-text">
                            airdropsaya_bot
                          </code>
                          ).
                        </p>
                      </li>

                      {/* Step 4 */}
                      <li className="flex items-start gap-2.5 border-t border-border/60 pt-2.5">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[7px] bg-surface-2 font-mono text-[10.5px] font-bold text-text ring-1 ring-inset ring-border-strong">
                          4
                        </span>
                        <p className="min-w-0 flex-1">
                          Di balasan <span className="font-mono text-[11.5px] font-semibold">@BotFather</span>,{" "}
                          <strong className="font-semibold">salin kode panjang</strong> di bawah{" "}
                          <em className="text-muted">&ldquo;Use this token to access the HTTP API&rdquo;</em>{" "}
                          <span className="font-mono text-[11px] text-faint">(format: 123456789:AAH...)</span>.
                        </p>
                      </li>

                      {/* Step 5 */}
                      <li className="flex items-start gap-2.5 border-t border-border/60 pt-2.5">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[7px] bg-done/15 font-mono text-[10.5px] font-bold text-done-fg ring-1 ring-inset ring-done/35">
                          5
                        </span>
                        <p className="min-w-0 flex-1">
                          Kembali ke sini → klik <strong className="font-semibold">Tempel</strong> → klik{" "}
                          <strong className="font-semibold text-done-fg">Hubungkan &amp; Masuk</strong> → selesai!
                        </p>
                      </li>
                    </ol>
                  </div>

                  {/* Visual Mock Preview Card: Contoh balasan @BotFather */}
                  <div className="rounded-[13px] border border-border-strong/70 bg-surface-2/60 p-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                        Contoh balasan @BotFather
                      </span>
                      <span className="shrink-0 rounded-full border border-border-strong bg-surface px-2 py-0.5 font-mono text-[9.5px] font-medium text-faint">
                        Ilustrasi (token palsu)
                      </span>
                    </div>

                    <div className="rounded-[11px] border border-border bg-surface p-3 shadow-xs">
                      <div className="mb-1.5 flex items-center gap-1.5">
                        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent/15 text-accent-fg">
                          <IconTelegram size={11} />
                        </span>
                        <span className="text-[11.5px] font-bold text-accent-fg">BotFather</span>
                        <span
                          aria-label="Verified"
                          className="inline-flex size-3.5 items-center justify-center rounded-full bg-accent text-[8px] font-bold text-primary-fg"
                        >
                          ✓
                        </span>
                      </div>

                      <p className="text-[11.5px] leading-relaxed text-muted">
                        Done! Congratulations on your new bot. You will find it at{" "}
                        <span className="text-accent-fg">t.me/airdropsaya_bot</span>.
                      </p>
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                        Use this token to access the HTTP API:
                      </p>

                      {/* Highlighted Fake Placeholder Token */}
                      <div className="mt-1.5 flex flex-col gap-1.5 rounded-[9px] border-2 border-dashed border-done/60 bg-done/10 px-2.5 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.06em] ${
                              isLight ? "bg-[#047857] text-white" : "bg-done text-[#052e22]"
                            }`}
                          >
                            ← Salin bagian ini
                          </span>
                          <span className="font-mono text-[9.5px] font-medium text-done-fg">
                            (contoh, bukan asli)
                          </span>
                        </div>
                        <code className="break-all font-mono text-[11px] font-semibold leading-snug text-text select-none">
                          {EXAMPLE_PLACEHOLDER_TOKEN}
                        </code>
                      </div>

                      <p className="mt-1.5 text-[10.5px] text-faint">
                        Keep your token secure and store it safely.
                      </p>
                    </div>
                  </div>

                  {/* Token Form */}
                  <form onSubmit={startBotPair} className="space-y-2.5">
                    <div className="space-y-1.5">
                      <label htmlFor="bot-token-input" className="block font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                        Tempel HTTP API Token Anda di Sini
                      </label>
                      <div
                        className={`flex items-center gap-1.5 rounded-[12px] border bg-well px-1.5 py-1 transition-colors focus-within:border-accent/65 ${
                          inlineHint && botToken.trim() ? "border-warn/55" : "border-border"
                        }`}
                      >
                        <input
                          id="bot-token-input"
                          ref={tokenInputRef}
                          value={botToken}
                          onChange={(e) => {
                            setBotToken(e.target.value);
                            if (err) setErr("");
                            if (pasteNotice) setPasteNotice("");
                          }}
                          placeholder="123456789:AAH…"
                          className="min-h-9 min-w-0 flex-1 bg-transparent px-2 font-mono text-xs text-text placeholder:text-faint focus:outline-none"
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <button
                          type="button"
                          onClick={() => void pasteTokenFromClipboard()}
                          className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border border-border-strong bg-surface px-2.5 font-mono text-[10.5px] font-semibold text-text transition-colors hover:border-accent/50 hover:text-accent-fg"
                        >
                          <IconClipboard />
                          <span>Tempel</span>
                        </button>
                      </div>

                      {inlineHint && !err && (
                        <p className="font-mono text-[10.5px] leading-snug text-warn-fg">
                          {inlineHint}
                        </p>
                      )}
                      {pasteNotice && !inlineHint && !err && (
                        <p className="font-mono text-[10.5px] leading-snug text-muted">
                          {pasteNotice}
                        </p>
                      )}

                      <p className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
                        <IconLock />
                        <span>Token dienkripsi AES-256-GCM · Tidak pernah ditampilkan ulang</span>
                      </p>
                    </div>

                    <SpecularButton
                      type="submit"
                      disabled={!canSubmitToken}
                      tint={isLight ? "#2563eb" : "#e84b27"}
                      lineColor={isLight ? "#bfdbfe" : "#ffd2c4"}
                      className="min-h-10 w-full text-[13px]"
                    >
                      {busy ? "Memverifikasi token…" : "Hubungkan & Masuk"}
                    </SpecularButton>
                  </form>

                  {/* Collapsible Beginner FAQ */}
                  <div className="rounded-[12px] border border-border bg-well/55">
                    <button
                      type="button"
                      onClick={() => setFaqOpen((v) => !v)}
                      aria-expanded={faqOpen}
                      className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[12px] font-semibold text-muted transition-colors hover:text-text"
                    >
                      <span>Bingung? Klik di sini (FAQ pemula)</span>
                      <IconChevron open={faqOpen} />
                    </button>
                    <AnimatePresence initial={false}>
                      {faqOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-2.5 border-t border-border/70 px-3 py-3 text-[11.5px] leading-relaxed text-muted">
                            <div>
                              <p className="font-semibold text-text">1. Username sudah dipakai orang lain?</p>
                              <p className="mt-0.5">
                                Tambahkan angka atau kata unik di belakangnya, misalnya{" "}
                                <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10.5px] text-text">
                                  airdropsaya2026_bot
                                </code>{" "}
                                atau{" "}
                                <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10.5px] text-text">
                                  budi_airdrop_bot
                                </code>
                                . Wajib diakhiri kata <code className="font-mono text-accent-fg">bot</code>.
                              </p>
                            </div>
                            <div className="border-t border-border/50 pt-2">
                              <p className="font-semibold text-text">2. Token ditolak atau ada spasi?</p>
                              <p className="mt-0.5">
                                Pastikan Anda menyalin <strong className="text-text">seluruh kode token</strong> (angka + tanda{" "}
                                <code className="font-mono text-text">:</code> + huruf/angka panjang), bukan{" "}
                                <code className="font-mono text-text">@username</code> atau link{" "}
                                <code className="font-mono text-text">t.me/...</code>. Spasi atau tanda kutip di ujung otomatis kami bersihkan.
                              </p>
                            </div>
                            <div className="border-t border-border/50 pt-2">
                              <p className="font-semibold text-text">3. Apakah aman memakai Bot Telegram?</p>
                              <p className="mt-0.5">
                                <strong className="text-done-fg">100% aman.</strong> Token Anda disimpan terenkripsi{" "}
                                <strong className="text-text">AES-256-GCM</strong> dan tidak pernah ditampilkan kembali. Kami{" "}
                                <strong className="text-text">tidak meminta</strong> password Telegram, akun Google, seed phrase, ataupun akses wallet Anda.
                              </p>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Waiting Screen for Brand-New Bot Pairing */
            <div className="space-y-3 rounded-[14px] border border-done/35 bg-done/10 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-done/18 text-done-fg">
                    <IconTelegram size={14} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-display text-[15px] font-bold leading-tight text-text">
                      @{pendingBot.botUsername}
                    </p>
                    <p className="font-mono text-[10px] text-faint">
                      Kode pairing: <span className="text-muted">{pendingBot.code}</span>
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-done/40 bg-surface px-2 py-0.5 font-mono text-[9.5px] font-semibold text-done-fg">
                  TERVERIFIKASI
                </span>
              </div>

              <a
                href={pendingBot.deepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary min-h-11 w-full justify-center gap-2 text-[13px] font-bold"
              >
                <IconTelegram size={15} />
                <span>Buka @{pendingBot.botUsername} &amp; Klik START</span>
                <IconExternal />
              </a>
              <p className="flex items-center justify-center gap-2 rounded-[9px] border border-done/25 bg-surface/65 px-3 py-2 font-mono text-[11px] font-medium text-done-fg">
                <span className="dot-live !size-[6px]" />
                <span>Menunggu klik START di @{pendingBot.botUsername}…</span>
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void confirmBotPair()}
                  className="btn-secondary min-h-9 flex-1 text-xs font-semibold text-text hover:border-done/45 hover:text-done-fg"
                >
                  {busy ? "Mengecek Telegram…" : "Saya Sudah Klik START"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingBot(null);
                    setErr("");
                  }}
                  className="btn-secondary min-h-9 px-3 text-xs text-muted hover:text-text"
                >
                  Ganti Token
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PERANGKAT LAIN (MAGIC LINK + 6-DIGIT PAIR CODE) */}
      {tab === "device" && (
        <div className="space-y-3">
          <p className="text-[11.5px] leading-relaxed text-muted">
            Khusus kalau bot lo sudah terhubung di perangkat lain. Pengguna baru cukup pakai tab{" "}
            <button
              type="button"
              onClick={() => {
                setTab("bot");
                setErr("");
              }}
              className="cursor-pointer font-semibold text-accent-fg underline-offset-2 hover:underline"
            >
              Bot Telegram
            </button>
            .
          </p>

          {/* Magic Link */}
          <form onSubmit={requestMagicLink} className="space-y-2 rounded-[12px] border border-border bg-well/70 p-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
              1 · Magic Link Telegram (5 Menit, 1× Pakai)
            </p>
            {!isAuthed && (
              <input
                value={magicBotUser}
                onChange={(e) => setMagicBotUser(e.target.value)}
                placeholder="@username_bot lo"
                className="input-well min-h-9 w-full px-3 font-mono text-xs"
              />
            )}
            <button type="submit" disabled={busy} className="btn-secondary min-h-9 w-full text-xs font-semibold text-text">
              {busy
                ? "Membuat link…"
                : isAuthed
                  ? "Buat Magic Link untuk HP/Laptop Lain"
                  : "Kirim Magic Link ke Bot"}
            </button>
            {magicPreview && (
              <a
                href={magicPreview}
                className="block truncate rounded-lg border border-done/35 bg-done/10 px-2.5 py-1.5 font-mono text-[10.5px] text-done-fg hover:underline"
              >
                Klik tes Magic Link → {magicPreview}
              </a>
            )}
          </form>

          {/* 6-Digit Pairing Code */}
          <div className="space-y-2 rounded-[12px] border border-border bg-well/70 p-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
              2 · Kode Pairing 6 Digit
            </p>
            {isAuthed ? (
              <form onSubmit={approvePairCode} className="flex gap-2">
                <input
                  value={approveCode}
                  onChange={(e) => setApproveCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6 digit dr laptop"
                  className="input-well min-h-9 flex-1 px-3 font-mono text-xs tracking-widest"
                />
                <button
                  type="submit"
                  disabled={busy || approveCode.length !== 6}
                  className="btn-secondary min-h-9 px-3 text-xs font-semibold text-done-fg"
                >
                  Izinkan
                </button>
              </form>
            ) : pairCode ? (
              <div className="rounded-[10px] border border-accent/35 bg-accent/10 p-3 text-center">
                <p className="font-mono text-[24px] font-bold tracking-[0.22em] text-accent-fg">
                  {pairCode.formattedCode}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  Ketik <span className="font-mono text-text">/pair {pairCode.code}</span> di bot HP lo — halaman ini auto-masuk.
                </p>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void generatePairCode()}
                className="btn-secondary min-h-9 w-full text-xs font-semibold text-text"
              >
                Tampilkan Kode Pairing 6 Digit
              </button>
            )}
          </div>
        </div>
      )}

      {/* Reconnect Banner when bot chat is not yet linked to a real Telegram chat */}
      {isAuthed && auth?.workspace?.botSimulated && (
        <div className="space-y-2 rounded-[12px] border border-warn/45 bg-warn/12 p-3 text-xs">
          <p className="font-semibold text-warn-fg">
            Bot @{auth.workspace.botUsername} belum terhubung ke chat Telegram asli
          </p>
          <p className="leading-relaxed text-muted">
            Buka{" "}
            <a
              href={`https://t.me/${auth.workspace.botUsername}`}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-text underline"
            >
              @{auth.workspace.botUsername} ↗
            </a>{" "}
            di Telegram lalu tekan <strong className="text-text">START</strong>, lalu klik tombol di bawah supaya notif &amp; kartu progres langsung masuk ke chat lo.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setErr("");
              setBusy(true);
              try {
                const res = await fetch("/api/auth/bot/reconnect", { method: "POST" });
                const data = await res.json();
                if (!res.ok) {
                  setErr(data?.error || "Belum ketemu chat masuk di bot.");
                  return;
                }
                await finishAuth(`@${auth.workspace?.botUsername} tersambung! Cek pesan Telegram lo`);
              } catch {
                setErr("Gagal mendeteksi chat Telegram.");
              } finally {
                setBusy(false);
              }
            }}
            className="btn-primary min-h-9 w-full text-xs"
          >
            {busy ? "Mengecek Telegram…" : "Deteksi Chat Telegram & Kirim Tes"}
          </button>
        </div>
      )}

      {/* Active Sessions & Logout (when logged in) */}
      {isAuthed && auth && (
        <div className="space-y-2.5 border-t border-border pt-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono uppercase tracking-[0.12em] text-faint">
              Perangkat Aktif ({auth.sessions.length})
            </span>
            {auth.stats && (
              <span className="font-mono text-muted">
                {auth.stats.projects} garapan · {auth.stats.tasks} task
              </span>
            )}
          </div>
          <div className="max-h-28 space-y-1 overflow-y-auto">
            {auth.sessions.map((s) => (
              <div
                key={s.tokenHash}
                className="flex items-center justify-between rounded-lg border border-border bg-well/60 px-2.5 py-1.5 font-mono text-[10.5px]"
              >
                <span className="text-text">
                  {s.deviceLabel}
                  {s.current && <span className="ml-1.5 text-done-fg">• ini</span>}
                </span>
                <span className="text-faint">
                  {s.authMethod} · {formatRelative(s.lastSeenAt)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void logout("one")}
              className="btn-secondary min-h-9 flex-1 text-xs text-muted hover:text-text"
            >
              Keluar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void logout("all")}
              className="btn-secondary min-h-9 px-3 text-xs text-danger-fg hover:border-danger/50 hover:bg-danger/10"
            >
              Putus Semua
            </button>
          </div>
        </div>
      )}
    </BezelCard>
  );
}

export function AuthModal({
  open,
  auth,
  initialTab = "bot",
  onAuthenticated,
  onClose,
}: {
  open: boolean;
  auth: AuthStatePayload | null;
  initialTab?: AuthTab;
  onAuthenticated: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Masuk dengan Bot Telegram"
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="my-auto w-full max-w-[520px]"
          >
            <AuthPanel
              auth={auth}
              initialTab={initialTab}
              onAuthenticated={onAuthenticated}
              onClose={onClose}
            />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
