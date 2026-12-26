"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";

export interface AnimatedListProps<T> {
  items: T[];
  getKey: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number, isSelected: boolean) => ReactNode;
  onItemSelect?: (item: T, index: number) => void;
  maxHeight?: string | number;
  showGradients?: boolean;
  enableArrowNavigation?: boolean;
  gapClassName?: string;
  className?: string;
}

/**
 * Scroll-reveal animated list with smooth top/bottom gradient edge masks,
 * spring viewport entry, and optional keyboard arrow navigation.
 * Designed so custom cards (e.g. BezelCard) render cleanly without double-card nesting.
 */
export default function AnimatedList<T>({
  items,
  getKey,
  renderItem,
  onItemSelect,
  maxHeight,
  showGradients = true,
  enableArrowNavigation = false,
  gapClassName = "space-y-2.5",
  className = "",
}: AnimatedListProps<T>) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(-1);
  const [fades, setFades] = useState({ top: 0, bottom: 0 });

  const updateFades = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !showGradients || !maxHeight) {
      setFades({ top: 0, bottom: 0 });
      return;
    }
    const { scrollTop, scrollHeight, clientHeight } = el;
    const top = Math.min(1, scrollTop / 36);
    const remaining = scrollHeight - clientHeight - scrollTop;
    const bottom = remaining <= 2 ? 0 : Math.min(1, remaining / 36);
    setFades((prev) =>
      Math.abs(prev.top - top) < 0.04 && Math.abs(prev.bottom - bottom) < 0.04 ? prev : { top, bottom },
    );
  }, [showGradients, maxHeight]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- measure scroll boundaries on mount/list change
    updateFades();
  }, [items.length, updateFades]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!enableArrowNavigation || items.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((prev) => Math.min(items.length - 1, prev + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((prev) => Math.max(0, prev - 1));
    } else if (e.key === "Enter" && selected >= 0 && selected < items.length) {
      e.preventDefault();
      onItemSelect?.(items[selected], selected);
    }
  };

  const scrollBoxStyle = maxHeight
    ? { maxHeight: typeof maxHeight === "number" ? `${maxHeight}px` : maxHeight }
    : undefined;

  return (
    <div className={`relative min-w-0 max-w-full ${className}`.trim()}>
      <div
        ref={viewportRef}
        onScroll={updateFades}
        onKeyDown={onKeyDown}
        tabIndex={enableArrowNavigation ? 0 : undefined}
        style={scrollBoxStyle}
        className={maxHeight ? "overflow-y-auto overflow-x-hidden pr-0.5 outline-none" : ""}
      >
        <div className={gapClassName}>
          {items.map((item, idx) => {
            const isSelected = idx === selected;
            return (
              <motion.div
                key={getKey(item, idx)}
                initial={{ opacity: 0, y: 12, scale: 0.985 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.08 }}
                transition={{
                  duration: 0.34,
                  delay: Math.min(idx * 0.03, 0.18),
                  ease: [0.16, 1, 0.3, 1],
                }}
                onMouseEnter={() => enableArrowNavigation && setSelected(idx)}
                className="min-w-0 max-w-full"
              >
                {renderItem(item, idx, isSelected)}
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Smooth edge fade masks when inner scroll is active */}
      {showGradients && maxHeight && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-9 transition-opacity duration-200"
            style={{
              opacity: fades.top,
              background: "linear-gradient(to bottom, var(--bg), transparent)",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-11 transition-opacity duration-200"
            style={{
              opacity: fades.bottom,
              background: "linear-gradient(to top, var(--bg), transparent)",
            }}
          />
        </>
      )}
    </div>
  );
}
