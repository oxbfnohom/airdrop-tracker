"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";

export interface HoldButtonProps {
  children: ReactNode;
  doneLabel?: ReactNode;
  duration?: number;
  onComplete: () => void;
  className?: string;
  disabled?: boolean;
}

/**
 * Hold-to-confirm destructive action button inspired by React Bits HoldButton.
 * Prevents accidental permanent deletion; fills smoothly while held (pointer or Space/Enter).
 */
export default function HoldButton({
  children,
  doneLabel = "Terhapus",
  duration = 950,
  onComplete,
  className = "",
  disabled = false,
}: HoldButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [completed, setCompleted] = useState(false);
  const rafRef = useRef(0);
  const startRef = useRef(0);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const cancelHold = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    setHolding(false);
    setProgress(0);
  }, []);

  const startHold = useCallback(() => {
    if (disabled || completed || rafRef.current) return;
    setHolding(true);
    startRef.current = performance.now();

    const tick = (now: number) => {
      const pct = Math.min(1, (now - startRef.current) / Math.max(250, duration));
      setProgress(pct);
      if (pct >= 1) {
        rafRef.current = 0;
        setHolding(false);
        setCompleted(true);
        onCompleteRef.current();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, completed, duration]);

  useEffect(() => {
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  return (
    <motion.button
      type="button"
      disabled={disabled || completed}
      onPointerDown={(e) => {
        if (e.button === 0) startHold();
      }}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          startHold();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") cancelHold();
      }}
      animate={holding ? { scale: 0.97 } : { scale: 1 }}
      transition={{ type: "spring", stiffness: 460, damping: 28 }}
      className={`relative inline-flex min-h-9 cursor-pointer select-none items-center justify-center gap-2 overflow-hidden rounded-[10px] border border-danger/55 bg-danger/14 px-4 py-1.5 text-xs font-semibold text-danger-fg transition-colors hover:border-danger hover:bg-danger/20 disabled:cursor-default ${className}`.trim()}
    >
      {/* Sweeping liquid fill gauge */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 bg-danger"
        style={{
          width: `${Math.round((completed ? 1 : progress) * 100)}%`,
          transition: holding ? "none" : "width 180ms cubic-bezier(0.16, 1, 0.3, 1)",
        }}
      />

      <span className={`relative z-10 inline-flex items-center gap-1.5 ${progress > 0.45 || completed ? "text-white" : ""}`}>
        <svg
          width={12}
          height={12}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {completed ? (
            <path d="M5 13l4 4L19 7" />
          ) : (
            <>
              <circle cx="12" cy="12" r="9" opacity={0.35} />
              <path d="M12 7v5l3 2" />
            </>
          )}
        </svg>
        <span>{completed ? doneLabel : holding ? "Tahan terus…" : children}</span>
      </span>
    </motion.button>
  );
}
