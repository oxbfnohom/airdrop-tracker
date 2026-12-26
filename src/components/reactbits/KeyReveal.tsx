"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";

export interface KeyRevealProps {
  value: string;
  label?: string;
  prefix?: number;
  suffix?: number;
  defaultMasked?: boolean;
  hideAfterMs?: number;
  onCopied?: () => void;
  className?: string;
}

function maskText(val: string, prefix: number, suffix: number): string {
  if (val.length <= prefix + suffix + 3) return val;
  return `${val.slice(0, prefix)}••••${val.slice(-suffix)}`;
}

/**
 * Privacy-masked credential / address / referral row inspired by React Bits KeyReveal.
 * Supports smooth reveal toggle with auto-hide timer and one-click clipboard copy feedback.
 */
export default function KeyReveal({
  value,
  label,
  prefix = 8,
  suffix = 5,
  defaultMasked = true,
  hideAfterMs = 8000,
  onCopied,
  className = "",
}: KeyRevealProps) {
  const [revealed, setRevealed] = useState(!defaultMasked);
  const [copied, setCopied] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const toggleReveal = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setRevealed((prev) => {
      const next = !prev;
      if (next && defaultMasked && hideAfterMs > 0) {
        hideTimer.current = setTimeout(() => setRevealed(false), hideAfterMs);
      }
      return next;
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    onCopied?.();
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 1600);
  };

  const canMask = defaultMasked && value.length > prefix + suffix + 3;
  const shown = revealed || !canMask ? value : maskText(value, prefix, suffix);

  return (
    <div
      className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-[10px] border border-border bg-well px-2.5 py-1.5 transition-colors hover:border-border-strong ${className}`.trim()}
    >
      {label && (
        <span className="shrink-0 font-mono text-[10px] font-bold uppercase tracking-widest text-faint">
          {label}
        </span>
      )}
      <button
        type="button"
        onClick={copy}
        className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-[11px] text-muted transition-colors hover:text-text"
        title="Klik untuk salin"
      >
        {shown}
      </button>
      {canMask && (
        <button
          type="button"
          onClick={toggleReveal}
          aria-label={revealed ? "Sembunyikan" : "Intip lengkap"}
          title={revealed ? "Sembunyikan" : "Intip lengkap"}
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-text"
        >
          <svg
            width={13}
            height={13}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            {revealed ? (
              <>
                <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                <line x1="2" x2="22" y1="2" y2="22" />
              </>
            ) : (
              <>
                <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                <circle cx="12" cy="12" r="3" />
              </>
            )}
          </svg>
        </button>
      )}
      <motion.button
        type="button"
        whileTap={{ scale: 0.9 }}
        onClick={copy}
        aria-label="Salin"
        title={copied ? "Tersalin!" : "Salin ke clipboard"}
        className={`inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 font-mono text-[10px] font-medium transition-colors ${
          copied
            ? "bg-done/15 text-done-fg"
            : "text-faint hover:bg-surface-2 hover:text-accent-fg"
        }`}
      >
        {copied ? (
          <>
            <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 13l4 4L19 7" />
            </svg>
            <span>OK</span>
          </>
        ) : (
          <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        )}
      </motion.button>
    </div>
  );
}
