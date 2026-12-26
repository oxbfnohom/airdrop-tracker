"use client";

import { motion } from "framer-motion";

export interface SplitFlapTextProps {
  text: string;
  tone?: "warn" | "neutral" | "done";
  className?: string;
}

/**
 * Mechanical split-flap departure-board countdown tiles inspired by React Bits SplitFlapText.
 * Used for confirmed TGE countdown indicators (e.g. T-3H, HARI INI).
 */
export default function SplitFlapText({ text, tone = "warn", className = "" }: SplitFlapTextProps) {
  const chars = Array.from(text.toUpperCase());
  const toneCls =
    tone === "warn"
      ? "border-warn/35 bg-warn/14 text-warn-fg"
      : tone === "done"
        ? "border-done/35 bg-done/14 text-done-fg"
        : "border-border-strong bg-surface-2 text-text";

  return (
    <span className={`inline-flex items-center gap-[2px] align-middle ${className}`.trim()} aria-label={text}>
      {chars.map((ch, idx) =>
        ch === " " ? (
          <span key={idx} className="w-1" aria-hidden="true" />
        ) : (
          <motion.span
            key={`${idx}-${ch}`}
            initial={{ rotateX: -75, opacity: 0.4 }}
            animate={{ rotateX: 0, opacity: 1 }}
            transition={{
              duration: 0.28,
              delay: idx * 0.04,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={{ transformPerspective: 240 }}
            aria-hidden="true"
            className={`relative inline-grid h-[18px] min-w-[14px] place-items-center overflow-hidden rounded-[4px] border px-0.5 font-mono text-[9.5px] font-bold leading-none ${toneCls}`}
          >
            <span className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/20" />
            <span className="relative z-10">{ch}</span>
          </motion.span>
        ),
      )}
    </span>
  );
}
