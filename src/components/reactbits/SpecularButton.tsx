"use client";

import { useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import { motion } from "framer-motion";

export interface SpecularButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  children?: ReactNode;
  tint?: string;
  lineColor?: string;
  textColor?: string;
  radius?: number;
}

/**
 * Proximity-reactive specular rim-light button inspired by React Bits SpecularButton.
 * Tracks cursor angle along the button perimeter with a luminous specular arc + subtle spring press.
 */
export default function SpecularButton({
  children,
  tint = "var(--primary-bg)",
  lineColor = "rgba(255, 255, 255, 0.85)",
  textColor = "var(--primary-fg)",
  radius = 12,
  disabled = false,
  className = "",
  style,
  type = "button",
  onClick,
  ...rest
}: SpecularButtonProps) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [angle, setAngle] = useState(315);
  const [spot, setSpot] = useState({ x: 50, y: 0 });
  const [hovered, setHovered] = useState(false);

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    let deg = Math.atan2(y - cy, x - cx) * (180 / Math.PI) + 90;
    if (deg < 0) deg += 360;
    setAngle(deg);
    setSpot({
      x: Math.round((x / Math.max(1, rect.width)) * 100),
      y: Math.round((y / Math.max(1, rect.height)) * 100),
    });
  };

  return (
    <motion.button
      ref={btnRef}
      type={type}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={onPointerMove}
      onPointerEnter={() => !disabled && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      whileHover={disabled ? undefined : { scale: 1.018 }}
      whileTap={disabled ? undefined : { scale: 0.965 }}
      transition={{ type: "spring", stiffness: 460, damping: 30, mass: 0.7 }}
      className={`group relative isolate inline-flex cursor-pointer items-center justify-center gap-2 overflow-hidden font-semibold tracking-[-0.01em] transition-shadow duration-200 disabled:cursor-not-allowed ${className}`.trim()}
      style={
        {
          borderRadius: `${radius}px`,
          backgroundColor: disabled ? "var(--surface-2)" : tint,
          color: disabled ? "var(--muted)" : textColor,
          boxShadow: disabled
            ? "inset 0 0 0 1px var(--border)"
            : hovered
              ? "inset 0 1px 0 rgba(255,255,255,0.34), 0 10px 26px -6px var(--accent-glow)"
              : "inset 0 1px 0 rgba(255,255,255,0.22), 0 4px 16px -4px var(--accent-glow)",
          ...style,
        } as CSSProperties
      }
      {...(rest as Record<string, unknown>)}
    >
      {/* Perimeter specular conic rim highlight */}
      {!disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] p-[1.25px] transition-opacity duration-200"
          style={{
            opacity: hovered ? 1 : 0.48,
            background: `conic-gradient(from ${angle.toFixed(1)}deg at 50% 50%, ${lineColor} 0deg, transparent 58deg, transparent 175deg, color-mix(in srgb, ${lineColor} 45%, transparent) 210deg, transparent 265deg, ${lineColor} 360deg)`,
            WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
            WebkitMaskComposite: "xor",
            maskComposite: "exclude",
          }}
        />
      )}

      {/* Soft internal specular reflection pool following pointer */}
      {!disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-250"
          style={{
            opacity: hovered ? 0.32 : 0,
            background: `radial-gradient(120px circle at ${spot.x}% ${spot.y}%, rgba(255,255,255,0.65), transparent 70%)`,
          }}
        />
      )}

      <span className="relative z-10 inline-flex items-center gap-[inherit]">{children}</span>
    </motion.button>
  );
}
