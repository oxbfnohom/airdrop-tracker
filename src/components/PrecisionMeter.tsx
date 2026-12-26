"use client";

import { motion } from "framer-motion";
import { EASE_EXPO } from "./MotionPrimitives";

export interface PrecisionMeterProps {
  label: string;
  valueLabel: string;
  pct: number;
  color?: string;
  statusLabel?: string;
  statusTone?: "done" | "warn" | "accent" | "neutral";
  compact?: boolean;
}

const STATUS_CLS = {
  done: "border-done/35 bg-done/12 text-done-fg",
  warn: "border-warn/35 bg-warn/12 text-warn-fg",
  accent: "border-accent/35 bg-accent/12 text-accent-fg",
  neutral: "border-border bg-surface-2 text-muted",
};

/**
 * Framer Core-Web-Vitals inspired precision metric gauge.
 * Thin recessed track, graduated fill, crisp terminal needle marker, and tabular readout.
 */
export default function PrecisionMeter({
  label,
  valueLabel,
  pct,
  color = "var(--accent)",
  statusLabel,
  statusTone = "neutral",
  compact = false,
}: PrecisionMeterProps) {
  const clamped = Math.max(0, Math.min(100, pct));

  return (
    <div className={compact ? "space-y-1.5" : "space-y-2"}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-text">
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <span className="truncate">{label}</span>
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono text-[11px] font-semibold tabular-nums" style={{ color }}>
            {valueLabel}
          </span>
          {statusLabel && (
            <span
              className={`rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider ${STATUS_CLS[statusTone]}`}
            >
              {statusLabel}
            </span>
          )}
        </div>
      </div>

      {/* Precision recessed track with calibrated needle pip */}
      <div className="relative h-[5px] w-full overflow-visible rounded-full bg-surface-2">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${clamped}%` }}
          transition={{ duration: 0.72, ease: EASE_EXPO }}
          className="h-full rounded-full"
          style={{
            background: `linear-gradient(90deg, color-mix(in srgb, ${color} 55%, transparent), ${color})`,
          }}
        />
        <motion.span
          initial={{ left: "0%" }}
          animate={{ left: `${clamped}%` }}
          transition={{ duration: 0.72, ease: EASE_EXPO }}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-[11px] w-[2.5px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            backgroundColor: color,
            boxShadow: `0 0 8px ${color}`,
          }}
        />
      </div>
    </div>
  );
}
