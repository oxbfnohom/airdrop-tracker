"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ProjectView } from "@/lib/tracker";
import type { Tab } from "./Header";
import { useTheme } from "./ThemeAmbient";
import TierBadge from "./ui/TierBadge";
import FocusBeam from "./ui/FocusBeam";

export interface CommandOppItem {
  ids: number[];
  name: string;
  title: string;
  tier: string;
  questType: string;
}

interface CommandEntry {
  id: string;
  group: "Aksi Cepat" | "Garapan Aktif" | "Peluang";
  label: string;
  sublabel?: string;
  badge?: string;
  tier?: string;
  badgeTone?: "done" | "warn" | "accent" | "tier-s" | "neutral";
  keywords: string;
  onRun: () => void;
}

const BADGE_CLS: Record<NonNullable<CommandEntry["badgeTone"]>, string> = {
  done: "border-done/30 bg-done/12 text-done-fg",
  warn: "border-warn/30 bg-warn/12 text-warn-fg",
  accent: "border-accent/35 bg-accent/12 text-accent-fg",
  "tier-s": "border-tier-s/35 bg-tier-s/14 text-tier-s",
  neutral: "border-border bg-surface-2 text-muted",
};

/**
 * Framer-inspired Quick Command Palette (Ctrl+K / Cmd+K).
 * Instant keyboard search across active projects, opportunities, tabs, theme switch, and refresh.
 */
