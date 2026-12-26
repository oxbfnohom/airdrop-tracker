"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from "framer-motion";

export interface SwipeToastProps {
  title: ReactNode;
  accentColor: string;
  duration?: number;
  onDismiss: () => void;
}

/**
 * Tactile swipe-to-dismiss notification card inspired by React Bits SwipeToast.
 * Features downward drag/flick dismissal, pause-on-hover countdown fuse bar, and Escape support.
 */
export default function SwipeToast({
  title,
  accentColor,
  duration = 3600,
  onDismiss,
}: SwipeToastProps) {
  const reduce = useReducedMotion();
  const y = useMotionValue(0);
  const dragOpacity = useTransform(y, [0, 80], [1, 0.2]);
  const fuseRef = useRef<HTMLSpanElement>(null);
  const animRef = useRef<Animation | null>(null);
  const dismissedRef = useRef(false);

  const dismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    animRef.current?.cancel();
    onDismiss();
  };

  useEffect(() => {
    const el = fuseRef.current;
    if (!el || duration <= 0) return;
    const anim = el.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], {
      duration,
      easing: "linear",
      fill: "forwards",
    });
    anim.onfinish = () => dismiss();
    animRef.current = anim;
    return () => {
      anim.onfinish = null;
      anim.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 32 || info.velocity.y > 220) {
      dismiss();
    }
  };

  return (
    <motion.div
      layout
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.96 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.95 }}
      transition={{ type: "spring", stiffness: 420, damping: 30 }}
      drag="y"
      dragConstraints={{ top: 0, bottom: 110 }}
      dragElastic={{ top: 0.12, bottom: 0.45 }}
      dragSnapToOrigin
      onDragStart={() => animRef.current?.pause()}
      onDragEnd={(e, info) => {
        handleDragEnd(e, info);
        if (!dismissedRef.current && animRef.current?.playState === "paused") {
          animRef.current.play();
        }
      }}
      onPointerEnter={() => animRef.current?.pause()}
      onPointerLeave={() => {
        if (!dismissedRef.current && animRef.current?.playState === "paused") {
          animRef.current.play();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") dismiss();
      }}
      tabIndex={0}
      role="status"
      aria-live="polite"
      style={{ y, opacity: dragOpacity }}
      className="pointer-events-auto relative flex w-full max-w-[360px] cursor-grab items-center gap-2.5 overflow-hidden rounded-[14px] border border-border-strong bg-surface-solid px-3.5 py-2.5 text-[13px] text-text shadow-lg active:cursor-grabbing"
    >
      <span
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: accentColor, boxShadow: `0 0 10px ${accentColor}` }}
      />
      <span className="min-w-0 flex-1 font-medium leading-snug text-text">{title}</span>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Tutup notifikasi"
        className="grid size-6 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-text"
      >
        <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
      <span
        ref={fuseRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left"
        style={{
          background: `linear-gradient(90deg, transparent, ${accentColor} 20%, ${accentColor} 80%, transparent)`,
        }}
      />
    </motion.div>
  );
}
