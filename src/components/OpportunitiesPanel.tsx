"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { timeAgo } from "@/lib/format";
import { CATEGORY_BY_KEY, CATEGORY_META, type Category } from "@/lib/types";
import Badge from "./ui/Badge";
import TierBadge from "./ui/TierBadge";
import Skeleton from "./ui/Skeleton";
import { useToast } from "./ui/Toast";
import { BezelCard, MagneticButton, RollingNumber, SPRING_SNAPPY } from "./MotionPrimitives";
import AnimatedList from "./reactbits/AnimatedList";
import RubberSegment from "./reactbits/RubberSegment";
import SourceStack from "./reactbits/SourceStack";
import WarmTooltip from "./reactbits/WarmTooltip";
import PrecisionMeter from "./PrecisionMeter";

interface Source {
  group: string;
  link: string;
  date: string;
}

interface Opportunity {
  ids: number[];
  title: string;
  name: string;
  url: string;
  body: string;
  tier: string;
  tierReason?: string;
  tgReplies?: number;
  reasons: string;
  effort: string;
  questType: string;
  created_at: string;
  funding: string;
  tokenomics: string;
  x_followers: string;
  sources: Source[];
  firstShare: Source | null;
  mentions: number;
}

const TYPE_LABEL: Record<string, string> = Object.fromEntries(
  CATEGORY_META.map((m) => [m.key, m.description]),
);

const TIERS = ["S", "A", "B", "C"] as const;

const TYPE_COLOR: Record<string, string> = Object.fromEntries(
  CATEGORY_META.map((m) => [m.key, m.color]),
);

const TIER_COLOR: Record<string, string> = {
  S: "var(--tier-s)",
  A: "var(--tier-a)",
  B: "var(--tier-b)",
  C: "var(--tier-c)",
};

const TYPE_ORDER = ["testnet", "mainnet", "retro", "quest", "node", "nft", "waitlist", "social", "bot", "other"];
const TIER_RANK: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };
const PAGE_SIZE = 24;

function verifyFundingUrl(name: string): string {
  return `https://x.com/search?q=${encodeURIComponent(`"${name}" funding raised`)}&f=live`;
}

