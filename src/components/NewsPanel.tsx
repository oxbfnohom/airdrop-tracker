"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { timeAgo } from "@/lib/format";
import Badge from "./ui/Badge";
import Skeleton from "./ui/Skeleton";
import { useToast } from "./ui/Toast";
import { BezelCard, RollingNumber, SPRING_SNAPPY } from "./MotionPrimitives";
import { useTheme } from "./ThemeAmbient";
import AnimatedList from "./reactbits/AnimatedList";
import RubberSegment from "./reactbits/RubberSegment";
import SpecularButton from "./reactbits/SpecularButton";
import ShinyText from "./reactbits/ShinyText";
import WarmTooltip from "./reactbits/WarmTooltip";
import PrecisionMeter from "./PrecisionMeter";

interface NewsSourceRef {
  group: string;
  username?: string;
  link: string;
  date?: string;
}

interface NewsItem {
  id: number;
  project_id: number | null;
  project_name: string | null;
  source: string;
  sources?: NewsSourceRef[];
  title: string;
  body?: string;
  url: string;
  action_url?: string;
  category: string;
  important: number;
  reactions?: number;
  replies?: number;
  day: string;
  created_at: string;
}

const CAT_TONE: Record<string, "warn" | "danger" | "accent" | "done" | "neutral"> = {
  tge: "warn",
  snapshot: "danger",
  mainnet: "accent",
  listing: "done",
  claim: "done",
  deadline: "warn",
  tokenomics: "accent",
  funding: "accent",
  waitlist: "accent",
  testnet: "accent",
  other: "neutral",
};

const CAT_RAIL: Record<string, string> = {
  tge: "var(--warn)",
  snapshot: "var(--danger)",
  mainnet: "var(--accent)",
  listing: "var(--done)",
  claim: "var(--done)",
  deadline: "var(--warn)",
  tokenomics: "var(--accent)",
  funding: "var(--accent)",
  waitlist: "var(--cat-waitlist)",
  testnet: "var(--tier-b)",
  other: "var(--border-strong)",
};

const ACTIONABLE_CATS = new Set(["tge", "snapshot", "claim", "deadline", "listing"]);

function cleanSourceName(src: string): { kind: "TG" | "RSS"; name: string } {
  if (src.startsWith("tg:")) {
    return { kind: "TG", name: src.replace(/^tg:/, "").trim() || "Telegram" };
  }
  const clean = src.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "").trim();
  return { kind: "RSS", name: clean || "Feed" };
}

