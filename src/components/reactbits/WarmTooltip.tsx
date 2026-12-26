"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface WarmCtxValue {
  isWarm: () => boolean;
  markWarm: () => void;
  delay: number;
}

const WarmCtx = createContext<WarmCtxValue>({
  isWarm: () => false,
  markWarm: () => {},
  delay: 260,
});

/**
 * Shared warm-window group inspired by React Bits WarmTooltip.
 * First hover waits briefly; gliding onto any sibling tooltip opens immediately.
 */
export function WarmTooltipGroup({
  delay = 260,
  warmWindow = 550,
  children,
}: {
  delay?: number;
  warmWindow?: number;
  children: ReactNode;
}) {
  const lastCloseRef = useRef(0);

  const isWarm = useCallback(() => performance.now() - lastCloseRef.current < warmWindow, [warmWindow]);
  const markWarm = useCallback(() => {
    lastCloseRef.current = performance.now();
  }, []);

  return <WarmCtx.Provider value={{ isWarm, markWarm, delay }}>{children}</WarmCtx.Provider>;
}

export interface WarmTooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom";
  disabled?: boolean;
  className?: string;
}

export default function WarmTooltip({
  content,
  children,
  side = "top",
  disabled = false,
  className = "",
}: WarmTooltipProps) {
  const { isWarm, markWarm, delay } = useContext(WarmCtx);
  const reduce = useReducedMotion();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ x: number; y: number; placement: "top" | "bottom" }>({
    x: 0,
    y: 0,
    placement: side,
  });

  const measure = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 12;
    const cx = Math.min(window.innerWidth - pad, Math.max(pad, rect.left + rect.width / 2));
    const preferTop = side === "top" ? rect.top > 48 : rect.bottom + 48 > window.innerHeight;
    const placement = preferTop ? "top" : "bottom";
    const y = placement === "top" ? rect.top - 8 : rect.bottom + 8;
    setCoords({ x: cx, y, placement });
  }, [side]);

  const show = useCallback(() => {
    if (disabled || !content) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    const wait = isWarm() ? 0 : delay;
    if (wait === 0) {
      measure();
      setOpen(true);
    } else {
      timerRef.current = setTimeout(() => {
        measure();
        setOpen(true);
      }, wait);
    }
  }, [disabled, content, isWarm, delay, measure]);

  const hide = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (open) markWarm();
    setOpen(false);
  }, [open, markWarm]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (disabled || !content) return <>{children}</>;

  const portal =
    typeof document !== "undefined"
      ? createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                role="tooltip"
                initial={
                  reduce
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.94, y: coords.placement === "top" ? 4 : -4 }
                }
                animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                transition={{ type: "spring", stiffness: 520, damping: 32, mass: 0.55 }}
                style={{
                  position: "fixed",
                  left: coords.x,
                  top: coords.y,
                  transform: coords.placement === "top" ? "translate(-50%, -100%)" : "translate(-50%, 0%)",
                }}
                className="pointer-events-none z-[90] max-w-[260px] rounded-[9px] border border-border-strong bg-surface-solid px-2.5 py-1.5 font-sans text-[11px] font-medium leading-snug text-text shadow-lg"
              >
                {content}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )
      : null;

  return (
    <span
      ref={triggerRef}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") show();
      }}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={hide}
      className={`inline-flex ${className}`.trim()}
    >
      {children}
      {portal}
    </span>
  );
}
