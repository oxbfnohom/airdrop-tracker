"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProjectView } from "@/lib/tracker";
import type { Category, Enrichment } from "@/lib/types";
import { CATEGORY_BY_KEY, CATEGORY_META, CHAINS } from "@/lib/types";
import Badge from "@/components/ui/Badge";
import TierBadge from "@/components/ui/TierBadge";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import Heatmap from "@/components/ui/Heatmap";
import ProgressBar from "@/components/ui/ProgressBar";
import { useToast } from "@/components/ui/Toast";
import EcoAdd from "@/components/EcoAdd";
import ProjectCard from "@/components/ProjectCard";
import { BezelCard } from "@/components/MotionPrimitives";
import { useTheme } from "@/components/ThemeAmbient";
import SpringCheck from "@/components/reactbits/SpringCheck";

interface NewsItem {
  id: number;
  category: string;
  title: string;
  url: string;
  source: string;
  day: string;
  important: number;
}

function parseEnrichment(raw?: string | null): Enrichment | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Enrichment;
  } catch {
    return null;
  }
}

/** Judul berita bersih di layar: link mentah dibuang — kartu ini sendiri nge-link ke pesan aslinya. */
function cleanNewsTitle(t: string): string {
  return t
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  other: "neutral",
};

const inputCls = "input-well min-h-10 px-3.5 py-2 text-[13px]";

