"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "./ThemeAmbient";
import { SPRING_SNAPPY } from "./MotionPrimitives";
import RubberSegment from "./reactbits/RubberSegment";
import WarmTooltip from "./reactbits/WarmTooltip";
import BrandLogo from "./BrandLogo";
import type { AuthStatePayload } from "./AuthPanel";

export type Tab = "today" | "news" | "oppo" | "settings";

function Icon({ children, size = 16 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

const IconGarapan = () => (
  <Icon>
    <path d="M20 12V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6" />
    <path d="M8.5 12l2 2 3.5-3.5" />
    <path d="M17 17l2 2 4-4" />
  </Icon>
);
const IconBerita = () => (
  <Icon>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M7 8h6" />
    <path d="M7 12h10" />
    <path d="M7 16h10" />
  </Icon>
);
const IconPeluang = () => (
  <Icon>
    <path d="M3 17l6-6 4 4 8-8" />
    <path d="M15 7h6v6" />
  </Icon>
);
const IconSetelan = () => (
  <Icon>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="15" cy="18" r="2" />
  </Icon>
);
const IconRefresh = () => (
  <Icon size={15}>
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 4v5h-5" />
  </Icon>
);
const IconSun = () => (
  <Icon size={13}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </Icon>
);
const IconMoon = () => (
  <Icon size={13}>
    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
  </Icon>
);
const IconSearch = () => (
  <Icon size={14}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Icon>
);

const SUPPORT_EVM_ADDRESS = "0x32125c40CfccAD2C809AD9F83EfccE270647f04E";
const SUPPORT_EVM_SHORT = `${SUPPORT_EVM_ADDRESS.slice(0, 6)}…${SUPPORT_EVM_ADDRESS.slice(-4)}`;
const SUPPORT_NETWORKS = ["ETH", "BSC", "Base", "Arbitrum", "Polygon"] as const;
const SOCIAL_X_URL = "https://x.com/OxbfnoHome";
const SOCIAL_GITHUB_URL = "https://github.com/oxbfnohom";

const IconX = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={14}
    height={14}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className="shrink-0"
  >
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

const IconGitHub = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={15}
    height={15}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className="shrink-0"
  >
    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
  </svg>
);

const IconCopy = () => (
  <Icon size={13}>
    <rect x="9" y="9" width="11" height="11" rx="2.2" />
    <path d="M5 15H4.5A2 2 0 0 1 2.5 13V4.5a2 2 0 0 1 2-2H13a2 2 0 0 1 2 2V5" />
  </Icon>
);
const IconCheck = () => (
  <Icon size={13}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
const IconClose = () => (
  <Icon size={16}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);

const TABS: Array<{ key: Tab; label: string; icon: () => React.JSX.Element }> = [
  { key: "news", label: "Berita", icon: IconBerita },
  { key: "oppo", label: "Peluang", icon: IconPeluang },
  { key: "today", label: "Garapan", icon: IconGarapan },
  { key: "settings", label: "Setelan", icon: IconSetelan },
];

function BrandMark({ size = 46 }: { size?: number }) {
  return <BrandLogo size={size} />;
}

/** Floating hardware rail (desktop) + frosted chrome (mobile) with spring-gliding layoutId indicators. */
export default function Header({
  tab,
  onTab,
  oppoCount,
  refreshing,
  onRefresh,
  statusLine,
  todayPct = 0,
  doneTasks = 0,
  totalTasks = 0,
  streak = 0,
  onOpenCommand,
  auth,
  onOpenAuth,
}: {
  tab: Tab;
  onTab: (t: Tab) => void;
  oppoCount: number;
  refreshing: boolean;
  onRefresh: () => void;
  statusLine: string;
  todayPct?: number;
  doneTasks?: number;
  totalTasks?: number;
  streak?: number;
  onOpenCommand?: () => void;
  auth?: AuthStatePayload | null;
  onOpenAuth?: () => void;
}) {
  const { theme, setTheme, toggleTheme } = useTheme();
  const [supportCopied, setSupportCopied] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!supportOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSupportOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [supportOpen]);

  async function handleCopySupport() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(SUPPORT_EVM_ADDRESS);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = SUPPORT_EVM_ADDRESS;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setSupportCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setSupportCopied(false), 2000);
    }
  }

  const compactStatus = statusLine
    .replace(/\s*project\b/gi, " aktif")
    .replace(/\s*belum kelar\b/gi, " pending")
    .replace(/\s*·\s*\d+\s*hari streak/i, "");

  return (
    <>
      {/* Floating Hardware Rail — Desktop */}
      <aside
        className="floating-rail fixed bottom-3 left-3 top-3 z-40 hidden w-[238px] flex-col overflow-y-auto px-3.5 py-4 md:flex"
        aria-label="Navigasi utama"
      >
        <div className="flex items-center gap-3 px-0.5">
          <BrandMark size={46} />
          <div className="min-w-0">
            <p className="font-impact truncate text-[19px] leading-none text-text">
              Airdrop<span className="text-accent">Tracker</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-mono text-[10px] leading-snug text-faint">
              <span className="dot-live !size-[5.5px]" />
              <span className="min-w-0 truncate">{compactStatus}</span>
            </p>
          </div>
        </div>

        {onOpenCommand && (
          <button
            type="button"
            onClick={onOpenCommand}
            className="mt-4 flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-[11px] border border-border bg-well/75 px-2.5 text-left text-[12px] text-faint transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-text"
          >
            <IconSearch />
            <span className="flex-1 truncate">Cari cepat…</span>
            <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[9.5px] text-muted">
              Ctrl K
            </kbd>
          </button>
        )}

        <p className="mt-5 px-2.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.16em] text-faint">
          Navigasi
        </p>
        <nav className="mt-1.5 flex flex-col gap-1">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => onTab(t.key)}
                className={`relative flex min-h-10 items-center gap-3 rounded-[12px] px-3 text-[13.5px] transition-colors ${
                  active ? "font-semibold text-nav-active-fg" : "font-medium text-muted hover:text-text"
                }`}
                aria-current={active ? "page" : undefined}
              >
                {active && (
                  <motion.span
                    layoutId="rail-active-bg"
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[12px] border border-nav-active-border bg-nav-active-bg shadow-[0_6px_18px_-6px_rgba(0,0,0,0.35)]"
                  />
                )}
                {active && (
                  <motion.span
                    layoutId="rail-active-bar"
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full bg-accent shadow-[0_0_10px_var(--accent-glow)]"
                  />
                )}
                <span className={`relative z-10 transition-colors ${active ? "text-accent" : "text-faint"}`}>
                  {t.icon()}
                </span>
                <span className="relative z-10 flex-1 text-left">{t.label}</span>
                {t.key === "oppo" && oppoCount > 0 && (
                  <span
                    className={`relative z-10 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums ${
                      active
                        ? "bg-white/15 text-nav-active-fg"
                        : "bg-surface-2 text-muted"
                    }`}
                  >
                    {oppoCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2.5 border-t border-border pt-3.5">
          {/* Active Workspace / Public Sign-In Card */}
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className={`group flex w-full cursor-pointer items-center gap-2.5 rounded-[12px] border p-2.5 text-left transition-colors ${
                auth?.authenticated
                  ? "border-border bg-well/80 hover:border-border-strong hover:bg-surface-2"
                  : "border-accent/40 bg-accent/10 hover:border-accent/65 hover:bg-accent/16"
              }`}
              title={auth?.authenticated ? "Kelola workspace & perangkat aktif" : "Masuk dengan Bot Telegram"}
            >
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-[9px] font-mono text-[11px] font-bold ${
                  auth?.authenticated
                    ? auth.workspace?.isAdmin
                      ? "bg-warn/16 text-warn-fg"
                      : auth.workspace?.botUsername
                        ? "bg-done/16 text-done-fg"
                        : "bg-accent/16 text-accent-fg"
                    : "bg-accent text-white"
                }`}
              >
                {auth?.authenticated
                  ? auth.workspace?.isAdmin
                    ? "B"
                    : auth.workspace?.botUsername
                      ? "TG"
                      : "WS"
                  : "TG"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-semibold leading-tight text-text">
                  {auth?.authenticated ? auth.workspace?.label : "Masuk dengan Bot"}
                </p>
                <p className="mt-0.5 truncate font-mono text-[9.5px] text-faint">
                  {auth?.authenticated
                    ? auth.workspace?.isAdmin
                      ? "Workspace Utama"
                      : auth.workspace?.botSimulated
                        ? "Belum sync TG · Klik"
                        : auth.workspace?.botConnected
                          ? `@${auth.workspace.botUsername} · sync TG`
                          : "Tersimpan di server"
                    : "Sat set pakai token TG"}
                </p>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-text">
                ›
              </span>
            </button>
          )}

          {/* Subtle Support / Tip EVM Strip right below bot username */}
          <div className="!mt-1.5 flex items-center justify-between gap-1.5 rounded-[10px] border border-border/60 bg-transparent px-2.5 py-1.5 text-[10.5px] text-faint transition-colors hover:border-border hover:bg-well/55">
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="flex min-w-0 cursor-pointer items-center gap-1 text-left transition-colors hover:text-muted"
              title="Lihat detail wallet & jaringan EVM"
            >
              <span aria-hidden="true" className="text-[11px] leading-none">🙏</span>
              <span className="truncate">Seikhlasnya</span>
            </button>
            <WarmTooltip
              content={
                supportCopied
                  ? "Address EVM tersalin!"
                  : `Salin ${SUPPORT_EVM_ADDRESS} (ETH · BSC · Base · ARB · Polygon)`
              }
              side="top"
            >
              <button
                type="button"
                onClick={handleCopySupport}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                  supportCopied
                    ? "bg-done/14 font-semibold text-done-fg"
                    : "text-faint hover:bg-surface-2 hover:text-text"
                }`}
                aria-label="Salin alamat wallet EVM"
              >
                {supportCopied ? (
                  <>
                    <IconCheck />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <span className="tabular-nums">{SUPPORT_EVM_SHORT}</span>
                    <IconCopy />
                  </>
                )}
              </button>
            </WarmTooltip>
          </div>

          {/* Live Daily Farming Telemetry Card inside Sidebar */}
          {totalTasks > 0 && (
            <button
              type="button"
              onClick={() => onTab("today")}
              className="group block w-full cursor-pointer rounded-[12px] border border-border bg-well/80 p-2.5 text-left transition-colors hover:border-border-strong hover:bg-surface-2"
              title="Buka progress harian Garapan"
            >
              <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                <span className="uppercase tracking-[0.12em] text-faint">Progres hari ini</span>
                <span
                  className={`font-semibold tabular-nums ${
                    todayPct >= 100 ? "text-done-fg" : "text-text"
                  }`}
                >
                  {todayPct}%
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <motion.div
                  className="h-full origin-left rounded-full"
                  style={{
                    background:
                      todayPct >= 100
                        ? "var(--done)"
                        : "linear-gradient(90deg, var(--accent), var(--warn) 60%, var(--done))",
                  }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: Math.min(1, Math.max(0.02, todayPct / 100)) }}
                  transition={SPRING_SNAPPY}
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between font-mono text-[9.5px] text-faint">
                <span>
                  {doneTasks}/{totalTasks} task
                </span>
                <span className={streak > 0 ? "font-semibold text-warn-fg" : ""}>
                  {streak > 0 ? `×${streak}h streak` : "mulai streak"}
                </span>
              </div>
            </button>
          )}

          {/* Elastic rubber-physics segmented theme switch */}
          <RubberSegment
            value={theme}
            onChange={setTheme}
            fullWidth
            ariaLabel="Tema tampilan"
            items={[
              { value: "dark", label: "Malam", icon: <IconMoon /> },
              { value: "light", label: "Siang", icon: <IconSun /> },
            ]}
          />

          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onClick={onRefresh}
            disabled={refreshing}
            className="btn-secondary min-h-9 w-full justify-start px-3 text-xs text-muted hover:text-text"
          >
            <span className={refreshing ? "animate-spin text-accent" : ""}>
              <IconRefresh />
            </span>
            <span className="flex-1 text-left">{refreshing ? "Refreshing…" : "Refresh data"}</span>
          </motion.button>
        </div>
      </aside>

      {/* Top Bar — Mobile */}
      <header className="mobile-chrome sticky top-0 z-40 border-b border-border md:hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandMark size={38} />
            <div className="min-w-0">
              <p className="font-impact truncate text-[18px] leading-tight text-text">
                Airdrop<span className="text-accent">Tracker</span>
              </p>
              <p className="mt-0.5 flex items-center gap-2.5 pl-0.5 font-mono text-[10.5px] leading-none text-faint">
                <span className="dot-live !size-[6px]" />
                <span className="min-w-0 truncate">{statusLine}</span>
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onOpenCommand && (
              <WarmTooltip content="Cari cepat (Ctrl+K)" side="bottom">
                <button
                  type="button"
                  onClick={onOpenCommand}
                  className="btn-secondary min-h-9 px-2.5 text-muted hover:text-text"
                  aria-label="Cari cepat"
                >
                  <IconSearch />
                </button>
              </WarmTooltip>
            )}
            <WarmTooltip content="Dukung seikhlasnya 🙏" side="bottom">
              <button
                type="button"
                onClick={() => setSupportOpen(true)}
                className="btn-secondary min-h-9 px-2 text-sm"
                aria-label="Dukung seikhlasnya"
              >
                <span aria-hidden="true">🙏</span>
              </button>
            </WarmTooltip>
            <WarmTooltip content={theme === "dark" ? "Ganti ke tema Siang" : "Ganti ke tema Malam"} side="bottom">
              <button
                onClick={toggleTheme}
                className="btn-secondary min-h-9 px-2.5 text-muted hover:text-text"
                aria-label="Ganti tema"
              >
                {theme === "dark" ? <IconSun /> : <IconMoon />}
              </button>
            </WarmTooltip>
            <WarmTooltip content="Refresh semua data" side="bottom">
              <button
                onClick={onRefresh}
                disabled={refreshing}
                className="btn-secondary min-h-9 px-2.5 text-muted hover:text-text"
                aria-label="Refresh semua data"
              >
                <span className={refreshing ? "animate-spin text-accent" : ""}>
                  <IconRefresh />
                </span>
              </button>
            </WarmTooltip>
          </div>
        </div>
      </header>

      {/* Bottom Nav — Mobile */}
      <nav
        className="mobile-chrome fixed inset-x-0 bottom-0 z-40 border-t border-border md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Navigasi utama"
      >
        <div className="grid grid-cols-4">
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => onTab(t.key)}
                className={`relative flex min-h-14 flex-col items-center justify-center gap-1 transition-colors ${
                  active ? "text-accent" : "text-faint hover:text-muted"
                }`}
                aria-current={active ? "page" : undefined}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-tab-bar"
                    transition={SPRING_SNAPPY}
                    className="absolute inset-x-5 top-0 h-[2px] rounded-b-full bg-accent shadow-[0_0_8px_var(--accent-glow)]"
                  />
                )}
                {t.icon()}
                <span className="text-[10.5px] font-medium">{t.label}</span>
                {t.key === "oppo" && oppoCount > 0 && (
                  <span className="absolute right-[calc(50%-26px)] top-1.5 rounded-full border border-accent/35 bg-surface px-1.5 py-[1px] font-mono text-[8.5px] font-semibold leading-none text-accent-fg">
                    {oppoCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Support / Tip Modal (Desktop detail + Mobile primary view) */}
      <AnimatePresence>
        {supportOpen && (
          <motion.div
            key="support-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setSupportOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[6px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="support-modal-title"
          >
            <motion.div
              key="support-card"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={SPRING_SNAPPY}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[18px] border border-border-strong bg-surface p-5 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.55)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="support-modal-title" className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">
                    Seikhlasnya aja 🙏
                  </h2>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                    Kalau AirdropTracker ngebantu garapan lo, bisa kirim dukungan ke wallet EVM ini — tinggal salin address-nya.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSupportOpen(false)}
                  className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-border bg-well/70 text-muted transition-colors hover:border-border-strong hover:text-text"
                  aria-label="Tutup"
                >
                  <IconClose />
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-1.5">
                {SUPPORT_NETWORKS.map((net) => (
                  <span
                    key={net}
                    className="rounded-full border border-border bg-well px-2.5 py-0.5 font-mono text-[10px] font-semibold text-muted"
                  >
                    {net}
                  </span>
                ))}
              </div>

              <div className="mt-3 rounded-[12px] border border-border bg-well p-3">
                <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] text-faint">
                  Alamat Wallet EVM
                </p>
                <p className="mt-1.5 select-all break-all font-mono text-[12.5px] font-medium leading-relaxed text-text">
                  {SUPPORT_EVM_ADDRESS}
                </p>
              </div>

              <div className="mt-4 flex gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  transition={SPRING_SNAPPY}
                  onClick={handleCopySupport}
                  className={`flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[11px] border px-4 text-[13px] font-semibold transition-colors ${
                    supportCopied
                      ? "border-done/50 bg-done/16 text-done-fg"
                      : "border-accent/60 bg-accent text-white hover:brightness-110"
                  }`}
                >
                  {supportCopied ? (
                    <>
                      <IconCheck />
                      <span>Address Tersalin</span>
                    </>
                  ) : (
                    <>
                      <IconCopy />
                      <span>Salin Address</span>
                    </>
                  )}
                </motion.button>
              </div>

              <p className="mt-3 text-center font-mono text-[10px] text-faint">
                Pastikan kirim via jaringan EVM · Terima kasih banyak!
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle floating social links (bottom-right) */}
      <div
        className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-3 z-30 flex items-center gap-0.5 rounded-full border border-border bg-surface/85 p-1 shadow-[0_8px_24px_-10px_rgba(0,0,0,0.4)] backdrop-blur-md md:bottom-4 md:right-4"
        aria-label="Social links"
      >
        <WarmTooltip content="X · @OxbfnoHome" side="top">
          <a
            href={SOCIAL_X_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="X @OxbfnoHome"
            className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-text"
          >
            <IconX />
          </a>
        </WarmTooltip>
        <span className="h-3.5 w-px bg-border" aria-hidden="true" />
        <WarmTooltip content="GitHub · oxbfnohom" side="top">
          <a
            href={SOCIAL_GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub oxbfnohom"
            className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-text"
          >
            <IconGitHub />
          </a>
        </WarmTooltip>
      </div>
    </>
  );
}
