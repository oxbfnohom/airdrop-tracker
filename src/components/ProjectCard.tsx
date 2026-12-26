"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import type { ProjectView, TaskView } from "@/lib/tracker";
import type { Category, Enrichment } from "@/lib/types";
import { CATEGORY_BY_KEY, CATEGORY_META, CHAINS, FREQS } from "@/lib/types";
import Badge from "./ui/Badge";
import TierBadge from "./ui/TierBadge";
import ProgressBar from "./ui/ProgressBar";
import Heatmap from "./ui/Heatmap";
import ConfirmDialog from "./ui/ConfirmDialog";
import { useToast } from "./ui/Toast";
import { BezelCard, SPRING_SNAPPY } from "./MotionPrimitives";
import { useTheme } from "./ThemeAmbient";
import SpringCheck from "./reactbits/SpringCheck";
import WarmTooltip from "./reactbits/WarmTooltip";
import KeyReveal from "./reactbits/KeyReveal";
import ShinyText from "./reactbits/ShinyText";

function parseEnrichment(raw?: string | null): Enrichment | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Enrichment;
  } catch {
    return null;
  }
}

function daysUntil(date: string): number {
  return Math.ceil((new Date(date + "T00:00:00").getTime() - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
}

/** Warna "tipe" kartu: sinkron 1-to-1 dengan CATEGORY_META (Garapan ↔ Peluang). */
const TYPE: Record<string, string> = Object.fromEntries(CATEGORY_META.map((m) => [m.key, m.color]));

/** Simbol rarity ala kartu Pokemon: ★ ada TGE, ◆ ada funding, ● baru mulai. */
function rarity(project: ProjectView, hasFunding: boolean): { sym: string; label: string; color: string } {
  if (project.tge_date) return { sym: "★", label: "Rare — TGE kekunci", color: "var(--warn)" };
  if (hasFunding) return { sym: "◆", label: "Uncommon — udah ada funding", color: "var(--tier-b)" };
  return { sym: "●", label: "Common — belum ada funding", color: "var(--tier-c)" };
}

function IconChat() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/** Sculpted animated crimson Trash Can icon (lid lifts & tilts cleanly on hover). */
function IconRedTrash() {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="overflow-visible"
    >
      {/* Hinged lid that tilts open on hover */}
      <g className="origin-[19px_6px] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/trash:-translate-y-[1.4px] group-hover/trash:rotate-[14deg]">
        <path d="M3 6h18" />
        <path d="M8.5 6V4.2A1.7 1.7 0 0 1 10.2 2.5h3.6a1.7 1.7 0 0 1 1.7 1.7V6" />
      </g>
      {/* Sculpted tapered bin body with translucent crimson fill */}
      <path
        d="M5.5 6.5 6.6 19.3A2.2 2.2 0 0 0 8.8 21.3h6.4a2.2 2.2 0 0 0 2.2-2l1.1-12.8"
        fill="currentColor"
        fillOpacity="0.14"
      />
      <path d="M10 11v6.2M14 11v6.2" />
    </svg>
  );
}

function IconCheckAll() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 7 17l-5-5" />
      <path d="m22 10-7.5 7.5L13 16" />
    </svg>
  );
}

function IconUndo() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </svg>
  );
}

function IconArchive() {
  return (
    <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </svg>
  );
}

