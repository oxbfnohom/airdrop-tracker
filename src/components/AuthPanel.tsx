"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import type { PublicWorkspace, SessionInfo } from "@/lib/workspaceAuth";
import { BezelCard, SPRING_SNAPPY } from "./MotionPrimitives";
import { useTheme } from "./ThemeAmbient";
import { useToast } from "./ui/Toast";
import SpecularButton from "./reactbits/SpecularButton";
import BrandLogo from "./BrandLogo";

export interface AuthStatePayload {
  authenticated: boolean;
  workspace: PublicWorkspace | null;
  stats: { projects: number; tasks: number; wallets: number } | null;
  sessions: SessionInfo[];
  localMode: boolean;
}

export type AuthTab = "telegram" | "wallet" | "bot" | "device";

interface PendingLogin {
  nonce: string;
  code: string;
  botUsername: string;
  deepLink: string;
  devSimulatedAvailable: boolean;
}

function IconTelegram({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
      <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
    </svg>
  );
}

export function AuthPanel({
  auth,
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

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [pending, setPending] = useState<PendingLogin | null>(null);
  const [verifiedLabel, setVerifiedLabel] = useState<string | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isAuthed = Boolean(auth?.authenticated);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const finishAuth = useCallback(
    async (label: string) => {
      setVerifiedLabel(label);
      toast(`Terverifikasi sebagai ${label}!`, "done");
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (standalone) {
        closeTimerRef.current = setTimeout(() => {
          void onAuthenticated();
        }, 1450);
        return;
      }
      await onAuthenticated();
      closeTimerRef.current = setTimeout(() => {
        onClose?.();
      }, 1450);
    },
    [onAuthenticated, onClose, standalone, toast],
  );

  // Auto-poll verification every 1.5s while user presses START in Telegram
  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    const t = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch("/api/auth/tg/poll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nonce: pending.nonce }),
        });
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.verified) {
          clearInterval(t);
          setPending(null);
          await finishAuth(data.workspace?.label || "Telegram");
        } else if (!cancelled && data?.expired) {
          clearInterval(t);
          setPending(null);
          setErr(data.error || "Sesi login kedaluwarsa. Coba lagi.");
        }
      } catch {
        /* ignore transient poll error */
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [pending, finishAuth]);

  async function startTelegramLogin() {
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/tg/start", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Gagal memulai login Telegram.");
      }
      setPending(data);
    } catch (e) {
      setErr((e as Error)?.message || "Gagal memulai login Telegram.");
    } finally {
      setBusy(false);
    }
  }

  async function checkNow(simulateStart = false) {
    if (!pending) return;
    setErr("");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/tg/poll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nonce: pending.nonce, simulateStart }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Belum terverifikasi.");
      if (data?.verified) {
        setPending(null);
        await finishAuth(data.workspace?.label || "Telegram");
      } else {
        toast("Belum terdeteksi klik START di Telegram, coba tekan START dulu", "info");
      }
    } catch (e) {
      setErr((e as Error)?.message || "Gagal cek verifikasi.");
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
      toast(scope === "all" ? "Semua sesi perangkat diputus." : "Berhasil keluar.", "info");
      onClose?.();
    } finally {
      setBusy(false);
    }
  }

  // Verified celebration screen -> auto-closes to reveal dashboard
  if (verifiedLabel !== null) {
    return (
      <BezelCard
        tilt={false}
        glow="hero"
        className="w-full max-w-[440px]"
        coreClassName="hero-command-core flex flex-col items-center gap-4 p-6 text-center sm:p-8"
      >
        <motion.div
          initial={{ scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={SPRING_SNAPPY}
          className="grid size-14 place-items-center rounded-full border border-done/50 bg-done/15 text-done-fg shadow-[0_0_28px_-6px_var(--done)]"
          aria-hidden="true"
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </motion.div>

        <div className="space-y-1.5">
          <h2 className="font-impact text-[32px] leading-none text-text">
            terverifikasi
          </h2>
          <p className="font-mono text-[12px] leading-relaxed text-muted">
            akun <span className="font-semibold text-done-fg">{verifiedLabel}</span> udah terhubung ke bot pusat{" "}
            <em className="text-faint">membuka dashboard…</em>
          </p>
        </div>

        <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-surface-2">
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: 1.4, ease: "easeInOut" }}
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
          className="btn-primary min-h-10 cursor-pointer px-5 font-mono text-[12px] font-bold lowercase"
        >
          buka dashboard →
        </button>
      </BezelCard>
    );
  }

  return (
    <BezelCard
      tilt={false}
      glow="hero"
      className="w-full max-w-[440px]"
      coreClassName="hero-command-core space-y-4 p-5 sm:p-6"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo size={42} />
          <div className="min-w-0">
            <h2 className="font-impact text-[26px] leading-none text-text">
              {isAuthed ? "akun aktif" : "konek telegram"}
            </h2>
            <p className="mt-1 font-mono text-[11px] italic text-muted">
              {isAuthed ? auth?.workspace?.label : "tanpa wallet · tanpa bikin bot"}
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

      {err && (
        <div
          role="alert"
          className="rounded-[11px] border border-danger/40 bg-danger/10 px-3 py-2 font-mono text-[11px] leading-relaxed text-danger-fg"
        >
          {err}
        </div>
      )}

      {/* Logged-in Account Summary */}
      {isAuthed ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[10px] border border-border bg-well/75 p-2.5 text-center">
              <p className="font-mono text-[9.5px] uppercase text-faint">Garapan</p>
              <p className="mt-0.5 font-impact text-[22px] leading-none text-text tabular-nums">
                {auth?.stats?.projects ?? 0}
              </p>
            </div>
            <div className="rounded-[10px] border border-border bg-well/75 p-2.5 text-center">
              <p className="font-mono text-[9.5px] uppercase text-faint">Task</p>
              <p className="mt-0.5 font-impact text-[22px] leading-none text-done-fg tabular-nums">
                {auth?.stats?.tasks ?? 0}
              </p>
            </div>
            <div className="rounded-[10px] border border-border bg-well/75 p-2.5 text-center">
              <p className="font-mono text-[9.5px] uppercase text-faint">Wallet</p>
              <p className="mt-0.5 font-impact text-[22px] leading-none text-accent-fg tabular-nums">
                {auth?.stats?.wallets ?? 0}
              </p>
            </div>
          </div>

          {auth?.sessions && auth.sessions.length > 0 && (
            <div className="space-y-1.5 rounded-[12px] border border-border bg-well/65 p-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                Perangkat aktif ({auth.sessions.length})
              </p>
              <ul className="space-y-1 text-[11.5px] text-muted">
                {auth.sessions.slice(0, 4).map((s) => (
                  <li key={s.tokenHash} className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="truncate">{s.deviceLabel}</span>
                    {s.current && (
                      <span className="rounded-full bg-done/15 px-2 py-0.5 text-[9.5px] font-semibold text-done-fg">
                        aktif
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {standalone && (
            <Link
              href="/app"
              className="btn-primary min-h-11 w-full justify-center font-mono text-[12.5px] font-bold lowercase"
            >
              lanjutkan ke dashboard →
            </Link>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void logout("one")}
              className="btn-secondary min-h-9 flex-1 font-mono text-[11.5px] lowercase text-muted hover:text-text"
            >
              keluar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void logout("all")}
              className="btn-secondary min-h-9 flex-1 border-danger/35 font-mono text-[11.5px] lowercase text-danger-fg hover:bg-danger/10"
            >
              putus semua
            </button>
          </div>
        </div>
      ) : !pending ? (
        /* Step 1: One single button to start Telegram verification */
        <div className="space-y-3.5">
          <div className="rounded-[13px] border border-border bg-well/75 p-4">
            <p className="font-mono text-[12px] leading-relaxed text-muted">
              klik tombol di bawah, lalu tekan <strong className="text-text">START</strong> sekali di bot resmi Telegram, akun lo <em className="text-text">langsung terverifikasi</em> dan semua garapan ke-track otomatis di sana
            </p>
          </div>

          <SpecularButton
            type="button"
            disabled={busy}
            onClick={() => void startTelegramLogin()}
            tint={isLight ? "#2563eb" : "#e84b27"}
            lineColor={isLight ? "#bfdbfe" : "#ffd2c4"}
            className="min-h-11 w-full gap-2 font-mono text-[13px] font-bold lowercase"
          >
            <IconTelegram size={16} />
            <span>{busy ? "menyiapkan…" : "masuk dengan telegram"}</span>
          </SpecularButton>

          <p className="text-center font-mono text-[10px] text-faint">
            gratis · tanpa konek wallet · tanpa password
          </p>
        </div>
      ) : (
        /* Step 2: Open central bot & click START — auto-detects & verifies */
        <div className="space-y-3 rounded-[13px] border border-done/35 bg-done/10 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-done/18 text-done-fg">
                <IconTelegram size={14} />
              </span>
              <div className="min-w-0">
                <p className="truncate font-display text-[14.5px] font-bold text-text">
                  @{pending.botUsername}
                </p>
                <p className="font-mono text-[10px] text-faint">kode: {pending.code}</p>
              </div>
            </div>
            <span className="shrink-0 rounded-full border border-done/40 bg-surface px-2 py-0.5 font-mono text-[9.5px] font-semibold text-done-fg">
              1 klik
            </span>
          </div>

          {pending.deepLink && (
            <a
              href={pending.deepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary min-h-11 w-full justify-center gap-2 font-mono text-[12.5px] font-bold lowercase"
            >
              <IconTelegram size={15} />
              <span>buka @{pending.botUsername} &amp; klik start ↗</span>
            </a>
          )}

          <p className="flex items-center justify-center gap-2 rounded-[9px] border border-done/25 bg-surface/70 px-3 py-2 font-mono text-[11px] text-done-fg">
            <span className="dot-live !size-[6px]" />
            <span>menunggu klik START di telegram…</span>
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void checkNow(false)}
              className="btn-secondary min-h-9 flex-1 font-mono text-[11.5px] font-semibold lowercase text-text"
            >
              saya sudah klik start
            </button>
            <button
              type="button"
              onClick={() => {
                setPending(null);
                setErr("");
              }}
              className="btn-secondary min-h-9 px-3 font-mono text-[11.5px] lowercase text-muted hover:text-text"
            >
              batal
            </button>
          </div>

          {pending.devSimulatedAvailable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void checkNow(true)}
              className="w-full cursor-pointer rounded-[9px] border border-dashed border-warn/45 bg-warn/10 py-1.5 font-mono text-[10.5px] font-medium text-warn-fg hover:bg-warn/16"
            >
              simulasi verifikasi (khusus dev lokal)
            </button>
          )}
        </div>
      )}
    </BezelCard>
  );
}

export function AuthModal({
  open,
  auth,
  initialTab = "telegram",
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
          aria-label="Konek Telegram"
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="my-auto w-full max-w-[440px]"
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