/** Bersihkan URL mentah & spasi berantakan dari deskripsi sinyal grup biar terbaca seperti kartu editorial. */
function cleanOppText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s*[➡️▶️👉⭕➖📌]+\s*/g, " · ")
    .replace(/\r?\n+/g, " · ")
    .replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/^[\s·:-]+|[\s·:-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function safeExternalUrl(raw: string): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

export default function OpportunitiesPanel({
  initialQuery = "",
  onChanged,
  onRequireAuth,
}: {
  initialQuery?: string;
  onChanged?: () => void | Promise<void>;
  onRequireAuth?: () => void;
}) {
  const [items, setItems] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [tier, setTier] = useState<string>("all");
  const [sort, setSort] = useState<"tier" | "baru">("baru");
  const [q, setQ] = useState(initialQuery);
  const [qtype, setQtype] = useState<string>("all");
  const [onlyLowEffort, setOnlyLowEffort] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const toast = useToast();

  useEffect(() => {
    if (initialQuery) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync deep-search query from CommandPalette
      setQ(initialQuery);
      setTier("all");
      setQtype("all");
      setOnlyLowEffort(false);
      setLimit(PAGE_SIZE);
    }
  }, [initialQuery]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/opportunities");
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.opportunities ?? []);
    } catch {
      // keep last good list on transient network failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling client-side, setState memang post-fetch
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function act(o: Opportunity, action: "adopt" | "dismiss") {
    const id = o.ids[0];
    setBusyId(id);
    try {
      const res = await fetch(`/api/opportunities/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401 && data?.authRequired) {
        onRequireAuth?.();
        return;
      }
      if (!res.ok) {
        toast(data?.error || "Gagal memproses peluang.", "danger");
        return;
      }
      setItems((prev) => prev.filter((x) => !x.ids.some((i) => o.ids.includes(i))));
      await Promise.all([load(), Promise.resolve(onChanged?.())]);
      if (action === "adopt") {
        const destKey = (data?.category || o.questType || "other") as Category;
        const destLabel = CATEGORY_BY_KEY[destKey]?.label ?? destKey;
        toast(`${o.name || "Project"} masuk Garapan → ${destLabel}.`, "done");
      } else {
        toast("Dilewati.", "info");
      }
    } finally {
      setBusyId(null);
    }
  }

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of items) m.set(o.tier, (m.get(o.tier) ?? 0) + 1);
    return m;
  }, [items]);

  const typeCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of items) if (o.questType) m.set(o.questType, (m.get(o.questType) ?? 0) + 1);
    return m;
  }, [items]);

  const lowEffortCount = useMemo(
    () => items.filter((o) => o.effort?.toLowerCase() === "low").length,
    [items],
  );

  const ql = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      items
        .filter(
          (o) =>
            (tier === "all" || o.tier === tier) &&
            (qtype === "all" || o.questType === qtype) &&
            (!onlyLowEffort || o.effort?.toLowerCase() === "low") &&
            (!ql || `${o.name} ${o.title} ${o.reasons} ${o.firstShare?.group ?? ""}`.toLowerCase().includes(ql)),
        )
        .sort((a, b) =>
          sort === "baru"
            ? b.created_at.localeCompare(a.created_at)
            : (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9) || b.created_at.localeCompare(a.created_at),
        ),
    [items, tier, qtype, onlyLowEffort, ql, sort],
  );

  const visibleSlice = shown.slice(0, limit);
  const remaining = Math.max(0, shown.length - visibleSlice.length);
  const hasFilters = tier !== "all" || qtype !== "all" || onlyLowEffort || Boolean(ql);

  const typeEntries = useMemo(
    () =>
      TYPE_ORDER.filter((t) => typeCounts.get(t))
        .map((t) => [t, typeCounts.get(t) ?? 0] as const)
        .sort((a, b) => b[1] - a[1]),
    [typeCounts],
  );
  const maxTypeCount = Math.max(1, ...typeEntries.map(([, c]) => c));

  const resetAll = () => {
    setTier("all");
    setQtype("all");
    setOnlyLowEffort(false);
    setQ("");
    setLimit(PAGE_SIZE);
  };

  return (
    <div className="space-y-5">
      {/* Top Alpha Intelligence Strip */}
      <BezelCard
        tilt={false}
        glow="hero"
        coreClassName="hero-command-core flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              setTier("all");
              setLimit(PAGE_SIZE);
            }}
            className={`cursor-pointer rounded-[11px] border px-3 py-2 text-left transition-colors ${
              tier === "all" && !onlyLowEffort
                ? "border-border-strong bg-surface-2/85"
                : "border-border bg-well/75 hover:border-border-strong hover:bg-surface-2"
            }`}
          >
            <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Total Sinyal</p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-text tabular-nums">
              <RollingNumber value={items.length} />
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTier(tier === "S" ? "all" : "S");
              setLimit(PAGE_SIZE);
            }}
            className={`cursor-pointer rounded-[11px] border px-3 py-2 text-left transition-colors ${
              tier === "S"
                ? "border-tier-s/55 bg-tier-s/14"
                : "border-border bg-well/75 hover:border-tier-s/45 hover:bg-surface-2"
            }`}
          >
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-tier-s" />
              Tier S
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-tier-s tabular-nums">
              <RollingNumber value={counts.get("S") ?? 0} />
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setTier(tier === "A" ? "all" : "A");
              setLimit(PAGE_SIZE);
            }}
            className={`cursor-pointer rounded-[11px] border px-3 py-2 text-left transition-colors ${
              tier === "A"
                ? "border-tier-a/55 bg-tier-a/14"
                : "border-border bg-well/75 hover:border-tier-a/45 hover:bg-surface-2"
            }`}
          >
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-tier-a" />
              Tier A
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-warn-fg tabular-nums">
              <RollingNumber value={counts.get("A") ?? 0} />
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyLowEffort((v) => !v);
              setLimit(PAGE_SIZE);
            }}
            className={`cursor-pointer rounded-[11px] border px-3 py-2 text-left transition-colors ${
              onlyLowEffort
                ? "border-done/55 bg-done/14"
                : "border-border bg-well/75 hover:border-done/45 hover:bg-surface-2"
            }`}
          >
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-done" />
              Low Effort
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-done-fg tabular-nums">
              <RollingNumber value={lowEffortCount} />
            </p>
          </button>
        </div>

        <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
          <RubberSegment
            value={sort}
            onChange={setSort}
            ariaLabel="Urutkan peluang"
            items={[
              { value: "tier", label: "Tier dulu", title: "Tier S dulu, terbaru dalem tiap tier" },
              { value: "baru", label: "Terbaru", title: "Yang paling baru dibagikan dulu" },
            ]}
          />
          <p className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
            <span className="dot-live !size-[5px]" />
            saringan grup finder
          </p>
        </div>
      </BezelCard>

      {/* Signature 2-Column Alpha Discovery Desk */}
      <div className="grid gap-5 lg:grid-cols-[1fr_296px]">
        {/* Left Main Stream */}
        <div className="min-w-0 space-y-3.5">
          {/* Compact Filter Control Bar */}
          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap gap-1 rounded-[13px] border border-border bg-surface p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => {
                    setTier("all");
                    setLimit(PAGE_SIZE);
                  }}
                  className={`relative cursor-pointer rounded-[9px] px-3 py-1 text-[12px] font-medium transition-colors ${
                    tier === "all" ? "text-nav-active-fg" : "text-muted hover:text-text"
                  }`}
                >
                  {tier === "all" && (
                    <motion.span
                      layoutId="opp-tier-pill"
                      transition={SPRING_SNAPPY}
                      className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">
                    Semua{" "}
                    <span className={`font-mono text-[10.5px] ${tier === "all" ? "opacity-75" : "text-faint"}`}>
                      {items.length}
                    </span>
                  </span>
                </button>
                {TIERS.filter((t) => counts.get(t)).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTier(t);
                      setLimit(PAGE_SIZE);
                    }}
                    className={`relative cursor-pointer rounded-[9px] px-3 py-1 text-[12px] font-medium transition-colors ${
                      tier === t ? "text-nav-active-fg" : "text-muted hover:text-text"
                    }`}
                  >
                    {tier === t && (
                      <motion.span
                        layoutId="opp-tier-pill"
                        transition={SPRING_SNAPPY}
                        className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                      />
                    )}
                    <span className="relative z-10">
                      Tier {t}{" "}
                      <span className={`font-mono text-[10.5px] ${tier === t ? "opacity-75" : "text-faint"}`}>
                        {counts.get(t)}
                      </span>
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setOnlyLowEffort((v) => !v);
                  setLimit(PAGE_SIZE);
                }}
                className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[11px] border px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                  onlyLowEffort
                    ? "border-done/50 bg-done/15 text-done-fg"
                    : "border-border bg-surface text-muted hover:border-border-strong hover:text-text"
                }`}
              >
                <svg width={12} height={12} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="text-warn">
                  <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" />
                </svg>
                <span>Low effort ({lowEffortCount})</span>
              </button>

              <div className="relative ml-auto min-w-[180px] flex-1 sm:max-w-[240px]">
                <input
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setLimit(PAGE_SIZE);
                  }}
                  placeholder="Cari peluang atau grup…"
                  className="input-well min-h-10 w-full px-3.5 pr-8 text-[13px]"
                />
                {q && (
                  <button
                    type="button"
                    onClick={() => setQ("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer font-mono text-xs text-faint hover:text-text"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Mobile quick quest-type filter strip (Desktop uses right rail PrecisionMeters) */}
          {typeEntries.length > 0 && (
            <div className="flex flex-wrap gap-1.5 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setQtype("all");
                  setLimit(PAGE_SIZE);
                }}
                className={`rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                  qtype === "all"
                    ? "border-accent/50 bg-accent/14 text-accent-fg"
                    : "border-border bg-surface text-muted"
                }`}
              >
                Semua jenis
              </button>
              {typeEntries.map(([t, c]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setQtype(qtype === t ? "all" : t);
                    setLimit(PAGE_SIZE);
                  }}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                    qtype === t
                      ? "border-accent/50 bg-accent/14 text-accent-fg"
                      : "border-border bg-surface text-muted"
                  }`}
                >
                  {CATEGORY_BY_KEY[t as Category]?.label ?? t} ({c})
                </button>
              ))}
            </div>
          )}

          {/* Active filter breadcrumb strip */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-[11px] text-faint">
                Ketemu <strong className="text-text">{shown.length}</strong> dari {items.length} peluang
              </span>
              {qtype !== "all" && (
                <button
                  type="button"
                  onClick={() => setQtype("all")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-accent/40 bg-accent/12 px-2.5 py-0.5 font-mono text-[10.5px] text-accent-fg hover:bg-accent/20"
                >
                  jenis: {CATEGORY_BY_KEY[qtype as Category]?.label ?? qtype} ✕
                </button>
              )}
              {onlyLowEffort && (
                <button
                  type="button"
                  onClick={() => setOnlyLowEffort(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-done/40 bg-done/12 px-2.5 py-0.5 font-mono text-[10.5px] text-done-fg hover:bg-done/20"
                >
                  low effort ✕
                </button>
              )}
              <button
                type="button"
                onClick={resetAll}
                className="cursor-pointer font-mono text-[10.5px] text-muted underline-offset-2 hover:text-text hover:underline"
              >
                Reset filter
              </button>
            </div>
          )}

          {/* Main Opportunities Feed */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-32 w-full rounded-2xl" />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <BezelCard tilt={false} coreClassName="py-12 text-center text-sm text-faint">
              {hasFilters
                ? "Gak ada peluang yang cocok di filter ini."
                : items.length === 0
                  ? "Kosong. Belum ada sinyal baru dari sumber otomatis 3 grup."
                  : "Semua di filter ini udah lo putusin."}
            </BezelCard>
          ) : (
            <div className="space-y-3">
              <AnimatedList
                items={visibleSlice}
                getKey={(o) => o.ids[0]}
                showGradients={false}
                gapClassName="space-y-3"
                renderItem={(o, idx) => {
                  const id = o.ids[0];
                  const isS = o.tier === "S";
                  const railColor = TIER_COLOR[o.tier] ?? "var(--border-strong)";
                  const cleanTitle = cleanOppText(o.title);
                  const displayName = o.name || cleanTitle.slice(0, 56) || "Peluang Baru";
                  const showSub = Boolean(o.name && cleanTitle && cleanTitle.toLowerCase() !== o.name.toLowerCase());
                  const extUrl = safeExternalUrl(o.url);
                  const effortLow = o.effort?.toLowerCase() === "low";
                  const effortMed = o.effort?.toLowerCase() === "medium";

                  return (
                    <BezelCard
                      layout
                      tilt={false}
                      delay={Math.min(idx * 0.02, 0.14)}
                      variant={isS ? "tier-s" : "default"}
                      glow={isS ? "tier-s" : false}
                      coreClassName="relative overflow-hidden p-4 pl-5 sm:p-5 sm:pl-6"
                    >
                      {/* Semantic luminous left tier status rail for EVERY tier */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute bottom-4 left-0 top-4 w-[3px] rounded-r-full"
                        style={{
                          backgroundColor: railColor,
                          boxShadow:
                            o.tier === "S"
                              ? `0 0 12px color-mix(in srgb, ${railColor} 78%, transparent)`
                              : o.tier === "A"
                                ? `0 0 10px color-mix(in srgb, ${railColor} 64%, transparent)`
                                : o.tier === "B"
                                  ? `0 0 9px color-mix(in srgb, ${railColor} 52%, transparent)`
                                  : `0 0 7px color-mix(in srgb, ${railColor} 38%, transparent)`,
                        }}
                      />

                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1 space-y-2">
                          {/* Row 1: Shimmering TierBadge + Quest Type + Effort + Group Comments + Time */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <WarmTooltip content={o.tierReason || "Tier gabungan: funding, X, & komentar 3 grup Telegram"}>
                              <TierBadge tier={o.tier} size="sm" />
                            </WarmTooltip>

                            {o.questType && (
                              <WarmTooltip content={TYPE_LABEL[o.questType] ?? "Jenis garapan"}>
                                <span
                                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em]"
                                  style={{ color: TYPE_COLOR[o.questType] ?? "var(--tier-c)" }}
                                >
                                  <span
                                    className="size-1.5 rounded-full"
                                    style={{ background: TYPE_COLOR[o.questType] ?? "var(--tier-c)" }}
                                  />
                                  {CATEGORY_BY_KEY[o.questType as Category]?.label ?? o.questType}
                                </span>
                              </WarmTooltip>
                            )}

                            {o.effort && (
                              <span
                                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                                  effortLow
                                    ? "border-done/30 bg-done/10 text-done-fg"
                                    : effortMed
                                      ? "border-warn/30 bg-warn/10 text-warn-fg"
                                      : "border-border bg-well text-muted"
                                }`}
                              >
                                effort: {o.effort}
                              </span>
                            )}

                            {o.mentions > 1 && (
                              <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-accent-fg">
                                ×{o.mentions} post
                              </span>
                            )}

                            {typeof o.tgReplies === "number" && o.tgReplies >= 10 && (
                              <WarmTooltip content={`Total ${o.tgReplies.toLocaleString("id-ID")} komentar/balasan di 3 grup Telegram`}>
                                <span className="rounded-full border border-border bg-well px-2 py-0.5 font-mono text-[9.5px] font-semibold text-muted">
                                  💬 {o.tgReplies.toLocaleString("id-ID")} komen
                                </span>
                              </WarmTooltip>
                            )}

                            <WarmTooltip content={`Masuk: ${o.created_at}`}>
                              <span className="ml-auto shrink-0 font-mono text-[10px] text-faint">
                                {timeAgo(o.created_at + "Z")}
                              </span>
                            </WarmTooltip>
                          </div>

                          {/* Row 2: Project Heading + Clean Editorial Summary */}
                          <div>
                            {extUrl ? (
                              <a
                                href={extUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="group/optitle inline-flex max-w-full items-center gap-1.5 font-display text-[18px] font-extrabold leading-snug tracking-[-0.028em] text-text transition-colors hover:text-accent-fg"
                              >
                                <span className="truncate">{displayName}</span>
                                <span className="shrink-0 font-mono text-[11px] text-faint opacity-60 transition-transform group-hover/optitle:translate-x-0.5 group-hover/optitle:-translate-y-0.5 group-hover/optitle:text-accent group-hover/optitle:opacity-100">
                                  ↗
                                </span>
                              </a>
                            ) : (
                              <p className="truncate font-display text-[18px] font-extrabold leading-snug tracking-[-0.028em] text-text">
                                {displayName}
                              </p>
                            )}

                            {showSub && (
                              <p className="mt-1 line-clamp-2 break-words text-[12.5px] leading-relaxed text-muted">
                                {cleanTitle}
                              </p>
                            )}
                          </div>

                          {/* Row 3: Funding / Tokenomics / X Signals */}
                          {(o.funding || o.tokenomics || o.x_followers) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {o.funding && (
                                <WarmTooltip content="Klaim funding dari sinyal grup — verifikasi sendiri lewat tombol cek di X">
                                  <span>
                                    <Badge tone="accent">{o.funding}</Badge>
                                  </span>
                                </WarmTooltip>
                              )}
                              {o.funding && (
                                <a
                                  href={verifyFundingUrl(o.name || cleanTitle.slice(0, 40))}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded-md border border-accent/30 bg-accent/8 px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent-fg transition-colors hover:bg-accent/18"
                                >
                                  cek X ⌕
                                </a>
                              )}
                              {o.tokenomics && <Badge title="Tokenomics">{o.tokenomics}</Badge>}
                              {o.x_followers && <Badge title="Follower X">{o.x_followers}</Badge>}
                            </div>
                          )}

                          {/* Row 4: AI / Heuristic Analysis Reason */}
                          {o.reasons && (
                            <p className="rounded-[10px] border border-border/80 bg-well/65 px-3 py-2 text-[11.5px] leading-relaxed text-muted">
                              {o.reasons}
                            </p>
                          )}

                          {/* Row 5: Origin Telegram Source + Expandable SourceStack */}
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {o.firstShare && (
                              <WarmTooltip content={`Share pertama oleh ${o.firstShare.group} — buka di Telegram`}>
                                <a
                                  href={o.firstShare.link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-accent/35 bg-accent/10 px-2.5 py-1 font-mono text-[10.5px] text-accent-fg transition-colors hover:bg-accent/18"
                                >
                                  <svg width={10} height={10} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
                                    <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8Z" />
                                  </svg>
                                  <span className="shrink-0 opacity-80">pertama:</span>
                                  <span className="truncate font-semibold">{o.firstShare.group}</span>
                                  <span className="shrink-0">↗</span>
                                </a>
                              </WarmTooltip>
                            )}
                            {o.sources.length > 1 && <SourceStack sources={o.sources.slice(1)} label="grup lain" />}
                          </div>
                        </div>

                        {/* Right Action Dock */}
                        <div className="flex shrink-0 flex-row items-center gap-2 sm:w-[112px] sm:flex-col sm:items-stretch">
                          <MagneticButton
                            onClick={() => act(o, "adopt")}
                            disabled={busyId === id}
                            className="min-h-9 flex-1 px-4 py-1.5 text-[12.5px] font-bold sm:flex-none"
                          >
                            {busyId === id ? "…" : "⚡ Garap"}
                          </MagneticButton>
                          {extUrl && (
                            <div className="flex gap-1.5">
                              <a
                                href={extUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-secondary min-h-9 flex-1 px-2.5 py-1.5 text-[11.5px] text-muted hover:text-accent-fg"
                                title="Intip situs garapan dulu sebelum Garap"
                              >
                                <span>Situs</span>
                                <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M7 17 17 7M9 7h8v8" />
                                </svg>
                              </a>
                              <WarmTooltip content="Salin link situs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(extUrl);
                                    toast(`Link ${displayName} ke-copy.`, "done");
                                  }}
                                  className="btn-secondary min-h-9 px-2 text-faint hover:text-text"
                                  aria-label={`Salin link ${displayName}`}
                                >
                                  <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect x="9" y="9" width="13" height="13" rx="2" />
                                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                  </svg>
                                </button>
                              </WarmTooltip>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => act(o, "dismiss")}
                            disabled={busyId === id}
                            className="btn-secondary min-h-9 px-3 py-1.5 text-[12px] text-faint hover:text-text"
                          >
                            Skip
                          </button>
                        </div>
                      </div>
                    </BezelCard>
                  );
                }}
              />

              {/* Load More Pagination */}
              {remaining > 0 && (
                <button
                  type="button"
                  onClick={() => setLimit((n) => n + PAGE_SIZE)}
                  className="btn-secondary min-h-10 w-full font-mono text-xs font-semibold text-muted hover:text-text"
                >
                  Tampilkan {Math.min(PAGE_SIZE, remaining)} peluang lagi (sisa {remaining}) ↓
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Sticky Alpha Distribution Rail (Desktop) */}
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            {/* Quest Type Breakdown with Clickable PrecisionMeters */}
            {typeEntries.length > 0 && (
              <BezelCard tilt={false} delay={0.08} coreClassName="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                    Distribusi Jenis
                  </h2>
                  {qtype !== "all" && (
                    <button
                      type="button"
                      onClick={() => setQtype("all")}
                      className="cursor-pointer font-mono text-[10px] text-accent hover:underline"
                    >
                      semua
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {typeEntries.map(([t, c]) => {
                    const active = qtype === t;
                    const pct = Math.max(8, Math.round((c / maxTypeCount) * 100));
                    return (
                      <WarmTooltip key={t} content={TYPE_LABEL[t] ?? "Jenis garapan"} className="w-full">
                        <button
                          type="button"
                          onClick={() => {
                            setQtype(active ? "all" : t);
                            setLimit(PAGE_SIZE);
                          }}
                          className={`block w-full cursor-pointer rounded-[11px] border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? "border-accent/50 bg-accent/10"
                              : "border-transparent bg-well/65 hover:border-border-strong hover:bg-surface-2"
                          }`}
                        >
                          <PrecisionMeter
                            compact
                            label={CATEGORY_BY_KEY[t as Category]?.label ?? t}
                            valueLabel={String(c)}
                            pct={pct}
                            color={active ? "var(--accent)" : TYPE_COLOR[t] ?? "var(--accent)"}
                          />
                        </button>
                      </WarmTooltip>
                    );
                  })}
                </div>
              </BezelCard>
            )}

            {/* Tier Map & Quick Workflow Note */}
            {items.length > 0 && (
              <BezelCard tilt={false} delay={0.14} coreClassName="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                    Peta Tier
                  </h2>
                  {tier !== "all" && (
                    <button
                      type="button"
                      onClick={() => setTier("all")}
                      className="cursor-pointer font-mono text-[10px] text-accent hover:underline"
                    >
                      semua
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {TIERS.filter((t) => counts.get(t)).map((t) => {
                    const c = counts.get(t) ?? 0;
                    const active = tier === t;
                    const pct = Math.max(6, Math.round((c / Math.max(1, items.length)) * 100));
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTier(active ? "all" : t);
                          setLimit(PAGE_SIZE);
                        }}
                        className={`block w-full cursor-pointer rounded-[11px] border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? "border-accent/50 bg-accent/10"
                            : "border-transparent bg-well/65 hover:border-border-strong hover:bg-surface-2"
                        }`}
                      >
                        <PrecisionMeter
                          compact
                          label={`Tier ${t}`}
                          valueLabel={`${c} (${pct}%)`}
                          pct={pct}
                          color={TIER_COLOR[t]}
                        />
                      </button>
                    );
                  })}
                </div>

                <p className="border-t border-border pt-2.5 text-[11px] leading-relaxed text-faint">
                  Klik <span className="font-semibold text-done-fg">Garap</span> buat langsung pindahin ke Garapan &amp; auto-riset. Klik <span className="font-semibold text-text">Situs ↗</span> buat ngintip dulu.
                </p>
              </BezelCard>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