export default function CommandPalette({
  open,
  onClose,
  projects,
  opportunities,
  onTab,
  onPickCategory,
  onSearchOppo,
  onRefresh,
}: {
  open: boolean;
  onClose: () => void;
  projects: ProjectView[];
  opportunities: CommandOppItem[];
  onTab: (t: Tab) => void;
  onPickCategory: (cat: string | null) => void;
  onSearchOppo: (query: string) => void;
  onRefresh: () => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset palette search whenever opened
    setQuery("");
    setActiveIdx(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const actions: CommandEntry[] = [
      {
        id: "act-theme",
        group: "Aksi Cepat",
        label: theme === "dark" ? "Ganti ke tema Siang" : "Ganti ke tema Malam",
        sublabel: theme === "dark" ? "Daylight Stone × Horizon Teal" : "Nocturne Obsidian × Ember Coral",
        badge: theme === "dark" ? "SIANG" : "MALAM",
        badgeTone: "accent",
        keywords: "tema theme dark light malam siang warna mode",
        onRun: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: "act-peta",
        group: "Aksi Cepat",
        label: "Buka Peta Garapan",
        sublabel: "Ringkasan progres semua kategori hari ini",
        badge: "PETA",
        badgeTone: "neutral",
        keywords: "peta ringkasan kategori semua garapan overview",
        onRun: () => {
          onTab("today");
          onPickCategory(null);
          onClose();
        },
      },
      {
        id: "act-refresh",
        group: "Aksi Cepat",
        label: "Refresh semua data",
        sublabel: "Tarik ulang garapan, peluang, & radar TGE",
        badge: "SYNC",
        badgeTone: "done",
        keywords: "refresh reload sync update tarik data",
        onRun: () => {
          onRefresh();
          onClose();
        },
      },
      {
        id: "act-tab-oppo",
        group: "Aksi Cepat",
        label: "Buka tab Peluang",
        sublabel: `${opportunities.length} sinyal dari grup finder Telegram`,
        badge: String(opportunities.length),
        badgeTone: "accent",
        keywords: "peluang opportunity sinyal alpha finder telegram",
        onRun: () => {
          onTab("oppo");
          onClose();
        },
      },
      {
        id: "act-tab-news",
        group: "Aksi Cepat",
        label: "Buka tab Berita",
        sublabel: "Update resmi channel, grup, & RSS per project",
        badge: "NEWS",
        badgeTone: "neutral",
        keywords: "berita news update pengumuman tge snapshot",
        onRun: () => {
          onTab("news");
          onClose();
        },
      },
      {
        id: "act-tab-settings",
        group: "Aksi Cepat",
        label: "Buka Setelan & Wallet On-chain",
        sublabel: "Kelola wallet, notif Telegram, sumber otomatis 3 grup, & arsip",
        badge: "CONFIG",
        badgeTone: "neutral",
        keywords: "setelan settings wallet onchain telegram arsip config",
        onRun: () => {
          onTab("settings");
          onClose();
        },
      },
    ];

    const projEntries: CommandEntry[] = projects.map((p) => {
      const pending = p.tasks.filter((t) => !t.doneToday).length;
      return {
        id: `proj-${p.id}`,
        group: "Garapan Aktif",
        label: p.name,
        sublabel: `${p.category} · ${p.doneRatio} task hari ini`,
        badge: pending === 0 ? "✓ BERES" : `${pending} BELUM`,
        badgeTone: pending === 0 ? "done" : "warn",
        keywords: `${p.name} ${p.category} ${p.chains ?? ""} ${p.tier ?? ""}`.toLowerCase(),
        onRun: () => {
          onTab("today");
          onPickCategory(p.category);
          onClose();
        },
      };
    });

    const qTrim = query.trim().toLowerCase();
    const oppSource = qTrim
      ? opportunities
          .filter((o) => `${o.name} ${o.title} ${o.tier} ${o.questType}`.toLowerCase().includes(qTrim))
          .slice(0, 6)
      : opportunities.slice(0, 4);

    const oppEntries: CommandEntry[] = oppSource.map((o) => {
      const label = o.name || o.title.slice(0, 46);
      return {
        id: `opp-${o.ids[0]}`,
        group: "Peluang",
        label,
        sublabel: o.questType ? `${o.questType} · ${o.title.slice(0, 56)}` : o.title.slice(0, 64),
        badge: `TIER ${o.tier}`,
        tier: o.tier,
        badgeTone: o.tier === "S" ? "tier-s" : "neutral",
        keywords: `${o.name} ${o.title} ${o.tier} ${o.questType}`.toLowerCase(),
        onRun: () => {
          onSearchOppo(o.name || o.title.slice(0, 28));
          onTab("oppo");
          onClose();
        },
      };
    });

    if (!qTrim) {
      return [...projEntries.slice(0, 5), ...actions.slice(0, 4), ...oppEntries];
    }

    return [...projEntries, ...oppEntries, ...actions].filter((e) =>
      `${e.label} ${e.sublabel ?? ""} ${e.keywords}`.toLowerCase().includes(qTrim),
    );
  }, [projects, opportunities, query, theme, toggleTheme, onClose, onTab, onPickCategory, onSearchOppo, onRefresh]);

  const safeIdx = entries.length === 0 ? 0 : Math.min(activeIdx, entries.length - 1);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (entries.length > 0) setActiveIdx((i) => (i + 1) % entries.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (entries.length > 0) setActiveIdx((i) => (i - 1 + entries.length) % entries.length);
    } else if (e.key === "Enter" && entries[safeIdx]) {
      e.preventDefault();
      entries[safeIdx].onRun();
    }
  };

  // Group entries while keeping flat index alignment for keyboard nav
  const grouped = useMemo(() => {
    const order: CommandEntry["group"][] = ["Garapan Aktif", "Peluang", "Aksi Cepat"];
    const out: Array<{ group: CommandEntry["group"]; items: Array<{ entry: CommandEntry; flatIdx: number }> }> = [];
    for (const g of order) {
      const items: Array<{ entry: CommandEntry; flatIdx: number }> = [];
      entries.forEach((entry, flatIdx) => {
        if (entry.group === g) items.push({ entry, flatIdx });
      });
      if (items.length > 0) out.push({ group: g, items });
    }
    return out;
  }, [entries]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex items-start justify-center bg-black/60 px-4 pt-[11vh] backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Command Palette"
        >
          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 460, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={onKeyDown}
            className="focus-beam-shell w-full max-w-[560px]"
            data-focused="true"
          >
            <FocusBeam radius={19} />
            <div className="bezel-core overflow-hidden">
              {/* Top Search Composer */}
              <div className="flex items-center gap-3 border-b border-border px-4 py-3.5">
                <svg
                  width={16}
                  height={16}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0 text-accent"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIdx(0);
                  }}
                  placeholder="Cari garapan, peluang, atau perintah cepat…"
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-text placeholder:text-faint focus:outline-none"
                />
                <kbd className="hidden rounded-md border border-border bg-well px-1.5 py-0.5 font-mono text-[10px] text-faint sm:inline-block">
                  ESC
                </kbd>
              </div>

              {/* Results List */}
              <div className="max-h-[54vh] overflow-y-auto px-2 py-2">
                {grouped.length === 0 ? (
                  <p className="py-10 text-center text-xs text-faint">
                    Gak nemu perintah atau project buat &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  grouped.map(({ group, items }) => (
                    <div key={group} className="mb-2 last:mb-0">
                      <p className="px-2.5 pb-1 pt-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                        {group}
                      </p>
                      <div className="space-y-0.5">
                        {items.map(({ entry, flatIdx }) => {
                          const isSelected = flatIdx === safeIdx;
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onMouseEnter={() => setActiveIdx(flatIdx)}
                              onClick={entry.onRun}
                              className={`flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors ${
                                isSelected
                                  ? "bg-nav-active-bg text-nav-active-fg shadow-xs"
                                  : "text-text hover:bg-surface-2"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-semibold leading-tight">{entry.label}</p>
                                {entry.sublabel && (
                                  <p
                                    className={`mt-0.5 truncate text-[11px] ${
                                      isSelected ? "opacity-75" : "text-muted"
                                    }`}
                                  >
                                    {entry.sublabel}
                                  </p>
                                )}
                              </div>
                              {entry.tier ? (
                                <TierBadge tier={entry.tier} size="xs" />
                              ) : (
                                entry.badge && (
                                  <span
                                    className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                                      isSelected
                                        ? "border-white/20 bg-white/12 text-nav-active-fg"
                                        : BADGE_CLS[entry.badgeTone ?? "neutral"]
                                    }`}
                                  >
                                    {entry.badge}
                                  </span>
                                )
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Keyboard Hints Footer */}
              <div className="flex items-center justify-between border-t border-border bg-well/70 px-4 py-2 font-mono text-[10px] text-faint">
                <span>↑↓ navigasi · ↵ pilih</span>
                <span>Airdrop Command</span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