function TaskRow({ task, busy, onToggle, onDelete }: { task: TaskView; busy: boolean; onToggle: () => void; onDelete: () => void }) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const [justDone, setJustDone] = useState(false);
  const taskLink = task.freq !== "daily" && task.link ? task.link : null;
  const titleBody = (
    <>
      {task.title}
      {task.freq === "once" && <span className="ml-1.5 align-middle font-mono text-[10px] text-tier-a">1×</span>}
      {task.auto && <span className="ml-1.5 align-middle font-mono text-[10px] text-accent">auto</span>}
      {task.freq === "weekly" && <span className="ml-1.5 align-middle font-mono text-[10px] text-muted">mingguan</span>}
      {task.streak > 0 && task.freq === "daily" && (
        <span className="ml-1.5 align-middle font-mono text-[10px] font-bold text-warn">×{task.streak}</span>
      )}
      {taskLink && <span className="ml-1.5 shrink-0 align-middle font-mono text-[10px] text-accent">↗</span>}
    </>
  );

  const handleToggle = () => {
    if (!task.doneToday) {
      setJustDone(true);
      setTimeout(() => setJustDone(false), 400);
    }
    onToggle();
  };

  const fillColor = isLight ? "#0ca678" : "#10d9a0";
  const checkColor = isLight ? "#ffffff" : "#08090d";
  const textColor = task.doneToday ? "var(--done-row-text)" : "var(--text)";

  return (
    <motion.li
      layout="position"
      animate={justDone ? { scale: [1, 1.015, 1] } : { scale: 1 }}
      transition={SPRING_SNAPPY}
      className={`group task-row text-[13px] ${task.doneToday ? "task-row-done" : ""}`}
    >
      {taskLink ? (
        <>
          <SpringCheck
            boxOnly
            checked={task.doneToday}
            disabled={busy}
            onChange={handleToggle}
            fillColor={fillColor}
            checkColor={checkColor}
            color={textColor}
            boxSize={20}
            boxRadius={7}
            minRowHeight={20}
            ariaLabel={task.title}
            title={task.doneToday ? "Klik buat batalin" : "Klik = beres"}
          />
          <a
            href={taskLink}
            target="_blank"
            rel="noreferrer"
            className={`min-w-0 flex-1 truncate leading-snug transition-colors hover:text-accent hover:underline ${
              task.doneToday ? "task-title-done" : "text-text"
            }`}
            title={`Buka tugas: ${taskLink}`}
          >
            {titleBody}
          </a>
        </>
      ) : (
        <SpringCheck
          checked={task.doneToday}
          disabled={busy}
          onChange={handleToggle}
          label={titleBody}
          fillColor={fillColor}
          checkColor={checkColor}
          color={textColor}
          boxSize={20}
          boxRadius={7}
          fontSize={13}
          minRowHeight={22}
          doneOpacity={0.94}
          strike="left"
          ariaLabel={task.title}
          title={task.doneToday ? "Klik buat batalin" : "Klik = beres"}
          className="min-w-0 flex-1"
        />
      )}
      {task.onchain === 1 && (
        <WarmTooltip content="Dicek otomatis on-chain tiap 30 menit">
          <span className="shrink-0 rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-muted">
            {CHAINS[task.chain]?.name ?? task.chain}
          </span>
        </WarmTooltip>
      )}
      {task.source && (
        <WarmTooltip content="Buka pesan grup sumber quest ini">
          <a
            href={task.source}
            target="_blank"
            rel="noreferrer"
            className="grid size-6 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-accent"
            aria-label={`Pesan grup sumber ${task.title}`}
          >
            <IconChat />
          </a>
        </WarmTooltip>
      )}
      <WarmTooltip content="Hapus task">
        <button
          onClick={onDelete}
          className="grid size-6 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-all hover:bg-surface-2 hover:text-danger focus:opacity-100 group-hover:opacity-100"
          aria-label={`Hapus task ${task.title}`}
        >
          <IconClose />
        </button>
      </WarmTooltip>
    </motion.li>
  );
}

