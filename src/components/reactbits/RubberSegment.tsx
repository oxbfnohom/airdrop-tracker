"use client";

import { useId, useState, type ReactNode } from "react";
import { motion } from "framer-motion";

export interface RubberSegmentItem<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
}

export interface RubberSegmentProps<T extends string = string> {
  items: ReadonlyArray<RubberSegmentItem<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: "xs" | "sm";
  fullWidth?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * Elastic rubber-physics segmented switcher inspired by React Bits RubberSegment.
 * Smooth spring-overshoot sliding pill with subtle rubber squash on selection change.
 */
export default function RubberSegment<T extends string = string>({
  items,
  value,
  onChange,
  size = "sm",
  fullWidth = false,
  ariaLabel,
  className = "",
}: RubberSegmentProps<T>) {
  const pillId = useId();
  const [pulseKey, setPulseKey] = useState(0);

  const padCls = size === "xs" ? "px-2 py-0.5 text-[10px] rounded-[7px]" : "min-h-8 px-3 py-1 text-[11.5px] rounded-[9px]";
  const shellCls = size === "xs" ? "rounded-[9px] p-0.5" : "rounded-[12px] p-1";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`border border-border bg-well ${shellCls} ${fullWidth ? "grid" : "inline-flex"} gap-1 ${className}`.trim()}
      style={fullWidth ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <motion.button
            key={item.value}
            type="button"
            title={item.title}
            aria-pressed={active}
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              if (!active) {
                setPulseKey((k) => k + 1);
                onChange(item.value);
              }
            }}
            className={`relative flex cursor-pointer items-center justify-center gap-1.5 font-semibold transition-colors ${padCls} ${
              active ? "text-nav-active-fg" : "text-faint hover:text-muted"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`rubber-seg-${pillId}`}
                key={`thumb-${pulseKey}`}
                initial={{ scaleX: 1.07, scaleY: 0.93 }}
                animate={{ scaleX: 1, scaleY: 1 }}
                transition={{
                  layout: { type: "spring", stiffness: 500, damping: 28, mass: 0.72 },
                  scaleX: { type: "spring", stiffness: 420, damping: 18 },
                  scaleY: { type: "spring", stiffness: 420, damping: 18 },
                }}
                className={`pointer-events-none absolute inset-0 border border-nav-active-border bg-nav-active-bg shadow-xs ${
                  size === "xs" ? "rounded-[7px]" : "rounded-[9px]"
                }`}
              />
            )}
            {item.icon && <span className="relative z-10 inline-flex shrink-0">{item.icon}</span>}
            <span className="relative z-10 whitespace-nowrap">{item.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
