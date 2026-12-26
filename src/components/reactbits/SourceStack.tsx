"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

export interface SourceItem {
  group: string;
  link: string;
  date?: string;
}

export interface SourceStackProps {
  sources: SourceItem[];
  label?: string;
}

const DOT_TONES = [
  "bg-accent text-white",
  "bg-done text-black",
  "bg-warn text-black",
  "bg-tier-s text-white",
];

/**
 * Compact expandable stacked-source badge deck inspired by React Bits SourceStack.
 * Keeps multi-group Telegram finder citations clean until expanded.
 */
export default function SourceStack({ sources, label = "grup lain" }: SourceStackProps) {
  const [open, setOpen] = useState(false);

  if (sources.length === 0) return null;

  const preview = sources.slice(0, 3);

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group/ss inline-flex cursor-pointer items-center gap-2 rounded-full border border-border bg-well/85 py-1 pl-1.5 pr-2.5 font-mono text-[10.5px] text-muted transition-all hover:border-border-strong hover:bg-surface-2 hover:text-text"
      >
        <span className="flex items-center -space-x-1.5">
          {preview.map((s, i) => (
            <span
              key={s.link + i}
              className={`grid size-4 place-items-center rounded-full border border-surface font-display text-[8px] font-bold uppercase ${DOT_TONES[i % DOT_TONES.length]}`}
            >
              {(s.group.replace(/^@/, "").trim()[0] ?? "G").toUpperCase()}
            </span>
          ))}
        </span>
        <span>
          +{sources.length} {label}
        </span>
        <motion.svg
          width={10}
          height={10}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </motion.svg>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="mt-2 flex flex-wrap gap-1.5 rounded-[11px] border border-border bg-well/70 p-2">
              {sources.map((s) => (
                <a
                  key={s.link}
                  href={s.link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-[10.5px] text-muted transition-colors hover:border-accent/50 hover:text-accent-fg"
                  title={`Buka pesan di ${s.group}`}
                >
                  <span className="truncate">{s.group}</span>
                  <span className="shrink-0 text-[9.5px] text-accent">↗</span>
                </a>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