/** Klik nama garapan = langsung ke link garapan-nya (tab baru); gak ada url → ke halaman detail. */
function projectHref(p: ProjectView): string {
  const ext = (p.url ?? "").trim();
  return ext ? (/^https?:\/\//i.test(ext) ? ext : `https://${ext}`) : `/project?id=${p.id}`;
}

export default function ProjectCard({
  project,
  ecoCount = 0,
  onChanged,
}: {
  project: ProjectView;
  /** jumlah ekosistem aktif (sub-garapan) di dalam project ini — 0 = gak tampil */
  ecoCount?: number;
  onChanged: () => void | Promise<void>;
}) {
  const [busyTaskIds, setBusyTaskIds] = useState<Record<number, boolean>>({});
  const [optimisticDone, setOptimisticDone] = useState<Record<number, boolean>>({});
  const [confirmDel, setConfirmDel] = useState(false);
  const [newTask, setNewTask] = useState("");
  const [newFreq, setNewFreq] = useState("daily");
  const [newOnchain, setNewOnchain] = useState(false);
  const [newChain, setNewChain] = useState("");
  const [newLink, setNewLink] = useState("");
  const [reffEdit, setReffEdit] = useState(false);
  const [reffDraft, setReffDraft] = useState("");
  const [catBusy, setCatBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const toast = useToast();

  // Sinkronkan optimistic override begitu data server terbaru datang
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reconcile optimistic state with fresh server snapshot
    setOptimisticDone((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const next: Record<number, boolean> = {};
      for (const [idStr, val] of Object.entries(prev)) {
        const tid = Number(idStr);
        const srv = project.tasks.find((t) => t.id === tid);
        // pertahankan override hanya selama request masih in-flight
        if (busyTaskIds[tid] && srv && srv.doneToday !== val) next[tid] = val;
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [project.tasks, busyTaskIds]);

  const effectiveTasks = project.tasks.map((t) =>
    t.id in optimisticDone ? { ...t, doneToday: optimisticDone[t.id] } : t,
  );

  const enr: Enrichment | null = parseEnrichment(project.enrichment);
  const rawFunding = (enr?.funding ?? "").trim();
  const oppFund = (project.oppFunding ?? "").trim();
  const isRealFund = (v: string) =>
    Boolean(v) && !/^(unknown|not\s+disclosed|undisclosed|none|n\/a|tba|-|—|\?)\b/i.test(v);
  const fundValue = isRealFund(rawFunding) ? rawFunding : isRealFund(oppFund) ? oppFund : "";
  const hasFunding = Boolean(fundValue);
  const shortFunding = fundValue.length > 18 ? fundValue.slice(0, 18).replace(/\s+\S*$/, "") + "…" : fundValue;
  const type = TYPE[project.category] ?? TYPE.other;
  const rare = rarity(project, hasFunding);
  const pending = effectiveTasks.filter((t) => !t.doneToday);
  const totalCount = effectiveTasks.length;
  const doneCount = totalCount - pending.length;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const tgeDays = project.tge_date ? daysUntil(project.tge_date) : null;

  async function toggle(task: TaskView) {
    if (busyTaskIds[task.id]) return;
    const nextDone = !task.doneToday;
    // Update UI 0ms seketika biar ceklis/unceklis langsung responsif
    setOptimisticDone((prev) => ({ ...prev, [task.id]: nextDone }));
    setBusyTaskIds((prev) => ({ ...prev, [task.id]: true }));
    try {
      const res = await fetch(`/api/tasks/${task.id}/toggle`, { method: "POST" });
      if (!res.ok) throw new Error("toggle failed");
      const data = await res.json().catch(() => null);
      if (data && typeof data.doneToday === "boolean") {
        setOptimisticDone((prev) => ({ ...prev, [task.id]: data.doneToday }));
      }
      await onChanged();
      if (nextDone) {
        toast(pending.length === 1 ? `${project.name} kelar semua hari ini.` : "Beres. Kartu TG ke-update.", "done");
      }
    } catch {
      // Balikin jika request gagal
      setOptimisticDone((prev) => {
        const copy = { ...prev };
        delete copy[task.id];
        return copy;
      });
      toast("Gagal ubah status task.", "danger");
    } finally {
      setBusyTaskIds((prev) => {
        const copy = { ...prev };
        delete copy[task.id];
        return copy;
      });
    }
  }

  async function toggleAllTasks() {
    if (bulkBusy || totalCount === 0) return;
    const nextDone = pending.length > 0;
    const batchOverride: Record<number, boolean> = {};
    for (const t of project.tasks) batchOverride[t.id] = nextDone;
    setOptimisticDone((prev) => ({ ...prev, ...batchOverride }));
    setBulkBusy(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/tasks/toggle-all`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ done: nextDone, scope: "all" }),
      });
      if (!res.ok) throw new Error("toggle-all failed");
      await onChanged();
      toast(
        nextDone ? `Semua misi ${project.name} diceklis! 🎉` : `Semua ceklis ${project.name} dibatalin.`,
        nextDone ? "done" : "info",
      );
    } catch {
      setOptimisticDone({});
      toast("Gagal ubah semua misi.", "danger");
    } finally {
      setBulkBusy(false);
      setOptimisticDone({});
    }
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    await fetch(`/api/projects/${project.id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: newTask, freq: newFreq, onchain: newOnchain, chain: newChain, link: newLink }),
    });
    setNewTask("");
    setNewOnchain(false);
    setNewChain("");
    setNewLink("");
    onChanged();
    toast("Task masuk.", "done");
  }

  async function saveReff(e: React.FormEvent) {
    e.preventDefault();
    await fetch(`/api/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ referral: reffDraft.trim() }),
    });
    setReffEdit(false);
    onChanged();
    toast("Reff kesimpen.", "done");
  }

  async function delTask(taskId: number) {
    await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    onChanged();
    toast("Task kehapus.", "info");
  }

  // quest grinding discord — yang nambahin user sendiri (cuma beberapa garapan yang butuh)
  async function addGrind() {
    await fetch(`/api/projects/${project.id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Grinding Discord min 3 jam", freq: "daily" }),
    });
    onChanged();
    toast("Quest grinding Discord masuk.", "done");
  }

  async function changeCategory(nextCat: Category) {
    if (catBusy || nextCat === project.category || project.parent_id) return;
    setCatBusy(true);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: nextCat }),
      });
      if (!res.ok) throw new Error("patch failed");
      await onChanged();
      toast(`${project.name} pindah ke ${CATEGORY_BY_KEY[nextCat]?.label ?? nextCat}.`, "done");
    } catch {
      toast("Gagal ganti kategori.", "danger");
    } finally {
      setCatBusy(false);
    }
  }

  async function setStatus(status: string, msg: string) {    await fetch(`/api/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    onChanged();
    toast(msg, "done");
  }

  return (
    <BezelCard
      layout
      variant={pending.length === 0 ? "done" : "default"}
      coreClassName="p-4 sm:p-5"
    >
      <div className="space-y-3.5">
        {/* Clean 2-row studio header */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {project.parent_id ? (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em]"
                  style={{ color: type }}
                >
                  <span className="size-1.5 rounded-full" style={{ background: type }} />
                  {CATEGORY_BY_KEY[project.category]?.label ?? project.category}
                </span>
              ) : (
                <WarmTooltip content="Klik buat pindahin kategori garapan ini">
                  <label
                    className={`relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.12em] transition-colors hover:border-border-strong ${
                      catBusy ? "opacity-60" : ""
                    }`}
                    style={{ color: type }}
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: type }} />
                    <span>{CATEGORY_BY_KEY[project.category]?.label ?? project.category}</span>
                    <svg
                      width={9}
                      height={9}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className="opacity-65"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                    <select
                      aria-label={`Ubah kategori ${project.name}`}
                      value={project.category}
                      disabled={catBusy}
                      onChange={(e) => void changeCategory(e.target.value as Category)}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    >
                      {CATEGORY_META.map((m) => (
                        <option key={m.key} value={m.key} className="bg-surface text-text">
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </WarmTooltip>
              )}
              {project.tier && (
                <WarmTooltip content={project.tierReason || "Tier gabungan: funding, X, & komentar 3 grup Telegram"}>
                  <TierBadge tier={project.tier} size="xs" />
                </WarmTooltip>
              )}
              {!project.parent_id && (project.category === "mainnet" || project.category === "testnet") && (
                <WarmTooltip
                  content={
                    ecoCount > 0
                      ? `${ecoCount} ekosistem aktif di dalam garapan ini — buka Detail`
                      : "Belum ada ekosistem — buka Detail buat nambahin"
                  }
                >
                  <a
                    href={`/project?id=${project.id}`}
                    className="rounded-full border border-border bg-well px-2 py-0.5 font-mono text-[9.5px] text-faint transition-colors hover:border-border-strong hover:text-text"
                  >
                    {ecoCount} eco
                  </a>
                </WarmTooltip>
              )}
              {(() => {
                const grind = project.tasks.some((t) => /grinding discord/i.test(t.title));
                const real =
                  project.tasks.some((t) => !/grinding discord|daily task|daily check-in|quest harian/i.test(t.title)) ||
                  project.category === "testnet" ||
                  project.category === "mainnet";
                if (grind && real) {
                  return (
                    <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-accent" title="Grinding Discord jalan buat poin ekstra — misi utama udah masuk">
                      + discord
                    </span>
                  );
                }
                if (grind && !real) {
                  return (
                    <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-warn-fg" title="Belum ada misi beneran — grinding Discord dulu min 3 jam/hari">
                      grind discord
                    </span>
                  );
                }
                return null;
              })()}
            </div>

            <WarmTooltip content={hasFunding ? `Funding: ${fundValue}` : "Funding belum diumumkan"}>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                  hasFunding
                    ? "border-done/30 bg-done/12 text-done-fg"
                    : "border-border bg-well text-faint"
                }`}
              >
                {hasFunding ? shortFunding : "FUND TBA"}
              </span>
            </WarmTooltip>
          </div>

          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <a
                href={projectHref(project)}
                target={project.url ? "_blank" : undefined}
                rel={project.url ? "noreferrer noopener" : undefined}
                className="group/title flex min-w-0 items-center gap-1.5 font-display text-[19.5px] font-extrabold leading-snug tracking-[-0.03em] text-text transition-colors hover:text-accent-fg"
                title={project.url ? `Buka situs ${project.name} ↗` : "Buka detail garapan"}
              >
                <span className="truncate">{project.name}</span>
                {project.url && (
                  <span className="shrink-0 font-mono text-[11px] text-faint opacity-55 transition-all group-hover/title:translate-x-0.5 group-hover/title:-translate-y-0.5 group-hover/title:text-accent group-hover/title:opacity-100">
                    ↗
                  </span>
                )}
              </a>
              {project.url && (
                <WarmTooltip content="Salin link situs garapan">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(projectHref(project));
                      toast(`Link ${project.name} ke-copy.`, "done");
                    }}
                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-faint opacity-0 transition-all hover:bg-surface-2 hover:text-text focus:opacity-100 group-hover:opacity-100 sm:opacity-50 sm:hover:opacity-100"
                    aria-label={`Salin link ${project.name}`}
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="9" y="9" width="13" height="13" rx="2" />
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                    </svg>
                  </button>
                </WarmTooltip>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {project.streakDays > 0 && (
                <span className="rounded-md bg-warn/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warn-fg">
                  ×{project.streakDays}h
                </span>
              )}
              {pending.length === 0 ? (
                <span className="task-done-pill">
                  <ShinyText color="var(--done-fg)" shineColor="var(--shiny-done)" speedSec={3.6}>
                    ✓ Beres
                  </ShinyText>
                </span>
              ) : (
                <span className="rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-warn-fg">
                  {totalCount > 0 ? `${doneCount}/${totalCount}` : `${pending.length} belum`}
                </span>
              )}
            </div>
          </div>

          {(project.chains || tgeDays !== null || project.oppSources.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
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
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-muted transition-colors hover:border-accent/50 hover:text-accent-fg"
                  title={
                    s.replies
                      ? `Dibahas di ${s.group} · ${s.msgs ?? 1} post · ${s.replies} komentar — klik buka Telegram`
                      : `Buka pembahasan di ${s.group}`
                  }
                >
                  <span>{s.group}</span>
                  {typeof s.replies === "number" && s.replies >= 10 && (
                    <span className="text-[9px] text-faint">· {s.replies}</span>
                  )}
                  <span>↗</span>
                </a>
              ))}
            </div>
          )}
        </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2.5">
          <ProgressBar pct={pct} tone={pct === 100 ? "done" : "accent"} className="flex-1" />
          <span
            className={`shrink-0 font-mono text-[10.5px] font-semibold tabular-nums ${
              pct === 100 ? "text-done-fg" : "text-muted"
            }`}
          >
            {pct}%
          </span>
        </div>

        {/* Checklist batch-action header: 1-klik Ceklis semua / Batal semua */}
        {totalCount > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.14em] text-faint">
              Checklist · {doneCount}/{totalCount}
            </span>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void toggleAllTasks()}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold transition-all duration-200 active:scale-95 disabled:opacity-55 ${
                pending.length > 0
                  ? "border-done/35 bg-done/10 text-done-fg hover:border-done/65 hover:bg-done/20 hover:shadow-[0_0_12px_-3px_rgba(16,217,160,0.45)]"
                  : "border-border bg-well text-muted hover:border-border-strong hover:text-text"
              }`}
              title={pending.length > 0 ? "Ceklis semua misi di garapan ini sekaligus" : "Batalkan semua ceklis di garapan ini"}
            >
              {pending.length > 0 ? (
                <>
                  <IconCheckAll />
                  <span>{bulkBusy ? "Menyimpan…" : "Ceklis semua"}</span>
                </>
              ) : (
                <>
                  <IconUndo />
                  <span>{bulkBusy ? "Menyimpan…" : "Batal semua"}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* daftar task */}
      <ul className="space-y-1.5">
        {effectiveTasks.map((t) => (
          <TaskRow
            key={t.id}
            task={t}
            busy={Boolean(busyTaskIds[t.id])}
            onToggle={() => toggle(t)}
            onDelete={() => delTask(t.id)}
          />
        ))}
        {effectiveTasks.length === 0 && <li className="text-xs text-faint">Belum ada task, tambah di bawah.</li>}
      </ul>

      {/* tambah task — collapse biar kartu bersih */}
      <details className="text-xs">
        <summary className="w-fit cursor-pointer font-mono text-[11px] text-faint transition-colors hover:text-accent">
          + task baru
        </summary>
        <form onSubmit={addTask} className="mt-2 flex flex-wrap gap-1.5">
          <input
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="nama task…"
            className="input-well min-w-24 flex-1 px-2.5 py-1.5"
          />
          <input
            value={newLink}
            onChange={(e) => setNewLink(e.target.value)}
            placeholder="link tugas (opsional)"
            className="input-well min-w-32 flex-1 px-2.5 py-1.5"
          />
          <select value={newFreq} onChange={(e) => setNewFreq(e.target.value)} className="input-well px-2 py-1.5 font-mono" aria-label="Frekuensi">
            {FREQS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1 text-muted">
            <input type="checkbox" checked={newOnchain} onChange={(e) => setNewOnchain(e.target.checked)} className="accent-accent" />
            on-chain
          </label>
          {newOnchain && (
            <select value={newChain} onChange={(e) => setNewChain(e.target.value)} className="input-well px-2 py-1.5 font-mono" aria-label="Chain">
              <option value="">chain?</option>
              {Object.entries(CHAINS)
                .filter(([, m]) => m.etherscanId !== null)
                .map(([id, m]) => (
                  <option key={id} value={id}>
                    {m.name}
                  </option>
                ))}
            </select>
          )}
          <button className="btn-secondary px-3 py-1.5 text-xs">add</button>
          <button
            type="button"
            onClick={addGrind}
            disabled={project.tasks.some((t) => /grinding discord/i.test(t.title))}
            className="rounded-[9px] border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-warn-fg transition-colors hover:bg-warn/20 disabled:cursor-not-allowed disabled:opacity-40"
            title="Nambahin quest harian grinding Discord min 3 jam — buat garapan yang emang butuh"
          >
            + grind discord
          </button>
        </form>
      </details>

      {/* reff sendiri — row khusus: teken = salin, ✎ = ganti, kosong = taruh */}
      {reffEdit ? (
        <form onSubmit={saveReff} className="flex gap-1.5">
          <input
            value={reffDraft}
            onChange={(e) => setReffDraft(e.target.value)}
            placeholder="link / kode reff lo…"
            autoFocus
            className="input-well min-w-0 flex-1 px-2.5 py-1.5 text-xs"
          />
          <button className="btn-secondary px-2.5 py-1.5 font-mono text-[11px]">
            simpan
          </button>
          <button
            type="button"
            onClick={() => setReffEdit(false)}
            className="btn-secondary px-2.5 py-1.5 font-mono text-[11px] text-faint"
          >
            batal
          </button>
        </form>
      ) : project.referral ? (
        <div className="flex items-center gap-1.5">
          <KeyReveal
            value={project.referral}
            label="reff"
            prefix={14}
            suffix={6}
            defaultMasked={project.referral.length > 26}
            onCopied={() => toast("Reff ke-copy. Tinggal paste.", "done")}
          />
          <WarmTooltip content="Ganti reff">
            <button
              type="button"
              onClick={() => {
                setReffDraft(project.referral);
                setReffEdit(true);
              }}
              className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-[9px] border border-border bg-well text-xs text-faint transition-colors hover:border-border-strong hover:text-accent"
              aria-label="Ganti reff"
            >
              ✎
            </button>
          </WarmTooltip>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 rounded-[10px] border border-border bg-well px-2.5 py-1.5">
          <span className="shrink-0 font-mono text-[10px] font-bold uppercase tracking-widest text-faint">reff</span>
          <button
            type="button"
            onClick={() => {
              setReffDraft("");
              setReffEdit(true);
            }}
            className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-[10px] text-faint transition-colors hover:text-accent"
            title="Taruh link/kode referral lo di sini"
          >
            taruh reff lo di sini ＋
          </button>
        </div>
      )}

      {/* heatmap + info kartu diramping: satu baris kanan */}
      {project.tasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
          <Heatmap days={project.activeDays} weeks={10} cell={7} />
          <span className="ml-auto flex shrink-0 items-center gap-2 font-mono text-[10px] text-faint">
            <span>{project.activeDays.length} hari</span>
            <span>No.{String(project.id).padStart(3, "0")}</span>
            <WarmTooltip content={rare.label}>
              <span className="cursor-default text-xs font-bold" style={{ color: rare.color }}>
                {rare.sym}
              </span>
            </WarmTooltip>
          </span>
        </div>
      )}

      {/* aksi project: selesai, arsip, ikon tong sampah merah + tombol Detail */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-border/80 pt-2.5 font-mono text-[11px]">
        <button
          onClick={() => setStatus("done", "Selesai, keluar dari garapan.")}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[10px] border border-transparent px-2.5 text-faint transition-colors hover:border-done/30 hover:bg-done/10 hover:text-done-fg"
          title="Tandai selesai (keluar dari garapan aktif)"
        >
          <span>✓</span>
          <span>selesai</span>
        </button>
        <button
          onClick={() => setStatus("archived", "Ke arsip.")}
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[10px] border border-transparent px-2.5 text-faint transition-colors hover:border-border hover:bg-surface-2 hover:text-text"
          title="Arsip (sembunyiin dari garapan, data tetap ada)"
        >
          <IconArchive />
          <span>arsip</span>
        </button>
        <WarmTooltip content="Hapus garapan permanen">
          <button
            type="button"
            onClick={() => setConfirmDel(true)}
            className="group/trash relative grid size-8 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-danger/35 bg-danger/12 text-danger transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:border-danger/65 hover:bg-danger/22 hover:shadow-[0_0_16px_-3px_rgba(244,63,94,0.58)] active:scale-95"
            aria-label={`Hapus ${project.name}`}
          >
            <IconRedTrash />
          </button>
        </WarmTooltip>
        <a
          href={`/project?id=${project.id}`}
          className="btn-pill-link ml-auto shrink-0 font-sans"
          title="Buka detail project"
        >
          <span>Detail</span>
          <span className="btn-pill-orb">
            <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </span>
        </a>
      </div>
      </div>

      <ConfirmDialog
        open={confirmDel}
        title={`Hapus ${project.name}?`}
        description="Berita & misinya ikut kehapus permanen. Gak bisa dibalikin."
        onCancel={() => setConfirmDel(false)}
        onConfirm={async () => {
          setConfirmDel(false);
          await fetch(`/api/projects/${project.id}`, { method: "DELETE" });
          onChanged();
          toast("Kehapus.", "danger");
        }}
      />
    </BezelCard>
  );
}