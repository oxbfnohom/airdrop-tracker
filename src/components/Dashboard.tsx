"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectView, WorkspaceCalendar } from "@/lib/tracker";
import { CATEGORY_BY_KEY, CATEGORY_META, type Category } from "@/lib/types";
import Header, { type Tab } from "./Header";
import AddProjectForm from "./AddProjectForm";
import ProjectCard from "./ProjectCard";
import NewsPanel from "./NewsPanel";
import OpportunitiesPanel from "./OpportunitiesPanel";
import SettingsPanel from "./SettingsPanel";
import { useToast } from "./ui/Toast";
import ActivityChart from "./ui/ActivityChart";
import DonutChart from "./ui/DonutChart";
import Skeleton from "./ui/Skeleton";
import TierBadge from "./ui/TierBadge";
import StreakCalendar from "./ui/StreakCalendar";
import TgePanel, { daysUntil, type TgeEvent } from "./TgePanel";
import { motion } from "framer-motion";
import { BezelCard, EASE_EXPO, RollingNumber, SPRING_SNAPPY, TabStage } from "./MotionPrimitives";
import DecryptedText from "./reactbits/DecryptedText";
import AnimatedList from "./reactbits/AnimatedList";
import RubberSegment from "./reactbits/RubberSegment";
import ShinyText from "./reactbits/ShinyText";
import CommandPalette, { type CommandOppItem } from "./CommandPalette";
import PrecisionMeter from "./PrecisionMeter";
import { AuthModal, type AuthStatePayload } from "./AuthPanel";

/** Jenis garapan — single source of truth shared dengan Peluang & ProjectCard. */
const CAT_META = CATEGORY_META;

const TAB_TITLE: Record<Tab, string> = { today: "Garapan", news: "Berita", oppo: "Peluang", settings: "Setelan" };

interface OppPreview {
  ids: number[];
  name: string;
  title: string;
  tier: string;
  tierReason?: string;
  questType: string;
}

/** Radial SVG Completion Gauge dengan tick kalibrasi presisi & gradasi bercahaya. */
function CompletionRing({ pct, allDone }: { pct: number; allDone: boolean }) {
  const r = 32;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.max(0, Math.min(100, pct)) / 100);

  return (
    <div className="relative grid size-[88px] shrink-0 place-items-center">
      <svg viewBox="0 0 84 84" className="size-full -rotate-90 overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id="heroRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={allDone ? "var(--done)" : "var(--accent)"} />
            <stop offset="55%" stopColor={allDone ? "var(--done-fg)" : "var(--warn)"} />
            <stop offset="100%" stopColor="var(--done)" />
          </linearGradient>
        </defs>
        {/* Subtle precision calibration ticks */}
        <circle
          cx="42"
          cy="42"
          r="39"
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="1.2 4.9"
          opacity="0.65"
        />
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="6" />
        <motion.circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="url(#heroRingGrad)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={{ strokeDashoffset: circ }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.95, ease: EASE_EXPO }}
          style={{ filter: "drop-shadow(0 0 6px var(--accent-glow))" }}
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-[20px] font-bold leading-none tracking-tight text-text tabular-nums">
          <RollingNumber value={pct} suffix="%" intro />
        </span>
        <span className="mt-1 font-mono text-[8px] uppercase tracking-[0.15em] text-faint">hari ini</span>
      </div>
    </div>
  );
}

/** Peta garapan: ringkasan instrument-panel per kategori dengan Framer-style PrecisionMeter. */
function PetaGarapan({ projects, onPick }: { projects: ProjectView[]; onPick: (k: string) => void }) {
  return (
    <BezelCard tilt={false} coreClassName="divide-y divide-border overflow-hidden">
      {CAT_META.map((m) => {
        const list = projects.filter((p) => p.category === m.key);
        if (list.length === 0) return null;
        const total = list.reduce((n, p) => n + p.tasks.length, 0);
        const done = list.reduce((n, p) => n + p.tasks.filter((t) => t.doneToday).length, 0);
        const pending = total - done;
        const pct = total > 0 ? Math.round((done / total) * 100) : 100;
        return (
          <motion.button
            key={m.key}
            whileHover={{ x: 2 }}
            transition={SPRING_SNAPPY}
            onClick={() => onPick(m.key)}
            className="group block w-full cursor-pointer px-4 py-3.5 text-left transition-colors hover:bg-surface-2/60"
          >
            <PrecisionMeter
              compact
              label={`${m.label} · ${list.length} garapan`}
              valueLabel={total > 0 ? `${done}/${total} (${pct}%)` : "0 task"}
              pct={pct}
              color={pending === 0 ? "var(--done)" : m.color}
              statusLabel={pending > 0 ? `${pending} belum` : "beres"}
              statusTone={pending > 0 ? "warn" : "done"}
            />
          </motion.button>
        );
      })}
    </BezelCard>
  );
}