function parseDayMs(s: string): number {
  const d = new Date(s.includes("T") ? s : s.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function timeBucket(dayStr: string, nowMs: number): "Hari ini" | "7 hari terakhir" | "Bulan ini" | "Arsip sebelumnya" {
  const t = parseDayMs(dayStr);
  if (!t) return "Arsip sebelumnya";
  const diffDays = (nowMs - t) / 86_400_000;
  if (diffDays < 1) return "Hari ini";
  if (diffDays < 7) return "7 hari terakhir";
  if (diffDays < 31) return "Bulan ini";
  return "Arsip sebelumnya";
}

function stripUrls(s: string): string {
  return s.replace(/https?:\/\/\S+/g, "").replace(/[ \t]+/g, " ").trim();
}

/** Pisahkan pesan Telegram asli menjadi headline tegas + isi pembahasan utuh (tanpa menghilangkan info penting). */
function parseEditorial(rawTitle: string, rawBody?: string): { headline: string; fullBody: string } {
  const cleanTitle = stripUrls(rawTitle).replace(/[ \t]+/g, " ").trim();
  const body = (rawBody ?? "").trim();
  if (!body) {
    return { headline: cleanTitle || "Info grup Telegram", fullBody: "" };
  }
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trimEnd());
  const firstIdx = lines.findIndex((l) => l.trim().length > 0);
  const firstRaw = firstIdx >= 0 ? lines[firstIdx].trim() : "";
  const firstClean = stripUrls(firstRaw);
  const headline =
    cleanTitle || (firstClean.length > 130 ? `${firstClean.slice(0, 127)}…` : firstClean) || "Info grup Telegram";

  // Hilangkan baris pertama saja jika identik dengan headline agar tidak dobel, sisanya tampilkan apa adanya
  const restLines = firstIdx >= 0 ? lines.slice(firstIdx + 1) : lines;
  const fullBody = restLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();

  return {
    headline,
    fullBody: fullBody || (firstRaw !== headline ? firstRaw : ""),
  };
}

function NewsCard({ item, showProject = true }: { item: NewsItem; showProject?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { headline, fullBody } = useMemo(() => parseEditorial(item.title, item.body), [item.title, item.body]);
  const fallbackSrc = useMemo(() => cleanSourceName(item.source), [item.source]);
  const groupSources = useMemo<NewsSourceRef[]>(() => {
    if (item.sources && item.sources.length > 0) return item.sources;
    return [{ group: fallbackSrc.name, link: item.url }];
  }, [item.sources, fallbackSrc.name, item.url]);
  const isCritical = ACTIONABLE_CATS.has(item.category);
  const isImportant = item.important === 1 || isCritical;
  const railColor = isCritical
    ? CAT_RAIL[item.category] ?? "var(--warn)"
    : item.important === 1
      ? "var(--warn)"
      : CAT_RAIL[item.category] ?? "var(--border-strong)";

  const hasLongBody = fullBody.length > 160 || fullBody.split("\n").length > 3;

  return (
    <BezelCard
      tilt={false}
      variant={isCritical ? "tier-s" : "default"}
      glow={isCritical ? "tier-s" : false}
      coreClassName="relative overflow-hidden p-4 pl-5"
    >
      {/* Semantic left status rail */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-3.5 left-0 top-3.5 w-[2.5px] rounded-r-full"
        style={{
          backgroundColor: railColor,
          boxShadow: isImportant ? `0 0 10px color-mix(in srgb, ${railColor} 55%, transparent)` : undefined,
        }}
      />

      {/* Top meta row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone={CAT_TONE[item.category] ?? "neutral"}>
            {isCritical ? (
              <ShinyText
                color={item.category === "claim" || item.category === "listing" ? "var(--done-fg)" : "var(--warn-fg)"}
                shineColor={item.category === "claim" || item.category === "listing" ? "var(--shiny-done)" : "var(--shiny-warn)"}
                speedSec={3.6}
              >
                {item.category}
              </ShinyText>
            ) : (
              item.category
            )}
          </Badge>

          {showProject && item.project_name && (
            item.project_id ? (
              <WarmTooltip content={`Buka detail ${item.project_name}`}>
                <a
                  href={`/project?id=${item.project_id}`}
                  className="max-w-[190px] truncate rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-text transition-colors hover:border-accent/50 hover:text-accent-fg"
                >
                  {item.project_name}
                </a>
              </WarmTooltip>
            ) : (
              <span className="max-w-[190px] truncate rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-muted">
                {item.project_name}
              </span>
            )
          )}

          {item.important === 1 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-warn/35 bg-warn/12 px-2 py-0.5 font-mono text-[9.5px] font-semibold text-warn-fg">
              ★ penting
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-faint">
          {Boolean(item.replies) && (
            <span title="Komentar di grup Telegram">💬 {item.replies}</span>
          )}
          {Boolean(item.reactions) && (
            <span title="Reaksi di grup Telegram">🔥 {item.reactions}</span>
          )}
          <WarmTooltip content={`Waktu: ${item.day}`}>
            <span>{timeAgo(item.day)}</span>
          </WarmTooltip>
        </div>
      </div>

      {/* Headline linking to original Telegram post */}
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className="group/hl mt-2 flex items-start justify-between gap-2 font-display text-[15px] font-bold leading-snug tracking-[-0.02em] text-text transition-colors hover:text-accent-fg"
      >
        <span className="min-w-0 flex-1 break-words">{headline}</span>
        <span className="mt-0.5 shrink-0 font-mono text-[11px] text-faint transition-transform group-hover/hl:translate-x-0.5 group-hover/hl:-translate-y-0.5 group-hover/hl:text-accent">
          ↗
        </span>
      </a>

      {/* Original Telegram group discussion body */}
      {fullBody && (
        <div className="mt-1.5">
          <p
            className={`whitespace-pre-line break-words font-mono text-[11.5px] leading-relaxed text-muted ${
              expanded ? "" : "line-clamp-3"
            }`}
          >
            {fullBody}
          </p>
          {hasLongBody && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 cursor-pointer font-mono text-[10.5px] font-medium text-accent hover:underline"
            >
              {expanded ? "ringkas ↑" : "baca pembahasan penuh ↓"}
            </button>
          )}
        </div>
      )}

      {/* Clickable Telegram Group Source Pills + Project Action Link */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2 font-mono text-[10px]">
        <span className="text-[9.5px] uppercase tracking-wider text-faint">sumber:</span>
        {groupSources.map((s) => (
          <a
            key={`${s.group}-${s.link}`}
            href={s.link}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-well px-2 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-accent/50 hover:text-accent-fg"
            title={`Buka pembahasan asli di ${s.group}`}
          >
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            <span>{s.group}</span>
            <span className="text-faint">↗</span>
          </a>
        ))}
        {item.action_url && item.action_url !== item.url && (
          <a
            href={item.action_url}
            target="_blank"
            rel="noreferrer"
            className="ml-auto inline-flex items-center gap-1 rounded-full border border-done/35 bg-done/10 px-2 py-0.5 text-[10px] font-semibold text-done-fg transition-colors hover:border-done/60"
          >
            <span>link garapan</span>
            <span>↗</span>
          </a>
        )}
      </div>
    </BezelCard>
  );
}

export default function NewsPanel({
  isAdmin = false,
  isAuthed = false,
}: {
  isAdmin?: boolean;
  isAuthed?: boolean;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [scope, setScope] = useState<"public" | "mine">("public");
  const [items, setItems] = useState<NewsItem[]>([]);
  const [nowMs, setNowMs] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<"timeline" | "project">("timeline");
  const [cat, setCat] = useState<string>("all");
  const [projFilter, setProjFilter] = useState<string>("all");
  const [srcFilter, setSrcFilter] = useState<string>("all");
  const [onlyImportant, setOnlyImportant] = useState(false);
  const [q, setQ] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/news?scope=${scope}`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items ?? []);
      setNowMs(Date.now());
    } catch {
      // keep last good list on transient network error
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling client-side, setState memang post-fetch
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function pollNow() {
    setBusy(true);
    try {
      const res = await fetch("/api/cron/news", { method: "POST" });
      const r = await res.json().catch(() => null);
      if (!res.ok) {
        toast(r?.error || "Gagal scan berita.", "danger");
        return;
      }
      await load();
      const n = r?.inserted ?? 0;
      toast(n > 0 ? `${n} berita baru masuk.` : "Belum ada berita baru.", n > 0 ? "done" : "info");
    } catch {
      toast("Gagal terhubung saat scan berita.", "danger");
    } finally {
      setBusy(false);
    }
  }

  // Sort chronologically newest-first
  const sortedItems = useMemo(
    () => [...items].sort((a, b) => parseDayMs(b.day) - parseDayMs(a.day) || b.id - a.id),
    [items],
  );

  const importantCount = useMemo(
    () => sortedItems.filter((n) => n.important === 1 || ACTIONABLE_CATS.has(n.category)).length,
    [sortedItems],
  );

  const actionableCount = useMemo(
    () => sortedItems.filter((n) => ACTIONABLE_CATS.has(n.category)).length,
    [sortedItems],
  );

  const cats = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of sortedItems) m.set(n.category, (m.get(n.category) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => {
      const aAct = ACTIONABLE_CATS.has(a[0]) ? 1 : 0;
      const bAct = ACTIONABLE_CATS.has(b[0]) ? 1 : 0;
      if (aAct !== bAct) return bAct - aAct;
      return b[1] - a[1];
    });
  }, [sortedItems]);

  const projectStats = useMemo(() => {
    const m = new Map<string, { count: number; important: number; projectId: number | null; latestMs: number }>();
    for (const n of sortedItems) {
      const key = n.project_name ?? "Lainnya";
      const cur = m.get(key) ?? { count: 0, important: 0, projectId: n.project_id, latestMs: 0 };
      cur.count += 1;
      if (n.important === 1 || ACTIONABLE_CATS.has(n.category)) cur.important += 1;
      cur.latestMs = Math.max(cur.latestMs, parseDayMs(n.day));
      m.set(key, cur);
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [sortedItems]);

  const sourceStats = useMemo(() => {
    const m = new Map<string, { kind: "TG" | "RSS"; count: number }>();
    for (const n of sortedItems) {
      if (n.sources && n.sources.length > 0) {
        for (const s of n.sources) {
          const cur = m.get(s.group) ?? { kind: "TG", count: 0 };
          cur.count += 1;
          m.set(s.group, cur);
        }
      } else {
        const parsed = cleanSourceName(n.source);
        const cur = m.get(parsed.name) ?? { kind: parsed.kind, count: 0 };
        cur.count += 1;
        m.set(parsed.name, cur);
      }
    }
    return [...m.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [sortedItems]);

  // Top 3 Spotlight signals — deduplikasi judul yang sama antar grup biar 3 sorotan selalu unik
  const spotlight = useMemo(() => {
    const ranked = sortedItems
      .filter((n) => n.important === 1 || ACTIONABLE_CATS.has(n.category))
      .sort((a, b) => {
        const aPrio = ACTIONABLE_CATS.has(a.category) ? 2 : 1;
        const bPrio = ACTIONABLE_CATS.has(b.category) ? 2 : 1;
        if (aPrio !== bPrio) return bPrio - aPrio;
        return parseDayMs(b.day) - parseDayMs(a.day);
      });
    const seen = new Set<string>();
    const unique: NewsItem[] = [];
    for (const item of ranked) {
      const key = parseEditorial(item.title, item.body)
        .headline.toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 34);
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      unique.push(item);
      if (unique.length >= 3) break;
    }
    return unique;
  }, [sortedItems]);

  const ql = q.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      sortedItems.filter((n) => {
        const pName = n.project_name ?? "Lainnya";
        const srcNames = n.sources?.length ? n.sources.map((s) => s.group) : [cleanSourceName(n.source).name];
        if (cat !== "all" && n.category !== cat) return false;
        if (projFilter !== "all" && pName !== projFilter) return false;
        if (srcFilter !== "all" && !srcNames.includes(srcFilter)) return false;
        if (onlyImportant && n.important !== 1 && !ACTIONABLE_CATS.has(n.category)) return false;
        if (ql && !`${n.title} ${n.body ?? ""} ${pName} ${srcNames.join(" ")} ${n.category}`.toLowerCase().includes(ql)) return false;
        return true;
      }),
    [sortedItems, cat, projFilter, srcFilter, onlyImportant, ql],
  );

  // Timeline buckets
  const timelineBuckets = useMemo(() => {
    const refNowMs = sortedItems.length > 0 ? Math.max(nowMs, parseDayMs(sortedItems[0].day)) : nowMs;
    const order = ["Hari ini", "7 hari terakhir", "Bulan ini", "Arsip sebelumnya"] as const;
    const map = new Map<string, NewsItem[]>();
    for (const n of filtered) {
      const b = timeBucket(n.day, refNowMs);
      if (!map.has(b)) map.set(b, []);
      map.get(b)!.push(n);
    }
    return order.filter((b) => map.has(b)).map((b) => [b, map.get(b)!] as const);
  }, [filtered, sortedItems, nowMs]);

  // Per-project groups sorted by most recent update
  const projectGroups = useMemo(() => {
    const g = new Map<string, { projectId: number | null; items: NewsItem[] }>();
    for (const n of filtered) {
      const key = n.project_name ?? "Lainnya";
      if (!g.has(key)) g.set(key, { projectId: n.project_id, items: [] });
      g.get(key)!.items.push(n);
    }
    return [...g.entries()];
  }, [filtered]);

  const hasActiveFilters = cat !== "all" || projFilter !== "all" || srcFilter !== "all" || onlyImportant || Boolean(ql);
  const maxProjCount = Math.max(1, ...projectStats.map(([, s]) => s.count));

  return (
    <div className="space-y-5">
      {/* Top Intelligence Strip */}
      <BezelCard
        tilt={false}
        glow="hero"
        coreClassName="hero-command-core flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-[11px] border border-border bg-well/75 px-3 py-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Total Wire</p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-text tabular-nums">
              <RollingNumber value={items.length} />
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOnlyImportant((v) => !v)}
            className={`cursor-pointer rounded-[11px] border px-3 py-2 text-left transition-colors ${
              onlyImportant
                ? "border-warn/55 bg-warn/14"
                : "border-border bg-well/75 hover:border-warn/40 hover:bg-surface-2"
            }`}
            title="Klik untuk saring khusus sinyal penting"
          >
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-warn" />
              Penting
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-warn-fg tabular-nums">
              <RollingNumber value={importantCount} />
            </p>
          </button>
          <div className="rounded-[11px] border border-border bg-well/75 px-3 py-2">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-done" />
              TGE / Claim
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-done-fg tabular-nums">
              <RollingNumber value={actionableCount} />
            </p>
          </div>
          <div className="rounded-[11px] border border-border bg-well/75 px-3 py-2">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-faint">
              <span className="size-1.5 rounded-full bg-accent" />
              Project
            </p>
            <p className="mt-0.5 font-display text-[20px] font-bold leading-tight text-accent-fg tabular-nums">
              <RollingNumber value={projectStats.length} />
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
          {isAdmin && (
            <SpecularButton
              onClick={pollNow}
              disabled={busy}
              tint={isLight ? "#2563eb" : "#e84b27"}
              lineColor={isLight ? "#bfdbfe" : "#ffd2c4"}
              className="min-h-10 px-4 py-2 text-[12.5px]"
            >
              <span>{busy ? "Scanning…" : "Scan sekarang"}</span>
            </SpecularButton>
          )}
          <p className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
            <span className="dot-live !size-[5px]" />
            auto-scan 5 menit
          </p>
        </div>
      </BezelCard>

      {/* Breaking Spotlight — Top 3 High-Priority Signals */}
      {!loading && spotlight.length > 0 && !ql && projFilter === "all" && srcFilter === "all" && (
        <section className="space-y-2.5" aria-label="Sorotan penting">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-text">
              <span className="size-1.5 rounded-full bg-warn" />
              Sorotan Penting
            </h2>
            <button
              type="button"
              onClick={() => setOnlyImportant((v) => !v)}
              className="cursor-pointer font-mono text-[10.5px] text-accent hover:underline"
            >
              {onlyImportant ? "Tampilkan semua berita" : `Lihat semua ${importantCount} penting →`}
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {spotlight.map((n, idx) => {
              const { headline } = parseEditorial(n.title, n.body);
              const src = cleanSourceName(n.source);
              const isActionable = ACTIONABLE_CATS.has(n.category);
              return (
                <BezelCard
                  key={n.id}
                  delay={idx * 0.04}
                  tilt={false}
                  variant={isActionable ? "tier-s" : "default"}
                  glow={isActionable ? "tier-s" : false}
                  coreClassName="flex h-full flex-col justify-between p-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={CAT_TONE[n.category] ?? "warn"}>
                        <ShinyText
                          color={n.category === "claim" ? "var(--done-fg)" : "var(--warn-fg)"}
                          shineColor={n.category === "claim" ? "var(--shiny-done)" : "var(--shiny-warn)"}
                          speedSec={3.6}
                        >
                          {n.category === "other" ? "penting" : n.category}
                        </ShinyText>
                      </Badge>
                      <WarmTooltip content={n.day}>
                        <span className="font-mono text-[10px] text-faint">{timeAgo(n.day)}</span>
                      </WarmTooltip>
                    </div>
                    <a
                      href={n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2.5 line-clamp-2 block text-[13.5px] font-semibold leading-snug text-text transition-colors hover:text-accent-fg"
                    >
                      {headline}
                    </a>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2 font-mono text-[10px]">
                    <span className="min-w-0 truncate font-medium text-muted">{n.project_name ?? "Umum"}</span>
                    <a
                      href={n.sources?.[0]?.link ?? n.url}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 truncate text-accent-fg hover:underline"
                    >
                      {n.sources?.[0]?.group ?? src.name} ↗
                    </a>
                  </div>
                </BezelCard>
              );
            })}
          </div>
        </section>
      )}

      {/* 2-Column Editorial Newsroom */}
      <div className="grid gap-5 lg:grid-cols-[1fr_296px]">
        {/* Left Main Feed */}
        <div className="min-w-0 space-y-3.5">
          {/* Control Bar */}
          <div className="flex flex-wrap items-center gap-2">
            {isAuthed && (
              <RubberSegment
                value={scope}
                onChange={(next) => {
                  setLoading(true);
                  setScope(next);
                  setProjFilter("all");
                  setSrcFilter("all");
                  setCat("all");
                }}
                ariaLabel="Sumber berita"
                items={[
                  { value: "public", label: "3 grup" },
                  { value: "mine", label: "garapan gw" },
                ]}
              />
            )}

            <RubberSegment
              value={viewMode}
              onChange={setViewMode}
              ariaLabel="Mode tampilan berita"
              items={[
                { value: "timeline", label: "timeline" },
                { value: "project", label: "per project" },
              ]}
            />

            <button
              type="button"
              onClick={() => setOnlyImportant((v) => !v)}
              className={`min-h-10 cursor-pointer rounded-[11px] border px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                onlyImportant
                  ? "border-warn/50 bg-warn/16 text-warn-fg"
                  : "border-border bg-surface text-muted hover:border-border-strong hover:text-text"
              }`}
            >
              ★ Penting saja ({importantCount})
            </button>

            <div className="relative ml-auto min-w-[180px] flex-1 sm:max-w-[260px]">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari berita atau project…"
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

          {/* Category Filter Rail */}
          {cats.length > 0 && (
            <div className="inline-flex max-w-full flex-wrap gap-1 rounded-[13px] border border-border bg-surface p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setCat("all")}
                className={`relative cursor-pointer rounded-[9px] px-3 py-1 text-[12px] font-medium transition-colors ${
                  cat === "all" ? "text-nav-active-fg" : "text-muted hover:text-text"
                }`}
              >
                {cat === "all" && (
                  <motion.span
                    layoutId="news-cat-pill"
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                  />
                )}
                <span className="relative z-10">
                  Semua{" "}
                  <span className={`font-mono text-[10.5px] ${cat === "all" ? "opacity-75" : "text-faint"}`}>
                    {items.length}
                  </span>
                </span>
              </button>
              {cats.map(([c, n]) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCat(c)}
                  className={`relative cursor-pointer rounded-[9px] px-3 py-1 text-[12px] font-medium transition-colors ${
                    cat === c ? "text-nav-active-fg" : "text-muted hover:text-text"
                  }`}
                >
                  {cat === c && (
                    <motion.span
                      layoutId="news-cat-pill"
                      transition={SPRING_SNAPPY}
                      className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                    />
                  )}
                  <span className="relative z-10">
                    {c}{" "}
                    <span className={`font-mono text-[10.5px] ${cat === c ? "opacity-75" : "text-faint"}`}>{n}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Mobile quick project filter strip (desktop uses sticky right rail) */}
          {projectStats.length > 1 && (
            <div className="flex flex-wrap gap-1.5 lg:hidden">
              <button
                type="button"
                onClick={() => setProjFilter("all")}
                className={`rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                  projFilter === "all"
                    ? "border-accent/50 bg-accent/14 text-accent-fg"
                    : "border-border bg-surface text-muted"
                }`}
              >
                Semua project
              </button>
              {projectStats.map(([name, st]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setProjFilter(projFilter === name ? "all" : name)}
                  className={`rounded-full border px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                    projFilter === name
                      ? "border-accent/50 bg-accent/14 text-accent-fg"
                      : "border-border bg-surface text-muted"
                  }`}
                >
                  {name.length > 18 ? `${name.slice(0, 16)}…` : name} ({st.count})
                </button>
              ))}
            </div>
          )}

          {/* Active filter pills with 1-click clear */}
          {(projFilter !== "all" || srcFilter !== "all" || hasActiveFilters) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-[11px] text-faint">
                Menampilkan <strong className="text-text">{filtered.length}</strong> dari {items.length} berita
              </span>
              {projFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setProjFilter("all")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-accent/40 bg-accent/12 px-2.5 py-0.5 font-mono text-[10.5px] text-accent-fg hover:bg-accent/20"
                >
                  project: {projFilter} ✕
                </button>
              )}
              {srcFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setSrcFilter("all")}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-done/40 bg-done/12 px-2.5 py-0.5 font-mono text-[10.5px] text-done-fg hover:bg-done/20"
                >
                  sumber: {srcFilter} ✕
                </button>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setCat("all");
                    setProjFilter("all");
                    setSrcFilter("all");
                    setOnlyImportant(false);
                    setQ("");
                  }}
                  className="cursor-pointer font-mono text-[10.5px] text-muted underline-offset-2 hover:text-text hover:underline"
                >
                  Reset filter
                </button>
              )}
            </div>
          )}

          {/* Main News Stream */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-24 w-full rounded-2xl" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <BezelCard tilt={false} coreClassName="py-12 text-center text-sm text-faint">
              {hasActiveFilters
                ? "Gak ada berita yang cocok sama filter sekarang."
                : "Masih kosong. Berita muncul otomatis begitu project punya channel atau RSS."}
            </BezelCard>
          ) : viewMode === "timeline" ? (
            <div className="space-y-5">
              {timelineBuckets.map(([bucket, list]) => (
                <section key={bucket} className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                      {bucket}
                    </h3>
                    <span className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-faint">
                      {list.length}
                    </span>
                    <span className="h-px flex-1 bg-border/80" />
                  </div>
                  <AnimatedList
                    items={list}
                    getKey={(n) => n.id}
                    showGradients={false}
                    gapClassName="space-y-2.5"
                    renderItem={(n) => <NewsCard item={n} showProject />}
                  />
                </section>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {projectGroups.map(([project, group]) => {
                const isExp = Boolean(expandedGroups[project]) || projFilter !== "all";
                const visibleList = isExp ? group.items : group.items.slice(0, 3);
                const hiddenCount = group.items.length - visibleList.length;
                return (
                  <section key={project} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="flex min-w-0 items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                        <span className="size-1.5 shrink-0 rounded-full bg-accent" />
                        <span className="truncate">{project}</span>
                        <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-muted">
                          {group.items.length}
                        </span>
                      </h3>
                      {group.projectId && (
                        <a
                          href={`/project?id=${group.projectId}`}
                          className="shrink-0 font-mono text-[10.5px] text-accent hover:underline"
                        >
                          Detail →
                        </a>
                      )}
                    </div>

                    <AnimatedList
                      items={visibleList}
                      getKey={(n) => n.id}
                      showGradients={false}
                      gapClassName="space-y-2.5"
                      renderItem={(n) => <NewsCard item={n} showProject={false} />}
                    />

                    {group.items.length > 3 && projFilter === "all" && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [project]: !prev[project] }))
                        }
                        className="btn-secondary min-h-9 w-full font-mono text-[11px] text-muted hover:text-text"
                      >
                        {isExp
                          ? `Ringkas ${project} ↑`
                          : `Lihat ${hiddenCount} berita lainnya dari ${project} ↓`}
                      </button>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Sticky Intelligence Rail (Desktop) */}
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            {/* Project Volume Filter Card */}
            {projectStats.length > 0 && (
              <BezelCard tilt={false} delay={0.08} coreClassName="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                    Volume Project
                  </h2>
                  {projFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setProjFilter("all")}
                      className="cursor-pointer font-mono text-[10px] text-accent hover:underline"
                    >
                      semua
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {projectStats.map(([name, st]) => {
                    const active = projFilter === name;
                    const pct = Math.max(8, Math.round((st.count / maxProjCount) * 100));
                    return (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setProjFilter(active ? "all" : name)}
                        className={`block w-full cursor-pointer rounded-[11px] border px-2.5 py-2 text-left transition-colors ${
                          active
                            ? "border-accent/50 bg-accent/10"
                            : "border-transparent bg-well/65 hover:border-border-strong hover:bg-surface-2"
                        }`}
                      >
                        <PrecisionMeter
                          compact
                          label={name}
                          valueLabel={String(st.count)}
                          pct={pct}
                          color={active ? "var(--accent)" : st.important > 0 ? "var(--warn)" : "var(--done)"}
                          statusLabel={st.important > 0 ? `★${st.important}` : undefined}
                          statusTone={st.important > 0 ? "warn" : "neutral"}
                        />
                      </button>
                    );
                  })}
                </div>
              </BezelCard>
            )}

            {/* Active Telegram / RSS Sources Card */}
            {sourceStats.length > 0 && (
              <BezelCard tilt={false} delay={0.14} coreClassName="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                    Sumber Aktif
                  </h2>
                  {srcFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setSrcFilter("all")}
                      className="cursor-pointer font-mono text-[10px] text-accent hover:underline"
                    >
                      semua
                    </button>
                  )}
                </div>

                <ul className="space-y-1.5">
                  {sourceStats.slice(0, 6).map(([name, st]) => {
                    const active = srcFilter === name;
                    return (
                      <li key={name}>
                        <button
                          type="button"
                          onClick={() => setSrcFilter(active ? "all" : name)}
                          className={`flex w-full cursor-pointer items-center gap-2 rounded-[10px] border px-2.5 py-2 text-left transition-colors ${
                            active
                              ? "border-done/45 bg-done/12 text-text"
                              : "border-transparent bg-well/65 text-muted hover:border-border-strong hover:bg-surface-2 hover:text-text"
                          }`}
                        >
                          <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-faint">
                            {st.kind}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{name}</span>
                          <span className="shrink-0 font-mono text-[10.5px] font-semibold text-faint tabular-nums">
                            {st.count}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </BezelCard>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