export default function ProjectDetailPage() {
  const router = useRouter();
  const [project, setProject] = useState<ProjectView | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [newTask, setNewTask] = useState("");
  const [newTaskLink, setNewTaskLink] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const toast = useToast();
  const { theme } = useTheme();
  const isLight = theme === "light";
  const checkFill = isLight ? "#15803d" : "#10d9a0";
  const checkMark = isLight ? "#ffffff" : "#08090d";

  const id = Number(new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("id") ?? 0);
  const [kids, setKids] = useState<ProjectView[]>([]);
  const [parent, setParent] = useState<ProjectView | null>(null);
  const enr: Enrichment | null = parseEnrichment(project?.enrichment);
  const rawFunding = (enr?.funding ?? "").trim();
  const oppFund = (project?.oppFunding ?? "").trim();
  const isRealFund = (v: string) =>
    Boolean(v) && !/^(unknown|not\s+disclosed|undisclosed|none|n\/a|tba|-|—|\?)\b/i.test(v);
  const fundValue = isRealFund(rawFunding) ? rawFunding : isRealFund(oppFund) ? oppFund : "";
  const hasFunding = Boolean(fundValue);

  const load = useCallback(async () => {
    if (!id) return;
    const [p, n] = await Promise.all([
      fetch(`/api/projects/${id}/view`).then((r) => r.json()),
      fetch(`/api/news?project_id=${id}`).then((r) => r.json()),
    ]);
    if (p.error) {
      setNotFound(true);
      return;
    }
    setProject(p.project ?? null);
    setKids(p.ecosystems ?? []);
    setParent(p.parent ?? null);
    setNews(n.items ?? []);
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling client-side, setState memang post-fetch
    void load();
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);

  async function toggle(taskId: number, _title: string, wasDone: boolean) {
    setBusy(true);
    // Optimistic update instan biar ceklis/unceklis langsung berubah
    setProject((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) => (t.id === taskId ? { ...t, doneToday: !wasDone } : t)),
          }
        : prev,
    );
    try {
      const res = await fetch(`/api/tasks/${taskId}/toggle`, { method: "POST" });
      if (!res.ok) throw new Error("toggle failed");
      await load();
      if (!wasDone) toast("Beres. Kartu TG ke-update.", "done");
    } catch {
      await load();
      toast("Gagal ubah status misi.", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAll(scope: "all" | "once" | "recurring", nextDone: boolean) {
    setBusy(true);
    setProject((prev) =>
      prev
        ? {
            ...prev,
            tasks: prev.tasks.map((t) => {
              const match = scope === "all" || (scope === "once" ? t.freq === "once" : t.freq !== "once");
              return match ? { ...t, doneToday: nextDone } : t;
            }),
          }
        : prev,
    );
    try {
      const res = await fetch(`/api/projects/${id}/tasks/toggle-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: nextDone, scope }),
      });
      if (!res.ok) throw new Error("toggle-all failed");
      await load();
      toast(nextDone ? "Semua misi diceklis! 🎉" : "Semua ceklis dibatalin.", nextDone ? "done" : "info");
    } catch {
      await load();
      toast("Gagal ubah semua misi.", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    await fetch(`/api/projects/${id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTask, freq: "once", link: newTaskLink }),
    });
    setNewTask("");
    setNewTaskLink("");
    await load();
    toast("Misi masuk.", "done");
  }

  async function delTask(taskId: number) {
    await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    await load();
    toast("Misi kehapus.", "info");
  }

  async function rescan() {
    setRescanning(true);
    const data = await fetch(`/api/projects/${id}/rescan`, { method: "POST" }).then((r) => r.json());
    setRescanning(false);
    if (data.ok) {
      toast(`Ketemu ${data.news} berita, ${data.missions} misi.`, "done");
      await load();
    } else {
      toast(data.error ?? "Gagal scan.", "danger");
    }
  }

  async function patch(field: string, value: string) {
    if (field === "channel") {
      await fetch(`/api/projects/${id}/channel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: value }),
      });
    } else {
      await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
    }
    await load();
    toast("Kesimpen.", "done");
  }

  if (notFound) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-muted">Project gak ketemu.</p>
        <button onClick={() => router.push("/app")} className="mt-4 rounded-md border border-border px-4 py-2 text-sm text-muted hover:bg-surface-2 hover:text-text">
          ← balik ke dashboard
        </button>
      </main>
    );
  }

  if (!project) {
    return <main className="mx-auto max-w-3xl px-4 py-16 text-center font-mono text-sm text-faint">loading…</main>;
  }

  const onceTasks = project.tasks.filter((t) => t.freq === "once");
  const dailyTasks = project.tasks.filter((t) => t.freq !== "once");
  const doneOnce = onceTasks.filter((t) => t.doneToday).length;
  const pct = onceTasks.length ? Math.round((doneOnce / onceTasks.length) * 100) : 0;
  const tgeDays = project.tge_date
    ? Math.ceil((new Date(project.tge_date + "T00:00:00").getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
    : null;

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          onClick={() => router.push("/app?tab=today")}
          className="btn-secondary min-h-8 rounded-full px-3 py-1 font-mono text-[11px] text-muted hover:text-text"
        >
          ← semua garapan
        </button>
        <div className="flex items-center gap-1.5">
          {project.url && (
            <>
              <button
                type="button"
                onClick={() => {
                  const href = /^https?:\/\//i.test(project.url) ? project.url : `https://${project.url}`;
                  void navigator.clipboard?.writeText(href);
                  toast(`Link ${project.name} ke-copy.`, "done");
                }}
                className="btn-secondary min-h-8 rounded-full px-3 py-1 font-mono text-[11px] text-muted hover:text-text"
              >
                Salin URL
              </button>
              <a
                href={/^https?:\/\//i.test(project.url) ? project.url : `https://${project.url}`}
                target="_blank"
                rel="noreferrer"
                className="btn-pill-link"
              >
                <span>Buka situs</span>
                <span className="btn-pill-orb">
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M7 17 17 7M9 7h8v8" />
                  </svg>
                </span>
              </a>
            </>
          )}
          <button
            type="button"
            onClick={() => setConfirmDel(true)}
            title="Hapus garapan permanen"
            aria-label={`Hapus ${project.name}`}
            className="group/trash relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-danger/35 bg-danger/12 text-danger transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:border-danger/65 hover:bg-danger/22 hover:shadow-[0_0_16px_-3px_rgba(244,63,94,0.58)] active:scale-95"
          >
            <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="overflow-visible">
              <g className="origin-[19px_6px] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/trash:-translate-y-[1.4px] group-hover/trash:rotate-[14deg]">
                <path d="M3 6h18" />
                <path d="M8.5 6V4.2A1.7 1.7 0 0 1 10.2 2.5h3.6a1.7 1.7 0 0 1 1.7 1.7V6" />
              </g>
              <path d="M5.5 6.5 6.6 19.3A2.2 2.2 0 0 0 8.8 21.3h6.4a2.2 2.2 0 0 0 2.2-2l1.1-12.8" fill="currentColor" fillOpacity="0.14" />
              <path d="M10 11v6.2M14 11v6.2" />
            </svg>
          </button>
        </div>
      </div>

      {/* anak ekosistem — kasih konteks induknya biar gak nyasar */}
      {parent && (
        <p className="font-mono text-[11px] text-faint">
          ↳ bagian dari{" "}
          <a href={`/project?id=${parent.id}`} className="text-muted transition-colors hover:text-accent">
            {parent.name}
          </a>
        </p>
      )}

      {/* header */}
      <BezelCard tilt={false} glow="hero" coreClassName="hero-command-core space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={project.url}
            target="_blank"
            rel="noreferrer"
            className="font-display text-[26px] font-extrabold leading-tight tracking-[-0.035em] text-text hover:text-accent-fg"
          >
            {project.name}
          </a>
          {project.tier && (
            <TierBadge tier={project.tier} size="md" title={project.tierReason || "Tier gabungan: funding, X, & komentar 3 grup Telegram"} />
          )}
          {project.parent_id ? (
            <Badge>{CATEGORY_BY_KEY[project.category]?.label ?? project.category}</Badge>
          ) : (
            <label
              className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] transition-colors hover:border-border-strong"
              style={{ color: CATEGORY_BY_KEY[project.category]?.color ?? "var(--tier-c)" }}
              title="Klik buat ubah kategori garapan"
            >
              <span
                className="size-1.5 rounded-full"
                style={{ background: CATEGORY_BY_KEY[project.category]?.color ?? "var(--tier-c)" }}
              />
              <span>{CATEGORY_BY_KEY[project.category]?.label ?? project.category}</span>
              <span className="opacity-65">▾</span>
              <select
                aria-label="Ubah kategori garapan"
                value={project.category}
                onChange={(e) => void patch("category", e.target.value as Category)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              >
                {CATEGORY_META.map((m) => (
                  <option key={m.key} value={m.key} className="bg-surface text-text">
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {hasFunding ? (
            <Badge tone="accent" title={fundValue}>
              {fundValue.length > 26 ? fundValue.slice(0, 26).replace(/\s+\S*$/, "") + "…" : fundValue}
            </Badge>
          ) : (
            <Badge title="Funding belum ada info">TBA</Badge>
          )}
          {project.chains && <Badge>{project.chains}</Badge>}
          {tgeDays !== null && (
            <Badge tone={tgeDays <= 14 ? "warn" : "neutral"}>TGE {tgeDays >= 0 ? `T-${tgeDays}` : "lewat"}</Badge>
          )}
          {project.oppSources.map((s) => (
            <a
              key={s.link}
              href={s.link}
              target="_blank"
              rel="noreferrer"
              className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-accent/50 hover:text-accent"
              title={`Buka pembahasan di ${s.group}`}
            >
              {s.group} ↗
            </a>
          ))}
        </div>
        {enr?.summary && <p className="text-sm leading-relaxed text-muted">{enr.summary}</p>}
        <div className="flex items-center gap-3">
          <button
            onClick={rescan}
            disabled={rescanning}
            className="btn-secondary px-3.5 py-1.5 text-xs text-muted hover:text-text"
          >
            {rescanning ? "scanning…" : "Scan ulang history grup"}
          </button>
          <span className="font-mono text-[11px] text-faint">
            streak <span className="text-warn">×{project.streakDays}h</span> · {project.doneRatio} hari ini
          </span>
        </div>
      </BezelCard>

      {/* heatmap konsistensi */}
      {project.tasks.length > 0 && (
        <section className="panel flex flex-wrap items-center justify-between gap-3 p-5">
          <Heatmap days={project.activeDays} weeks={26} cell={9} />
          <span className="font-mono text-[11px] text-muted">{project.activeDays.length} hari aktif</span>
        </section>
      )}

      {/* ekosistem */}
      {!project.parent_id && (kids.length > 0 || ["mainnet", "testnet"].includes(project.category)) && (
        <section className="panel space-y-3 p-5">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">
            Ekosistem {kids.length > 0 && <span className="text-muted">({kids.length})</span>}
          </h2>
          <p className="text-[11px] leading-relaxed text-faint">Garapan kecil di dalam {project.name} — masing-masing punya task sendiri; teken Detail di kartunya buat buka.</p>
          <div className="grid items-start gap-3 xl:grid-cols-2">
            {kids.map((k) => (
              <ProjectCard key={k.id} project={k} onChanged={load} />
            ))}
          </div>
          <EcoAdd parent={project} hasKids={kids.length > 0} onAdded={load} />
        </section>
      )}

      {/* info project */}
      {enr && (
        <section className="panel p-5">
          <h2 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">Info project</h2>
          <div className="grid grid-cols-[80px_1fr] gap-x-3 gap-y-1 text-xs">
            <span className="text-faint">Founder</span><span className="text-muted">{enr.founder ?? "-"}</span>
            <span className="text-faint">Funding</span><span className="text-muted">{hasFunding ? rawFunding : "TBA"}</span>
            <span className="text-faint">Investor</span><span className="text-muted">{enr.investors ?? "-"}</span>
            <span className="text-faint">TGE hint</span><span className="text-muted">{enr.tge_hint ?? "-"}</span>
            <span className="text-faint">Risk</span><span className="text-muted">{enr.risk ?? "-"}</span>
            {enr.whitepaper && (
              <>
                <span className="text-faint">Paper</span>
                <a className="text-accent hover:underline" href={enr.whitepaper} target="_blank" rel="noreferrer">
                  {enr.whitepaper.slice(0, 40)}
                </a>
              </>
            )}
            {enr.docs && (
              <>
                <span className="text-faint">Docs</span>
                <a className="text-accent hover:underline" href={enr.docs} target="_blank" rel="noreferrer">
                  {enr.docs.slice(0, 40)}
                </a>
              </>
            )}
            {enr.x && (
              <>
                <span className="text-faint">X</span>
                <a className="text-accent hover:underline" href={enr.x} target="_blank" rel="noreferrer">
                  {enr.x.replace(/^https?:\/\/(www\.)?/, "")}
                </a>
              </>
            )}
          </div>
        </section>
      )}

      {/* sumber data */}
      <section className="panel grid gap-2.5 p-5 text-xs sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-faint">Tanggal TGE</span>
          <input
            type="date"
            defaultValue={project.tge_date ?? ""}
            onChange={(e) => patch("tge_date", e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-faint">RSS blog</span>
          <input
            type="url"
            defaultValue={project.rss_url || ""}
            placeholder="https://project.xyz/feed.xml"
            onBlur={(e) => e.target.value !== (project.rss_url || "") && patch("rss_url", e.target.value)}
            className={inputCls}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] uppercase tracking-widest text-faint">Channel TG</span>
          <input
            type="text"
            defaultValue={project.tgChannel ?? ""}
            placeholder="kosong = auto dari handle X"
            onBlur={(e) => e.target.value !== (project.tgChannel ?? "") && patch("channel", e.target.value)}
            className={inputCls}
          />
        </label>
      </section>

      {/* misi */}
      <section className="panel space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">
            Misi {onceTasks.length > 0 && <span className="text-muted">({doneOnce}/{onceTasks.length})</span>}
          </h2>
          {project.tasks.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleAll("all", project.tasks.some((t) => !t.doneToday))}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10.5px] font-semibold transition-all duration-200 active:scale-95 disabled:opacity-55 ${
                project.tasks.some((t) => !t.doneToday)
                  ? "border-done/35 bg-done/10 text-done-fg hover:border-done/65 hover:bg-done/20 hover:shadow-[0_0_12px_-3px_rgba(16,217,160,0.45)]"
                  : "border-border bg-well text-muted hover:border-border-strong hover:text-text"
              }`}
            >
              {project.tasks.some((t) => !t.doneToday) ? "✓✓ Ceklis semua misi" : "↺ Batal semua ceklis"}
            </button>
          )}
        </div>
        {onceTasks.length > 0 && <ProgressBar pct={pct} tone={pct === 100 ? "done" : "accent"} />}

        {onceTasks.length > 0 && (
          <ul className="space-y-1.5">
            {onceTasks.map((t) => (
              <li key={t.id} className={`group task-row text-sm ${t.doneToday ? "task-row-done" : ""}`}>
                <SpringCheck
                  boxOnly
                  checked={t.doneToday}
                  disabled={busy}
                  onChange={() => toggle(t.id, t.title, t.doneToday)}
                  fillColor={checkFill}
                  checkColor={checkMark}
                  boxSize={20}
                  boxRadius={7}
                  minRowHeight={20}
                  ariaLabel={t.title}
                />
                {t.link ? (
                  <a
                    href={t.link}
                    target="_blank"
                    rel="noreferrer"
                    className={`min-w-0 flex-1 truncate transition-colors hover:text-accent hover:underline ${t.doneToday ? "task-title-done" : ""}`}
                    title={`Buka tugas: ${t.link}`}
                  >
                    {t.title}
                    <span className="ml-1.5 align-middle font-mono text-[10px] text-tier-a">1×</span>
                    <span className="ml-1.5 align-middle font-mono text-[10px] text-accent">↗</span>
                  </a>
                ) : (
                  <span className={`min-w-0 flex-1 ${t.doneToday ? "task-title-done" : ""}`}>
                    {t.title}
                    <span className="ml-1.5 align-middle font-mono text-[10px] text-tier-a">1×</span>
                  </span>
                )}
                {t.source && (
                  <a
                    href={t.source}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 font-mono text-[11px] text-faint transition-colors hover:text-accent"
                    title="Buka pesan grup yang bahas quest ini"
                    aria-label={`Pesan grup sumber ${t.title}`}
                  >
                    💬
                  </a>
                )}
                {t.onchain === 1 && <span className="font-mono text-[10px] text-accent">{CHAINS[t.chain]?.name ?? t.chain}</span>}
                <button onClick={() => delTask(t.id)} className="text-xs text-faint opacity-60 hover:text-danger group-hover:opacity-100" aria-label={`Hapus misi ${t.title}`}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        {dailyTasks.length > 0 && (
          <div className="border-t border-border pt-3">
            <p className="mb-1.5 font-mono text-[10px] uppercase tracking-widest text-faint">Rutin</p>
            <ul className="space-y-1.5">
              {dailyTasks.map((t) => (
                <li key={t.id} className={`task-row text-sm ${t.doneToday ? "task-row-done" : ""}`}>
                  <SpringCheck
                    boxOnly
                    checked={t.doneToday}
                    disabled={busy}
                    onChange={() => toggle(t.id, t.title, t.doneToday)}
                    fillColor={checkFill}
                    checkColor={checkMark}
                    boxSize={20}
                    boxRadius={7}
                    minRowHeight={20}
                    ariaLabel={t.title}
                  />
                  <span className={`min-w-0 flex-1 ${t.doneToday ? "task-title-done" : ""}`}>
                    {t.title}
                    {t.freq === "weekly" && <span className="ml-1.5 align-middle font-mono text-[10px] text-muted">mingguan</span>}
                    {t.streak > 0 && t.freq === "daily" && (
                      <span className="ml-1.5 align-middle font-mono text-[10px] font-bold text-warn">×{t.streak}</span>
                    )}
                  </span>
                  {t.source && (
                    <a
                      href={t.source}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 font-mono text-[11px] text-faint transition-colors hover:text-accent"
                      title="Buka pesan grup yang bahas quest ini"
                      aria-label={`Pesan grup sumber ${t.title}`}
                    >
                      💬
                    </a>
                  )}
                  {t.onchain === 1 && <span className="font-mono text-[10px] text-accent">{CHAINS[t.chain]?.name ?? t.chain}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        <form onSubmit={addTask} className="flex flex-wrap gap-2 text-xs">
          <input
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="+ misi manual…"
            className={`min-w-24 flex-1 ${inputCls}`}
          />
          <input
            value={newTaskLink}
            onChange={(e) => setNewTaskLink(e.target.value)}
            placeholder="link tugas (opsional)"
            className={`min-w-32 flex-1 ${inputCls}`}
          />
          <button className="btn-primary px-4 py-2 text-xs">add</button>
        </form>
      </section>

      {/* berita */}
      <section className="panel space-y-2 p-5">
        <h2 className="font-mono text-[11px] font-semibold uppercase tracking-widest text-faint">
          Berita project ini <span className="text-muted">({news.length})</span>
        </h2>
        {news.length === 0 ? (
          <p className="text-xs leading-relaxed text-faint">
            Belum ada. Begitu ada yang bahas {project.name}, muncul di sini.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {news.map((n) => (
              <li key={n.id}>
                <a
                  href={n.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-start gap-2.5 rounded-[10px] border border-border bg-well p-3 text-sm transition-colors hover:border-border-strong"
                  title={n.source.startsWith("tg:") ? "Buka pesan aslinya di Telegram" : "Buka sumber berita"}
                >
                  <Badge tone={CAT_TONE[n.category] ?? "neutral"}>{n.category}</Badge>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 whitespace-pre-line leading-snug" title={n.title}>
                      {cleanNewsTitle(n.title) || "🔗 pesan (cuma link)"}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-faint">
                      {n.day} · {n.source.replace(/^tg:/, "").slice(0, 40)}
                    </p>
                  </div>
                  <span className="mt-1 shrink-0 font-mono text-[10px] text-faint">↗</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmDel}
        title={`Hapus ${project.name}?`}
        description="Berita & misinya ikut kehapus permanen. Gak bisa dibalikin."
        onCancel={() => setConfirmDel(false)}
        onConfirm={async () => {
          setConfirmDel(false);
          await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
          toast("Kehapus.", "danger");
          router.push("/app?tab=today");
        }}
      />
    </main>
  );
}