export default function Dashboard() {
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [tab, setTab] = useState<Tab>("today");
  const [refreshing, setRefreshing] = useState(false);
  const [oppoCount, setOppoCount] = useState(0);
  const [allOppos, setAllOppos] = useState<CommandOppItem[]>([]);
  const [topOppos, setTopOppos] = useState<OppPreview[]>([]);
  const [tgeEvents, setTgeEvents] = useState<TgeEvent[]>([]);
  const [streak, setStreak] = useState(0);
  const [calendar, setCalendar] = useState<WorkspaceCalendar>({
    days: {},
    activeStreak: 0,
    bestActiveStreak: 0,
    totalActiveDays: 0,
  });
  const [q, setQ] = useState("");
  const [oppoInitQ, setOppoInitQ] = useState("");
  const [cmdOpen, setCmdOpen] = useState(false);
  const [catPick, setCatPick] = useState<string | null | "auto" | "all">("auto");
  const [onlyPending, setOnlyPending] = useState(false);
  const [oppPerDay, setOppPerDay] = useState<Record<string, number>>({});
  const [chartMode, setChartMode] = useState<"peluang" | "garapan">("peluang");
  const [auth, setAuth] = useState<AuthStatePayload | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"bot" | "device">("bot");
  const [isGuest, setIsGuest] = useState(false);

  const openAuth = useCallback((nextTab: "bot" | "device" = "bot") => {
    setAuthTab(nextTab);
    setAuthOpen(true);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const [aRes, pRes, oRes, tRes] = await Promise.all([
        fetch("/api/auth/me").catch(() => null),
        fetch("/api/projects"),
        fetch("/api/opportunities"),
        fetch("/api/tge"),
      ]);
      const a = aRes && aRes.ok ? await aRes.json().catch(() => null) : null;
      const p = pRes.ok ? await pRes.json().catch(() => null) : null;
      const o = oRes.ok ? await oRes.json().catch(() => null) : null;
      const t = tRes.ok ? await tRes.json().catch(() => null) : null;
      if (a) setAuth(a);
      if (p) {
        setIsGuest(Boolean(p.guest || (a && !a.authenticated)));
        setProjects(p.projects ?? []);
        setStreak(p.streak ?? 0);
        if (p.calendar) setCalendar(p.calendar);
      } else if (a) {
        setIsGuest(!a.authenticated);
      }
      if (o) {
        const opps: OppPreview[] = o.opportunities ?? [];
        setOppoCount(opps.length);
        setAllOppos(opps);
        setTopOppos(opps.slice(0, 3));
        setOppPerDay(o.perDay ?? {});
      }
      if (t) {
        setTgeEvents(t.events ?? []);
      }
    } catch {
      // keep last good state on transient network failure
    } finally {
      setRefreshing(false);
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

  async function dismissTge(id: number) {
    const prev = tgeEvents;
    setTgeEvents((cur) => cur.filter((e) => e.id !== id));
    try {
      const res = await fetch(`/api/tge?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        setTgeEvents(prev);
        toast("Gagal menutup pengingat TGE.", "danger");
      }
    } catch {
      setTgeEvents(prev);
      toast("Gagal terhubung ke server.", "danger");
    }
  }

  const pendingProjects = projects.filter((p) => p.tasks.some((t) => !t.doneToday));
  const allDone = projects.length > 0 && pendingProjects.length === 0;
  const totalTasks = projects.reduce((n, p) => n + p.tasks.length, 0);
  const doneTasks = projects.reduce((n, p) => n + p.tasks.filter((t) => t.doneToday).length, 0);
  const pendingTasks = totalTasks - doneTasks;
  const todayPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;
  const allDoneCount = projects.filter((p) => p.tasks.length > 0 && p.tasks.every((t) => t.doneToday)).length;

  const ql = q.trim().toLowerCase();
  const visibleProjects = projects.filter((p) => {
    if (onlyPending && !p.tasks.some((t) => !t.doneToday)) return false;
    if (!ql) return true;
    return (
      `${p.name} ${p.category}`.toLowerCase().includes(ql) ||
      projects.some((c) => c.parent_id === p.id && `${c.name} ${c.category}`.toLowerCase().includes(ql))
    );
  });

  const weekDays = useMemo(() => {
    const out: string[] = [];
    const now = new Date();
    now.setHours(12, 0, 0, 0);
    for (let i = 6; i >= 0; i--) {
      const x = new Date(now.getTime() - i * 86_400_000);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`);
    }
    return out;
  }, []);

  const activePerDay = useMemo(
    () => new Map(weekDays.map((d) => [d, projects.filter((p) => p.activeDays.includes(d)).length])),
    [weekDays, projects],
  );

  const streakTxt = streak > 0 ? ` · ${streak} hari streak` : "";
  const statusLine = isGuest
    ? `mode publik · ${oppoCount} peluang live`
    : projects.length === 0
      ? auth?.authenticated
        ? "workspace siap · tambah garapan"
        : "loading…"
      : allDone
        ? `semua beres hari ini${streakTxt}`
        : `${projects.length} project · ${pendingProjects.length} belum kelar${streakTxt}`;

  const toast = useToast();
  const prevAllDone = useRef(false);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      prevAllDone.current = allDone;
      return;
    }
    if (allDone && !prevAllDone.current) {
      toast(`Semua garapan beres! Streak ${streak} hari.`, "done");
    }
    prevAllDone.current = allDone;
  }, [allDone, streak, toast]);

  const autoCat = useMemo(() => {
    const score = new Map<string, number>();
    for (const p of projects) for (const t of p.tasks) if (!t.doneToday) score.set(p.category, (score.get(p.category) ?? 0) + 1);
    return [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? projects[0]?.category ?? null;
  }, [projects]);
  // Kalau user baru pindahin kartu terakhir dari kategori yang lagi dipilih, fallback mulus ke autoCat
  const cat =
    catPick === "auto"
      ? autoCat
      : catPick === null || catPick === "all"
        ? catPick
        : projects.some((p) => p.category === catPick)
          ? catPick
          : autoCat;

  const myTge = tgeEvents.filter((e) => {
    if (!e.project_name || !e.tge_date) return false;
    const d = daysUntil(e.tge_date) ?? 99;
    return d >= -1 && d <= 7;
  });

  return (
    <div className="min-h-dvh overflow-x-clip pb-24 md:pb-12 md:pl-[260px]">
      <Header
        tab={tab}
        onTab={(next) => {
          if (next !== "oppo") setOppoInitQ("");
          setTab(next);
          if (next === "today") void load();
        }}
        oppoCount={oppoCount}
        refreshing={refreshing}
        onRefresh={() => void load()}
        statusLine={statusLine}
        todayPct={todayPct}
        doneTasks={doneTasks}
        totalTasks={totalTasks}
        streak={streak}
        onOpenCommand={() => setCmdOpen(true)}
        auth={auth}
        onOpenAuth={() => openAuth(auth?.authenticated ? "device" : "bot")}
      />

      <AuthModal
        open={authOpen}
        auth={auth}
        initialTab={authTab}
        onAuthenticated={load}
        onClose={() => setAuthOpen(false)}
      />

      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        projects={projects}
        opportunities={allOppos}
        onTab={setTab}
        onPickCategory={(c) => setCatPick(c)}
        onSearchOppo={(term) => setOppoInitQ(term)}
        onRefresh={() => void load()}
      />

      <main className="mx-auto max-w-6xl px-4 py-5 md:px-7 md:py-6">
        {/* Compact Command Header */}
        <motion.header
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: EASE_EXPO }}
          className="mb-5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1
              aria-label={TAB_TITLE[tab]}
              className="font-display text-[28px] font-extrabold leading-none tracking-[-0.038em] text-text"
            >
              <DecryptedText key={tab} text={TAB_TITLE[tab]} speed={28} />
            </h1>
            <p className="text-[13px] font-medium text-muted">{statusLine}</p>
          </div>
          <div className="flex items-center gap-2">
            {tab === "today" && oppoCount > 0 && (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onClick={() => setTab("oppo")}
                className="btn-pill-link py-1 pl-3.5 pr-1 shadow-xs"
              >
                <span className="dot-live !size-[6px]" />
                <ShinyText color="var(--text)" shineColor="var(--accent-fg)" speedSec={4.2}>
                  <span className="font-mono text-[11px] font-semibold">{oppoCount} peluang baru</span>
                </ShinyText>
                <span className="btn-pill-orb">
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </span>
              </motion.button>
            )}
          </div>
        </motion.header>

        <TabStage stageKey={tab}>
          {/* Asymmetric 12-Column Editorial Overview Bento (Compact so Project Cards sit above the fold!) */}
          {tab === "today" && projects.length > 0 && (
            <section className="mb-5 grid grid-cols-12 gap-4" aria-label="Ikhtisar harian">
              {/* 5 cols: Hero Completion Ring + 4 Compact Metrics */}
              <div className="col-span-12 lg:col-span-5">
                <BezelCard
                  delay={0.03}
                  variant={allDone ? "done" : "default"}
                  glow={allDone ? "done" : "hero"}
                  className="h-full"
                  coreClassName="hero-command-core flex h-full flex-col justify-between p-4 sm:p-5"
                >
                  <div className="flex items-center gap-4">
                    <CompletionRing pct={todayPct} allDone={allDone} />
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-faint">
                        {allDone ? "Status harian" : "Sisa hari ini"}
                      </p>
                      <p className="mt-1 font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-text">
                        {allDone ? (
                          <span className="text-done-fg">Semua beres</span>
                        ) : (
                          <>
                            <RollingNumber value={pendingTasks} intro />{" "}
                            <span className="text-[14px] font-medium text-muted">task pending</span>
                          </>
                        )}
                      </p>
                      <p className="mt-1.5 font-mono text-[11px] text-muted">
                        {doneTasks}/{totalTasks} selesai · {projects.length} project aktif
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyPending(false);
                        setCatPick("all");
                      }}
                      className="cursor-pointer rounded-[12px] bg-well/65 px-2.5 py-2 text-left ring-1 ring-inset ring-border/70 transition-colors hover:bg-surface-2 hover:ring-border-strong"
                      title="Lihat semua garapan aktif"
                    >
                      <p className="text-[10px] font-medium text-faint">Aktif</p>
                      <p className="mt-0.5 font-display text-[17.5px] font-extrabold leading-tight text-text tabular-nums">
                        <RollingNumber value={projects.length} />
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyPending((v) => !v);
                        if (cat === null) setCatPick("all");
                      }}
                      className={`cursor-pointer rounded-[12px] px-2.5 py-2 text-left ring-1 ring-inset transition-colors ${
                        onlyPending
                          ? "bg-warn/12 ring-warn/45"
                          : "bg-well/65 ring-border/70 hover:bg-surface-2 hover:ring-done/45"
                      }`}
                      title="Klik buat fokus ke yg belum kelar"
                    >
                      <p className="flex items-center gap-1 text-[10px] font-medium text-faint">
                        <span className="size-1.5 rounded-full bg-done" />
                        Kelar
                      </p>
                      <p className="mt-0.5 font-display text-[17.5px] font-extrabold leading-tight text-done-fg tabular-nums">
                        <RollingNumber value={allDoneCount} />
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const el = Array.from(document.querySelectorAll<HTMLElement>("[data-streak-calendar]")).find(
                          (node) => node.offsetParent !== null,
                        );
                        el?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="cursor-pointer rounded-[12px] bg-well/65 px-2.5 py-2 text-left ring-1 ring-inset ring-border/70 transition-colors hover:bg-surface-2 hover:ring-warn/45"
                      title="Lihat kalender streak harian"
                    >
                      <p className="flex items-center gap-1 text-[10px] font-medium text-faint">
                        <span className="size-1.5 rounded-full bg-warn" />
                        Streak
                      </p>
                      <p className="mt-0.5 font-display text-[17.5px] font-extrabold leading-tight text-text tabular-nums">
                        {Math.max(calendar.activeStreak, streak) > 0 ? `${Math.max(calendar.activeStreak, streak)}h` : "—"}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab("oppo")}
                      className="cursor-pointer rounded-[12px] bg-well/65 px-2.5 py-2 text-left ring-1 ring-inset ring-border/70 transition-colors hover:bg-surface-2 hover:ring-accent/50"
                      title="Buka tab Peluang"
                    >
                      <p className="flex items-center gap-1 text-[10px] font-medium text-faint">
                        <span className="size-1.5 rounded-full bg-accent" />
                        Peluang
                      </p>
                      <p className="mt-0.5 font-display text-[17.5px] font-extrabold leading-tight text-accent-fg tabular-nums">
                        <RollingNumber value={oppoCount} />
                      </p>
                    </button>
                  </div>
                </BezelCard>
              </div>

              {/* 4 cols: Interactive Dual-Series Live Activity Chart */}
              <div className="col-span-12 sm:col-span-6 lg:col-span-4">
                <ActivityChart
                  title={chartMode === "peluang" ? "Peluang masuk" : "Garapan aktif"}
                  data={chartMode === "peluang" ? new Map(Object.entries(oppPerDay)) : activePerDay}
                  color={chartMode === "peluang" ? "var(--done)" : "var(--accent)"}
                  seriesKey={chartMode}
                  delay={0.08}
                  headerSlot={
                    <RubberSegment
                      size="xs"
                      value={chartMode}
                      onChange={setChartMode}
                      ariaLabel="Mode grafik aktivitas"
                      className="font-mono"
                      items={[
                        { value: "peluang", label: "Peluang" },
                        { value: "garapan", label: "Aktif" },
                      ]}
                    />
                  }
                />
              </div>

              {/* 3 cols: Interactive Portfolio Mix Donut (klik slice = langsung filter!) */}
              <div className="col-span-12 sm:col-span-6 lg:col-span-3">
                <DonutChart
                  title="Jenis garapan"
                  activeKey={typeof cat === "string" && cat !== "all" ? cat : null}
                  onSelect={(k) => setCatPick((prev) => (prev === k ? "all" : k))}
                  segments={CAT_META.map((m) => ({
                    key: m.key,
                    label: m.label,
                    value: projects.filter((p) => p.category === m.key).length,
                    color: m.color,
                  })).filter((s) => s.value > 0)}
                  delay={0.13}
                />
              </div>
            </section>
          )}

          {tab === "today" ? (
            <div className="grid gap-5 lg:grid-cols-[1fr_304px]">
              <div className="min-w-0 space-y-4">
                {myTge.length > 0 && (
                  <BezelCard tilt={false} coreClassName="border-warn/40 bg-warn/10 p-3.5">
                    <button
                      onClick={() => {
                        const el = Array.from(document.querySelectorAll<HTMLElement>("[data-tge-radar]")).find((e) => e.offsetParent !== null);
                        el?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="block w-full text-left"
                    >
                      <p className="flex items-center gap-2 text-xs font-bold text-warn-fg">
                        <span className="animate-pulse-dot size-1.5 rounded-full bg-warn" />
                        TGE TERKONFIRMASI{myTge.length > 1 ? ` (${myTge.length} project)` : ""}
                      </p>
                      {myTge.slice(0, 2).map((e) => (
                        <p key={e.id} className="mt-1 font-mono text-[11px] text-muted">
                          {e.name}, {e.tge_date}, dari {e.source.replace(/^tg:/, "")}
                        </p>
                      ))}
                    </button>
                  </BezelCard>
                )}

                <AddProjectForm onAdded={load} onRequireAuth={() => openAuth("bot")} />

                {/* Public Guest Onboarding Hero (100% Telegram Bot Only) */}
                {isGuest && !refreshing && (
                  <BezelCard tilt={false} glow="hero" coreClassName="hero-command-core space-y-4 p-5 sm:p-6">
                    <div className="space-y-2">
                      <p className="inline-flex items-center gap-2 rounded-full border border-accent/35 bg-accent/12 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-accent-fg">
                        <span className="dot-live !size-[5.5px]" />
                        Gratis · Pemula-Friendly · Pakai Bot Telegram
                      </p>
                      <h2 className="font-display text-[22px] font-extrabold leading-tight tracking-[-0.035em] text-text sm:text-[28px]">
                        Catat Semua Airdrop, Progres Tersimpan Permanen
                      </h2>
                      <p className="max-w-xl text-[13.5px] leading-relaxed text-muted">
                        Tidak perlu login Google dan tidak perlu konek wallet. Cukup buat 1{" "}
                        <strong className="text-text">Bot Telegram gratis</strong> (±1 menit) — panduan langkah demi langkah sudah kami siapkan supaya semua ceklis, streak, &amp; link Anda tersimpan aman.
                      </p>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div className="rounded-[12px] border border-border bg-well/70 p-3">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Sinyal Bersama</p>
                        <p className="mt-1 font-display text-[20px] font-extrabold text-accent-fg">{oppoCount} Peluang</p>
                        <p className="text-[11px] text-muted">Update otomatis dari 3 grup sumber</p>
                      </div>
                      <div className="rounded-[12px] border border-border bg-well/70 p-3">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Privasi Terpisah</p>
                        <p className="mt-1 font-display text-[20px] font-extrabold text-done-fg">1 Workspace</p>
                        <p className="text-[11px] text-muted">Data Anda tidak pernah tercampur</p>
                      </div>
                      <div className="rounded-[12px] border border-border bg-well/70 p-3">
                        <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Buka di Mana Aja</p>
                        <p className="mt-1 font-display text-[20px] font-extrabold text-text">HP &amp; Laptop</p>
                        <p className="text-[11px] text-muted">Sinkron via Magic Link &amp; kode 6 digit</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => openAuth("bot")}
                        className="btn-primary min-h-10 w-full justify-center px-5 text-[13px] font-bold sm:w-auto"
                      >
                        Mulai dengan Bot Telegram (Gratis)
                      </button>
                      <a
                        href="https://t.me/BotFather"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary min-h-10 flex-1 justify-center px-4 text-[13px] font-semibold text-accent-fg hover:border-accent/50 sm:flex-none"
                      >
                        Buka @BotFather ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => setTab("oppo")}
                        className="btn-secondary min-h-10 flex-1 justify-center px-4 text-[13px] text-muted hover:text-text sm:flex-none"
                      >
                        Intip {oppoCount} Peluang →
                      </button>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-faint">
                      <strong className="font-semibold text-muted">Cara cepat:</strong>{" "}
                      <span className="text-muted">1.</span> Buka @BotFather &amp; kirim <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10.5px] text-text">/newbot</code> →{" "}
                      <span className="text-muted">2.</span> Salin HTTP API Token →{" "}
                      <span className="text-muted">3.</span> Tempel &amp; klik <strong className="text-muted">START</strong>.
                    </p>
                  </BezelCard>
                )}

                {/* Spring-gliding Category Rail + Semua/Peta Shortcut */}
                {projects.length > 0 && (
                  <div className="inline-flex max-w-full flex-wrap gap-1 rounded-[13px] border border-border bg-surface p-1 shadow-xs">
                    <button
                      onClick={() => setCatPick(null)}
                      className={`relative flex cursor-pointer items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                        cat === null ? "text-nav-active-fg" : "text-muted hover:text-text"
                      }`}
                    >
                      {cat === null && (
                        <motion.span
                          layoutId="cat-active-pill"
                          transition={SPRING_SNAPPY}
                          className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                        />
                      )}
                      <span className="relative z-10">Peta</span>
                    </button>
                    <button
                      onClick={() => setCatPick("all")}
                      className={`relative flex cursor-pointer items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                        cat === "all" ? "text-nav-active-fg" : "text-muted hover:text-text"
                      }`}
                    >
                      {cat === "all" && (
                        <motion.span
                          layoutId="cat-active-pill"
                          transition={SPRING_SNAPPY}
                          className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                        />
                      )}
                      <span className="relative z-10">Semua</span>
                      <span className={`relative z-10 font-mono text-[10.5px] ${cat === "all" ? "opacity-75" : "text-faint"}`}>
                        {projects.filter((p) => !p.parent_id).length}
                      </span>
                    </button>
                    {CAT_META.map((m) => {
                      const n = projects.filter((p) => p.category === m.key).length;
                      if (n === 0) return null;
                      const active = cat === m.key;
                      return (
                        <button
                          key={m.key}
                          onClick={() => setCatPick(active ? "all" : m.key)}
                          className={`relative flex cursor-pointer items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                            active ? "text-nav-active-fg" : "text-muted hover:text-text"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="cat-active-pill"
                              transition={SPRING_SNAPPY}
                              className="pointer-events-none absolute inset-0 rounded-[9px] bg-nav-active-bg shadow-xs"
                            />
                          )}
                          <span className="relative z-10 size-1.5 rounded-full" style={{ background: m.color }} />
                          <span className="relative z-10">{m.label}</span>
                          <span
                            className={`relative z-10 font-mono text-[10.5px] ${
                              active ? "opacity-75" : "text-faint"
                            }`}
                          >
                            {n}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {cat === null ? (
                  projects.length > 0 ? (
                    <PetaGarapan projects={projects} onPick={setCatPick} />
                  ) : isGuest ? null : refreshing ? (
                    <div className="grid gap-4 xl:grid-cols-2">
                      {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} className="h-64 w-full rounded-2xl" />
                      ))}
                    </div>
                  ) : (
                    <BezelCard tilt={false} coreClassName="space-y-3 py-10 text-center">
                      <p className="text-sm text-muted">Workspace lo masih kosong &amp; siap dipakai!</p>
                      <div className="flex flex-wrap justify-center gap-2">
                        <button type="button" onClick={() => setTab("oppo")} className="btn-primary min-h-9 px-4 text-xs">
                          Pilih dari {oppoCount} Peluang →
                        </button>
                      </div>
                    </BezelCard>
                  )
                ) : (
                  (() => {
                    const tierRank: Record<string, number> = { S: 0, A: 1, B: 2, C: 3 };
                    const catList = visibleProjects
                      .filter((p) => (cat === "all" || p.category === cat) && !p.parent_id)
                      .sort(
                        (a, b) =>
                          Number(b.tasks.some((t) => !t.doneToday)) - Number(a.tasks.some((t) => !t.doneToday)) ||
                          (tierRank[a.tier ?? "Z"] ?? 9) - (tierRank[b.tier ?? "Z"] ?? 9),
                      );
                    const meta = cat === "all" ? { label: "Semua Garapan", color: "var(--accent)" } : CAT_META.find((m) => m.key === cat);

                    // Masonry 2 kolom seimbang: kartu pendek & panjang ditumpuk rapat (gap 16px, nol lubang besar)
                    const leftCol: ProjectView[] = [];
                    const rightCol: ProjectView[] = [];
                    let leftWeight = 0;
                    let rightWeight = 0;
                    for (const p of catList) {
                      const weight = 4 + p.tasks.length;
                      if (leftWeight <= rightWeight) {
                        leftCol.push(p);
                        leftWeight += weight;
                      } else {
                        rightCol.push(p);
                        rightWeight += weight;
                      }
                    }

                    const renderCard = (p: ProjectView) => (
                      <ProjectCard
                        key={p.id}
                        project={p}
                        ecoCount={projects.filter((c) => c.parent_id === p.id).length}
                        onChanged={load}
                      />
                    );

                    return (
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <h2 className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-widest" style={{ color: meta?.color }}>
                            <span className="size-1.5 rounded-full" style={{ background: meta?.color }} />
                            {meta?.label}
                            <span className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-muted">
                              {catList.length}
                            </span>
                          </h2>
                          <div className="flex w-full items-center gap-2 sm:w-auto">
                            <button
                              type="button"
                              onClick={() => setOnlyPending((v) => !v)}
                              className={`inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border px-2.5 font-mono text-[10.5px] font-semibold transition-colors ${
                                onlyPending
                                  ? "border-warn/50 bg-warn/14 text-warn-fg"
                                  : "border-border bg-surface text-muted hover:border-border-strong hover:text-text"
                              }`}
                              title="Tampilkan cuma garapan yang masih ada task belum kelar hari ini"
                            >
                              <span className={`size-1.5 rounded-full ${onlyPending ? "bg-warn" : "bg-faint"}`} />
                              <span>Belum kelar</span>
                            </button>
                            {projects.length >= 4 && (
                              <input
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                                placeholder={
                                  cat === "all"
                                    ? "Cari garapan…"
                                    : `Cari di ${CAT_META.find((m) => m.key === cat)?.label.toLowerCase()}…`
                                }
                                className="input-well min-h-8 min-w-0 flex-1 px-3 text-xs sm:w-44 sm:flex-none"
                              />
                            )}
                          </div>
                        </div>
                        {/* Mobile / Tablet: 1 kolom rapi */}
                        <div className="space-y-4 xl:hidden">{catList.map(renderCard)}</div>
                        {/* Desktop XL: 2 kolom masonry rapat & seimbang */}
                        <div className="hidden items-start gap-4 xl:grid xl:grid-cols-2">
                          <div className="min-w-0 space-y-4">{leftCol.map(renderCard)}</div>
                          <div className="min-w-0 space-y-4">{rightCol.map(renderCard)}</div>
                        </div>
                        {catList.length === 0 && (
                          <BezelCard tilt={false} coreClassName="py-8 text-center text-sm text-faint">
                            {q.trim() ? `Gak ada yang cocok sama "${q.trim()}".` : "Kosong di jenis ini."}
                          </BezelCard>
                        )}
                      </section>
                    );
                  })()
                )}

                {/* Kalender streak harian inline mobile/tablet */}
                <section className="lg:hidden">
                  <StreakCalendar
                    calendar={calendar}
                    globalStreak={streak}
                    isGuest={isGuest}
                    onRequireAuth={() => openAuth("bot")}
                  />
                </section>

                {/* TGE radar inline mobile */}
                {tgeEvents.length > 0 && (
                  <section className="space-y-2 lg:hidden" data-tge-radar>
                    <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">TGE radar</h2>
                    <TgePanel events={tgeEvents} onDismiss={dismissTge} />
                  </section>
                )}
              </div>

              {/* Right Sticky Command Rail: Kalender Streak Harian + TGE Radar + Sinyal Terbaru */}
              <aside className="hidden lg:block">
                <div className="sticky top-6 space-y-4">
                  <StreakCalendar
                    calendar={calendar}
                    globalStreak={streak}
                    isGuest={isGuest}
                    onRequireAuth={() => openAuth("bot")}
                  />

                  <div data-tge-radar>
                    <TgePanel events={tgeEvents} onDismiss={dismissTge} />
                  </div>

                  {topOppos.length > 0 && (
                    <BezelCard tilt={false} delay={0.18} coreClassName="space-y-3 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
                          <span className="dot-live !size-[6px]" />
                          Sinyal Terbaru
                        </h2>
                        <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-muted">
                          {oppoCount}
                        </span>
                      </div>
                      <AnimatedList
                        items={topOppos}
                        getKey={(o) => o.ids[0]}
                        showGradients={false}
                        gapClassName="space-y-1.5"
                        renderItem={(o) => (
                          <button
                            type="button"
                            onClick={() => setTab("oppo")}
                            className="group block w-full rounded-[11px] border border-transparent bg-well/65 px-3 py-2.5 text-left transition-all hover:border-border-strong hover:bg-surface-2"
                          >
                            <div className="flex items-center gap-1.5">
                              <TierBadge tier={o.tier} size="xs" title={o.tierReason} />
                              {o.questType && (
                                <span
                                  className="inline-flex items-center gap-1 font-mono text-[10px]"
                                  style={{ color: CATEGORY_BY_KEY[o.questType as Category]?.color ?? "var(--faint)" }}
                                >
                                  <span
                                    className="size-1.5 rounded-full"
                                    style={{ background: CATEGORY_BY_KEY[o.questType as Category]?.color ?? "var(--faint)" }}
                                  />
                                  {CATEGORY_BY_KEY[o.questType as Category]?.label ?? o.questType}
                                </span>
                              )}
                            </div>
                            <p className="mt-1.5 truncate text-[13px] font-semibold text-text transition-colors group-hover:text-accent-fg">
                              {o.name || o.title.slice(0, 48)}
                            </p>
                            {o.title && o.name && (
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-muted">{o.title}</p>
                            )}
                          </button>
                        )}
                      />
                      <button
                        type="button"
                        onClick={() => setTab("oppo")}
                        className="btn-secondary min-h-9 w-full text-xs font-semibold text-text"
                      >
                        Buka semua {oppoCount} peluang →
                      </button>
                    </BezelCard>
                  )}
                </div>
              </aside>
            </div>
          ) : tab === "news" ? (
            <NewsPanel isAdmin={Boolean(auth?.workspace?.isAdmin)} />
          ) : tab === "oppo" ? (
            <OpportunitiesPanel initialQuery={oppoInitQ} onChanged={load} onRequireAuth={() => openAuth("bot")} />
          ) : (
            <SettingsPanel onChanged={load} isAdmin={Boolean(auth?.workspace?.isAdmin)} />
          )}
        </TabStage>
      </main>
    </div>
  );
}
