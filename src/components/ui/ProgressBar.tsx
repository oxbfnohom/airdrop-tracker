"use client";

import { motion } from "framer-motion";
import { EASE_EXPO } from "../MotionPrimitives";

/** GPU transform-only spring progress bar. */
export default function ProgressBar({
  pct,
  tone = "done",
  className = "",
}: {
  pct: number;
  tone?: "done" | "accent" | "warn";
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const fill =
    tone === "done"
      ? "progress-fill-done"
      : tone === "warn"
        ? "progress-fill-warn"
        : "progress-fill-accent";
  return (
    <div
      className={`h-[5px] w-full overflow-hidden rounded-full bg-surface-2 ${className}`}
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <motion.div
        className={`h-full w-full origin-left rounded-full ${fill}`}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: clamped / 100 }}
        transition={{ duration: 0.55, ease: EASE_EXPO }}
      />
    </div>
  );
}
