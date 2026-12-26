"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { WorkspaceCalendar } from "@/lib/tracker";
import { BezelCard, EASE_EXPO, RollingNumber, SPRING_SNAPPY } from "../MotionPrimitives";
import FocusBeam from "./FocusBeam";

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const DAY_LONG = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function ymd(year: number, monthIdx: number, date: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
}

function todayYmd(): string {
  const now = new Date();
  return ymd(now.getFullYear(), now.getMonth(), now.getDate());
}

function formatDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return `${DAY_LONG[dt.getDay()]}, ${d} ${MONTH_SHORT[(m || 1) - 1]} ${y}`;
}

function levelForTasks(tasks: number): 0 | 1 | 2 | 3 {
  if (tasks <= 0) return 0;
  if (tasks <= 2) return 1;
  if (tasks <= 5) return 2;
  return 3;
}

interface CalCell {
  key: string;
  dateNum: number;
  inMonth: boolean;
  isFuture: boolean;
  isToday: boolean;
  tasks: number;
  projects: number;
  names: string[];
  level: 0 | 1 | 2 | 3;
  prevActive: boolean;
  nextActive: boolean;
}

export default function StreakCalendar({
  calendar,
  globalStreak = 0,
  isGuest = false,
  onRequireAuth,
  delay = 0.08,
}: {
  calendar: WorkspaceCalendar;
  globalStreak?: number;
  isGuest?: boolean;
  onRequireAuth?: () => void;
  delay?: number;
}) {
  const today = useMemo(() => todayYmd(), []);
  const now = useMemo(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  }, []);

  const [view, setView] = useState<{ year: number; month: number }>(() => ({
    year: now.year,
    month: now.month,
  }));
  const [selectedDay, setSelectedDay] = useState<string>(today);
  const [hoverDay, setHoverDay] = useState<string | null>(null);

  const isCurrentMonth = view.year === now.year && view.month === now.month;
  const todayEntry = calendar.days[today];
  const todayActive = Boolean(todayEntry && todayEntry.tasks > 0);
  const displayStreak = Math.max(calendar.activeStreak, globalStreak);

  function shiftMonth(delta: number) {
    let nextYear = view.year;
    let nextMonth = view.month + delta;
    if (nextMonth < 0) {
      nextMonth = 11;
      nextYear -= 1;
    } else if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    // Jangan lewati bulan berjalan
    if (nextYear > now.year || (nextYear === now.year && nextMonth > now.month)) return;
    setView({ year: nextYear, month: nextMonth });
    setHoverDay(null);
    if (nextYear === now.year && nextMonth === now.month) {
      setSelectedDay(today);
    } else {
      const prefix = `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}-`;
      const lastActive = Object.keys(calendar.days)
        .filter((d) => d.startsWith(prefix))
        .sort()
        .pop();
      setSelectedDay(lastActive ?? ymd(nextYear, nextMonth, 1));
    }
  }

  const { cells, monthActiveDays, monthTasks, elapsedDaysInMonth } = useMemo(() => {
    const firstOfMonth = new Date(view.year, view.month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Senin = 0
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const prevMonthDays = new Date(view.year, view.month, 0).getDate();
    const totalSlots = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    let activeCount = 0;
    let taskSum = 0;

    const raw: Array<{ key: string; dateNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < totalSlots; i++) {
      if (i < startOffset) {
        const d = prevMonthDays - startOffset + i + 1;
        const pm = view.month === 0 ? 11 : view.month - 1;
        const py = view.month === 0 ? view.year - 1 : view.year;
        raw.push({ key: ymd(py, pm, d), dateNum: d, inMonth: false });
      } else if (i < startOffset + daysInMonth) {
        const d = i - startOffset + 1;
        raw.push({ key: ymd(view.year, view.month, d), dateNum: d, inMonth: true });
      } else {
        const d = i - startOffset - daysInMonth + 1;
        const nm = view.month === 11 ? 0 : view.month + 1;
        const ny = view.month === 11 ? view.year + 1 : view.year;
        raw.push({ key: ymd(ny, nm, d), dateNum: d, inMonth: false });
      }
    }

    const built: CalCell[] = raw.map((slot, idx) => {
      const entry = calendar.days[slot.key];
      const tasks = entry?.tasks ?? 0;
      const projects = entry?.projects ?? 0;
      const names = entry?.names ?? [];
      if (slot.inMonth && tasks > 0) {
        activeCount += 1;
        taskSum += tasks;
      }
      const col = idx % 7;
      const prevKey = col > 0 ? raw[idx - 1].key : null;
      const nextKey = col < 6 ? raw[idx + 1].key : null;
      return {
        key: slot.key,
        dateNum: slot.dateNum,
        inMonth: slot.inMonth,
        isFuture: slot.key > today,
        isToday: slot.key === today,
        tasks,
        projects,
        names,
        level: levelForTasks(tasks),
        prevActive: Boolean(prevKey && (calendar.days[prevKey]?.tasks ?? 0) > 0 && tasks > 0),
        nextActive: Boolean(nextKey && (calendar.days[nextKey]?.tasks ?? 0) > 0 && tasks > 0),
      };
    });

    const elapsed = isCurrentMonth ? new Date().getDate() : daysInMonth;
    return {
      cells: built,
      monthActiveDays: activeCount,
      monthTasks: taskSum,
      elapsedDaysInMonth: elapsed,
    };
  }, [calendar.days, isCurrentMonth, today, view.month, view.year]);

  const activeFocusDay = hoverDay ?? selectedDay;
  const focusEntry = calendar.days[activeFocusDay];
  const focusIsToday = activeFocusDay === today;
  const focusIsFuture = activeFocusDay > today;
  const monthPct = elapsedDaysInMonth > 0 ? Math.round((monthActiveDays / elapsedDaysInMonth) * 100) : 0;

  return (
    <div data-streak-calendar className="min-w-0">
      <div
        className={`focus-beam-shell streak-cal-shell ${todayActive ? "streak-cal-lit" : ""}`}
        data-focused={todayActive ? "true" : "false"}
      >
        <FocusBeam radius={19} />
        <BezelCard
          tilt={false}
          delay={delay}
          variant={todayActive ? "done" : "default"}
          className="!p-0 !rounded-[17.5px] !bg-transparent !border-0"
          coreClassName="streak-cal-core space-y-3.5 p-4 !rounded-[17.5px]"
        >
          {/* Top Header: Flame Streak Badge + Rekor Pill */}
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`streak-flame-badge ${displayStreak > 0 ? "is-lit" : ""}`}
                aria-hidden="true"
              >
                <svg
                  width={16}
                  height={16}
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className={displayStreak > 0 ? "streak-flame-svg" : "text-faint"}
                >
                  <path d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z" />
                </svg>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.14em] text-faint">
                  Streak Harian
                </p>
                <p className="mt-0.5 flex items-baseline gap-1 font-display text-[22px] font-extrabold leading-none tracking-[-0.03em] text-text tabular-nums">
                  <RollingNumber value={displayStreak} intro />
                  <span className="text-[12px] font-semibold text-muted">hari</span>
                </p>
              </div>
            </div>

            <div className="flex flex-col items-end gap-1">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold ${
                  todayActive
                    ? "border-done/40 bg-done/14 text-done-fg"
                    : "border-border bg-well/70 text-muted"
                }`}
              >
                <span className={`size-1.5 rounded-full ${todayActive ? "dot-live !size-[5px]" : "bg-faint"}`} />
                {todayActive ? "Nyala hari ini" : isGuest ? "Mode tamu" : "Belum absen"}
              </span>
              {!isGuest && calendar.bestActiveStreak > 0 && (
                <span className="font-mono text-[9.5px] text-faint tabular-nums">
                  Rekor <strong className="text-warn-fg">{calendar.bestActiveStreak}h</strong>
                </span>
              )}
            </div>
          </div>

          {/* Month Navigation Bar */}
          <div className="flex items-center justify-between gap-2 rounded-[11px] border border-border/80 bg-well/65 px-1.5 py-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => shiftMonth(-1)}
              className="grid size-7 cursor-pointer place-items-center rounded-[8px] text-muted transition-colors hover:bg-surface-2 hover:text-text"
              aria-label="Bulan sebelumnya"
            >
              <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </motion.button>

            <div className="flex min-w-0 items-center gap-1.5">
              <span className="font-display text-[12.5px] font-bold tracking-[-0.015em] text-text">
                {MONTH_NAMES[view.month]} {view.year}
              </span>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setView({ year: now.year, month: now.month });
                    setSelectedDay(today);
                  }}
                  className="cursor-pointer rounded-full border border-accent/35 bg-accent/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-accent-fg transition-colors hover:bg-accent/20"
                >
                  Hari ini
                </button>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => shiftMonth(1)}
              disabled={isCurrentMonth}
              className="grid size-7 cursor-pointer place-items-center rounded-[8px] text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="Bulan berikutnya"
            >
              <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </motion.button>
          </div>

          {/* Weekday Labels */}
          <div className="grid grid-cols-7 gap-1 px-0.5 text-center">
            {WEEKDAYS.map((wd) => (
              <span
                key={wd}
                className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-faint"
              >
                {wd}
              </span>
            ))}
          </div>

          {/* Real Calendar Grid */}
          <div
            className="grid grid-cols-7 gap-y-1 gap-x-[3px]"
            role="grid"
            aria-label={`Kalender streak ${MONTH_NAMES[view.month]} ${view.year}`}
            onMouseLeave={() => setHoverDay(null)}
          >
            {cells.map((c) => {
              const isSelected = activeFocusDay === c.key;
              const levelClass =
                c.level === 3
                  ? "streak-cal-l3"
                  : c.level === 2
                    ? "streak-cal-l2"
                    : c.level === 1
                      ? "streak-cal-l1"
                      : "streak-cal-l0";

              return (
                <div
                  key={c.key}
                  className={`relative flex items-center justify-center ${
                    c.prevActive ? "streak-bridge-l" : ""
                  } ${c.nextActive ? "streak-bridge-r" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedDay(c.key)}
                    onMouseEnter={() => setHoverDay(c.key)}
                    className={`streak-cal-cell ${levelClass} ${
                      !c.inMonth ? "is-outside" : ""
                    } ${c.isFuture ? "is-future" : ""} ${
                      c.isToday ? "is-today" : ""
                    } ${isSelected ? "is-selected" : ""}`}
                    aria-label={`${formatDateLabel(c.key)}${c.tasks > 0 ? `, ${c.tasks} task selesai` : ", belum ada aktivitas"}`}
                    aria-pressed={selectedDay === c.key}
                  >
                    <span className="relative z-10 tabular-nums">{c.dateNum}</span>
                    {c.level > 0 && !c.isToday && (
                      <span className="streak-cal-check" aria-hidden="true" />
                    )}
                    {c.isToday && (
                      <span className={`streak-cal-today-dot ${todayActive ? "is-done" : ""}`} aria-hidden="true" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Interactive Selected Day Detail Strip */}
          <div className="min-h-[54px] overflow-hidden rounded-[12px] border border-border/80 bg-well/65 px-3 py-2.5">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeFocusDay}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EASE_EXPO }}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate whitespace-nowrap font-mono text-[9.5px] font-semibold text-text">
                    {formatDateLabel(activeFocusDay).replace(/ \d{4}$/, "")}
                    {focusIsToday && <span className="ml-1 text-accent-fg">· Hari ini</span>}
                  </p>
                  {focusEntry && focusEntry.tasks > 0 ? (
                    <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] font-semibold text-done-fg tabular-nums">
                      {focusEntry.tasks} task · {focusEntry.projects}p
                    </span>
                  ) : (
                    <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] text-faint">
                      {focusIsFuture ? "Mendatang" : "Kosong"}
                    </span>
                  )}
                </div>

                {focusEntry && focusEntry.names.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {focusEntry.names.map((name) => (
                      <span
                        key={name}
                        className="max-w-[125px] truncate rounded-md border border-done/25 bg-done/10 px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-done-fg"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-[10.5px] text-muted">
                    {isGuest
                      ? "Konek Bot Telegram buat rekam streak harian lo."
                      : focusIsFuture
                        ? "Targetin garapan harian tetap nyala."
                        : focusIsToday
                          ? "Ceklis 1 task hari ini biar api streak nyala!"
                          : "Belum ada task ter-log di tanggal ini."}
                  </p>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Month Progress + Compact Intensity Legend */}
          <div className="space-y-2 pt-0.5">
            {!isGuest ? (
              <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted">
                <span className="whitespace-nowrap tabular-nums">
                  <strong className="text-text">{monthActiveDays}</strong>/{elapsedDaysInMonth} aktif
                  {monthTasks > 0 ? ` · ${monthTasks} task` : ""}
                </span>
                <div className="flex shrink-0 items-center gap-1" title="Intensitas task selesai per hari">
                  <span className="text-[9px] text-faint">Sedikit</span>
                  <span className="streak-legend-dot streak-cal-l0" />
                  <span className="streak-legend-dot streak-cal-l1" />
                  <span className="streak-legend-dot streak-cal-l2" />
                  <span className="streak-legend-dot streak-cal-l3" />
                  <span className="text-[9px] text-faint">Rame</span>
                </div>
              </div>
            ) : (
              onRequireAuth && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  transition={SPRING_SNAPPY}
                  onClick={onRequireAuth}
                  className="btn-secondary min-h-8 w-full text-[11px] font-semibold text-text"
                >
                  Konek Bot Telegram &amp; Mulai Streak →
                </motion.button>
              )
            )}
            {!isGuest && (
              <div className="h-[3px] overflow-hidden rounded-full bg-surface-2">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(100, monthPct)}%` }}
                  transition={{ duration: 0.7, ease: EASE_EXPO }}
                  className="h-full rounded-full bg-gradient-to-r from-accent via-warn to-done"
                />
              </div>
            )}
          </div>
        </BezelCard>
      </div>
    </div>
  );
}
