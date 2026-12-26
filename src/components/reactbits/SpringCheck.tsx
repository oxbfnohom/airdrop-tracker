"use client";

import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "framer-motion";

export type StrikeSide = "left" | "center" | "right" | "none";

export interface SpringCheckProps {
  label?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  color?: string;
  fillColor?: string;
  checkColor?: string;
  boxSize?: number;
  boxRadius?: number;
  fontSize?: number;
  minRowHeight?: number;
  bounce?: number;
  strikeLag?: number;
  doneOpacity?: number;
  strike?: StrikeSide;
  boxOnly?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

const VISUAL_DURATION = 0.24;
const RULE_END = 0.84;
const SWELL = 0.34;
// Crisp geometric checkmark path matching 24x24 viewBox
const TICK_PATH = "M5 13.2 9.6 17.8 19 7.2";
const ORIGIN: Record<StrikeSide, string> = {
  left: "left center",
  center: "center",
  right: "right center",
  none: "left center",
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const zetaOf = (bounce: number) =>
  bounce <= 0 ? 1 : -Math.log(bounce) / Math.sqrt(Math.PI ** 2 + Math.log(bounce) ** 2);

const readings = (t: number, doneOpacity: number, strikeLag: number) => {
  const held = clamp01(t);
  return {
    fill: `scale(${Math.max(t, 0)})`,
    box: `scale(${1 + SWELL * Math.max(0, t - 1)})`,
    tick: 1 - clamp01((held - 0.24) / 0.76),
    word: 1 - (1 - doneOpacity) * held,
    rule: `scaleX(${clamp01((held - strikeLag) / Math.max(0.01, RULE_END - strikeLag))})`,
  };
};

export default function SpringCheck({
  label,
  checked,
  defaultChecked = false,
  onChange,
  disabled = false,
  color = "var(--text)",
  fillColor = "var(--done)",
  checkColor = "#08090d",
  boxSize = 20,
  boxRadius = 7,
  fontSize = 13,
  minRowHeight = 22,
  bounce = 0.24,
  strikeLag = 0.12,
  doneOpacity = 0.92,
  strike = "left",
  boxOnly = false,
  ariaLabel,
  title,
  className = "",
}: SpringCheckProps) {
  const controlled = checked !== undefined;
  const [inner, setInner] = useState(defaultChecked);
  const on = controlled ? checked : inner;
  const reduce = useReducedMotion();

  const t = useMotionValue(on ? 1 : 0);
  const viaPointer = useRef(false);
  const instant = useRef(false);
  const rowRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLSpanElement>(null);
  const tickRef = useRef<SVGPathElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const ruleRef = useRef<HTMLSpanElement>(null);
  const cfg = useRef({ doneOpacity, strikeLag });

  const write = (value: number) => {
    const r = readings(value, cfg.current.doneOpacity, cfg.current.strikeLag);
    if (fillRef.current) fillRef.current.style.transform = r.fill;
    if (boxRef.current) boxRef.current.style.transform = r.box;
    if (tickRef.current) tickRef.current.style.strokeDashoffset = String(r.tick);
    if (wordRef.current) wordRef.current.style.opacity = String(r.word);
    if (ruleRef.current) ruleRef.current.style.transform = r.rule;
  };

  useMotionValueEvent(t, "change", write);

  useLayoutEffect(() => {
    cfg.current = { doneOpacity, strikeLag };
    write(t.get());
  });

  useEffect(() => {
    const target = on ? 1 : 0;
    if (reduce || instant.current) {
      instant.current = false;
      t.jump(target);
      return undefined;
    }
    if (t.get() === target && t.getVelocity() === 0) return undefined;
    const controls = animate(t, target, {
      type: "spring",
      visualDuration: VISUAL_DURATION,
      bounce: 1 - zetaOf(bounce),
    });
    return () => controls.stop();
  }, [on, reduce, bounce, t]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || disabled) return;
    viaPointer.current = true;
    if (!reduce && rowRef.current) rowRef.current.dataset.pressed = "";
  };
  const handlePointerUp = () => {
    if (rowRef.current) delete rowRef.current.dataset.pressed;
  };
  const handlePointerCancel = () => {
    viaPointer.current = false;
    handlePointerUp();
  };
  const toggle = () => {
    if (disabled) return;
    instant.current = !viaPointer.current;
    viaPointer.current = false;
    const next = !on;
    if (!controlled) setInner(next);
    onChange?.(next);
  };

  const initialReading = readings(on ? 1 : 0, doneOpacity, strikeLag);
  const ring = boxSize >= 24 ? 1.5 : 1.4;
  const gap = boxOnly ? 0 : 10;
  const ruleHeight = 1.4;

  const cssVars = {
    "--sc-ink": color,
    "--sc-fill": fillColor,
    "--sc-check": checkColor,
    "--sc-box": `${boxSize}px`,
    "--sc-radius": `${boxRadius}px`,
    "--sc-font": `${fontSize}px`,
    "--sc-ring": `${ring}px`,
    "--sc-gap": `${gap}px`,
    "--sc-row": `${minRowHeight}px`,
    "--sc-rule": `${ruleHeight}px`,
    "--sc-origin": ORIGIN[strike] || ORIGIN.left,
    "--sc-ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
  } as CSSProperties;

  return (
    <button
      ref={rowRef}
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={ariaLabel}
      title={title}
      disabled={disabled}
      className={`group/sc relative inline-flex min-w-0 cursor-pointer touch-manipulation select-none items-center gap-[var(--sc-gap)] border-0 bg-transparent p-0 text-left font-normal leading-snug outline-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none] [color:var(--sc-ink)] text-[length:var(--sc-font)] min-h-[var(--sc-row)] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      style={cssVars}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerCancel}
      onClick={toggle}
    >
      <span className="flex-none h-[var(--sc-box)] w-[var(--sc-box)] rounded-[var(--sc-radius)] [transition:transform_160ms_var(--sc-ease-out)] group-data-[pressed]/sc:[transform:scale(0.88)] motion-reduce:transition-none">
        <span
          ref={boxRef}
          className="relative grid h-full w-full origin-center place-items-center overflow-hidden rounded-[inherit]"
          style={{
            transform: initialReading.box,
            boxShadow: on ? "0 0 11px color-mix(in srgb, var(--done) 42%, transparent)" : undefined,
          }}
        >
          <span
            className="absolute inset-0 rounded-[inherit] bg-well [box-shadow:inset_0_0_0_var(--sc-ring)_var(--border-strong)] [transition:box-shadow_150ms_ease] group-hover/sc:[box-shadow:inset_0_0_0_var(--sc-ring)_var(--accent)]"
            aria-hidden="true"
          />
          <span
            ref={fillRef}
            className="absolute inset-0 origin-center rounded-[inherit] [background:var(--sc-fill)]"
            style={{ transform: initialReading.fill }}
          />
          <svg
            className="relative h-[70%] w-[70%] overflow-visible fill-none [stroke:var(--sc-check)] [stroke-width:2.7] [stroke-linecap:round] [stroke-linejoin:round]"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              ref={tickRef}
              d={TICK_PATH}
              pathLength={1}
              strokeDasharray={1}
              style={{ strokeDashoffset: initialReading.tick }}
            />
          </svg>
        </span>
      </span>

      {!boxOnly && label !== undefined && (
        <span className="min-w-0 flex-1 overflow-hidden">
          <span className="relative inline-block max-w-full truncate align-bottom">
            <span ref={wordRef} className="inline" style={{ opacity: initialReading.word }}>
              {label}
            </span>
            {strike !== "none" ? (
              <span
                ref={ruleRef}
                className="pointer-events-none absolute inset-x-0 top-[calc(50%-var(--sc-rule)/2)] h-[var(--sc-rule)] rounded-[2px] opacity-65 [background:var(--done)] [transform-origin:var(--sc-origin)]"
                aria-hidden="true"
                style={{ transform: initialReading.rule }}
              />
            ) : null}
          </span>
        </span>
      )}
    </button>
  );
}
