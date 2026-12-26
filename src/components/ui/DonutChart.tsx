"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { BezelCard, EASE_EXPO, RollingNumber } from "../MotionPrimitives";

export interface Segment {
  key?: string;
  label: string;
  value: number;
  color: string;
}

function cumulative(segments: Segment[], total: number): Array<{ pct: number; off: number }> {
  let acc = 0;
  return segments.map((s) => {
    const pct = total > 0 ? (s.value / total) * 100 : 0;
    const item = { pct, off: acc };
    acc += pct;
    return item;
  });
}

const GAP = 2.2;

export default function DonutChart({
  title,
  segments,
  activeKey = null,
  onSelect,
  delay = 0,
  className = "",
}: {
  title: string;
  segments: Segment[];
  activeKey?: string | null;
  onSelect?: (key: string) => void;
  delay?: number;
  className?: string;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const total = segments.reduce((n, s) => n + s.value, 0);
  const geo = cumulative(segments, total);

  const activeSeg = hoveredIdx !== null ? segments[hoveredIdx] : null;
  const centerNum = activeSeg ? activeSeg.value : total;
  const centerSub = activeSeg ? activeSeg.label : "aktif";

  return (
    <BezelCard delay={delay} className={`h-full ${className}`} coreClassName="flex h-full flex-col justify-between p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-[13px] font-bold tracking-[-0.02em] text-text">{title}</h3>
        <span className="rounded-full border border-border bg-well/85 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted">
          <RollingNumber value={total} /> total
        </span>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <svg
          viewBox="0 0 42 42"
          className="size-[86px] shrink-0"
          role="img"
          aria-label={`${title} per jenis`}
          onPointerLeave={() => setHoveredIdx(null)}
        >
          <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--surface-2)" strokeWidth="3.8" />
          {segments.map((s, i) => {
            const segLen = Math.max(0, geo[i].pct - GAP);
            const isHovered = hoveredIdx === i;
            const isActive = Boolean(activeKey && s.key === activeKey);
            const dimmed = hoveredIdx !== null && !isHovered;
            return (
              <motion.circle
                key={s.key ?? s.label}
                cx="21"
                cy="21"
                r="15.9155"
                fill="none"
                stroke={s.color}
                strokeWidth={isHovered || isActive ? "4.6" : "3.8"}
                strokeLinecap="round"
                initial={{ strokeDasharray: `0 100`, opacity: 0.4 }}
                animate={{
                  strokeDasharray: `${segLen} ${100 - segLen}`,
                  opacity: dimmed ? 0.34 : 1,
                }}
                transition={{ duration: 0.65, delay: hoveredIdx === null ? delay + 0.08 + i * 0.07 : 0, ease: EASE_EXPO }}
                strokeDashoffset={25 - geo[i].off + GAP / 2}
                onPointerEnter={() => setHoveredIdx(i)}
                onClick={() => s.key && onSelect?.(s.key)}
                className={onSelect && s.key ? "cursor-pointer" : undefined}
              >
                <title>{`${s.label}: ${s.value} (${Math.round(geo[i].pct)}%)`}</title>
              </motion.circle>
            );
          })}
          <text
            x="21"
            y="20.4"
            textAnchor="middle"
            fontSize="7"
            fontWeight="800"
            fill={activeSeg ? activeSeg.color : "var(--text)"}
            fontFamily="var(--font-display), sans-serif"
          >
            {centerNum}
          </text>
          <text
            x="21"
            y="26.2"
            textAnchor="middle"
            fontSize="2.7"
            fontWeight="600"
            fill="var(--faint)"
            fontFamily="var(--font-mono), monospace"
          >
            {centerSub.length > 9 ? centerSub.slice(0, 8) + "…" : centerSub}
          </text>
        </svg>
        <ul className="min-w-0 flex-1 space-y-1.5" onPointerLeave={() => setHoveredIdx(null)}>
          {segments.map((s, i) => {
            const pct = total > 0 ? Math.round((s.value / total) * 100) : 0;
            const isActive = Boolean(activeKey && s.key === activeKey);
            const isHovered = hoveredIdx === i;
            const clickable = Boolean(onSelect && s.key);
            return (
              <li key={s.key ?? s.label}>
                <button
                  type="button"
                  disabled={!clickable}
                  onPointerEnter={() => setHoveredIdx(i)}
                  onClick={() => s.key && onSelect?.(s.key)}
                  className={`block w-full rounded-md px-1.5 py-0.5 text-left transition-colors ${
                    clickable ? "cursor-pointer" : "cursor-default"
                  } ${
                    isActive
                      ? "bg-surface-2/95 ring-1 ring-border-strong"
                      : isHovered
                        ? "bg-surface-2/65"
                        : ""
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: s.color }} />
                    <span
                      className={`truncate font-medium transition-colors ${
                        isActive || isHovered ? "text-text" : "text-muted"
                      }`}
                    >
                      {s.label}
                    </span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-faint">
                      {s.value} · {pct}%
                    </span>
                  </div>
                  <div className="mt-1 h-[2.5px] overflow-hidden rounded-full bg-surface-2">
                    <motion.div
                      className="h-full origin-left rounded-full"
                      style={{ background: s.color }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: pct / 100 }}
                      transition={{ duration: 0.7, delay: delay + 0.14 + i * 0.07, ease: EASE_EXPO }}
                    />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </BezelCard>
  );
}
