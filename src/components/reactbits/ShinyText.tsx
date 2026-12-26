"use client";

import type { CSSProperties, ReactNode } from "react";

export interface ShinyTextProps {
  children: ReactNode;
  color?: string;
  shineColor?: string;
  speedSec?: number;
  className?: string;
}

/**
 * Restrained metallic light-sweep text highlight inspired by React Bits ShinyText.
 * Honors prefers-reduced-motion via globals.css keyframes.
 */
export default function ShinyText({
  children,
  color = "currentColor",
  shineColor = "rgba(255, 255, 255, 0.92)",
  speedSec = 3.8,
  className = "",
}: ShinyTextProps) {
  return (
    <span
      className={`shiny-text inline-block ${className}`.trim()}
      style={
        {
          "--shiny-base": color,
          "--shiny-glint": shineColor,
          "--shiny-speed": `${speedSec}s`,
        } as CSSProperties
      }
    >
      {children}
    </span>
  );
}
