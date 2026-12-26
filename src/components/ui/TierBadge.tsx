"use client";

import type { CSSProperties } from "react";
import ShinyText from "../reactbits/ShinyText";

export type TierValue = "S" | "A" | "B" | "C" | string;

interface TierVisual {
  key: "s" | "a" | "b" | "c";
  color: string;
  shineColor: string;
  speedSec: number;
}

const TIER_VISUAL: Record<string, TierVisual> = {
  S: {
    key: "s",
    color: "var(--tier-s)",
    shineColor: "var(--shiny-tier-s)",
    speedSec: 2.8,
  },
  A: {
    key: "a",
    color: "var(--tier-a)",
    shineColor: "var(--shiny-tier-a)",
    speedSec: 3.3,
  },
  B: {
    key: "b",
    color: "var(--tier-b)",
    shineColor: "var(--shiny-tier-b)",
    speedSec: 3.8,
  },
  C: {
    key: "c",
    color: "var(--tier-c)",
    shineColor: "var(--shiny-tier-c)",
    speedSec: 4.3,
  },
};

/**
 * Shimmering metallic pill badge untuk SEMUA tier (S, A, B, C) di mode Malam & Siang.
 * Memadukan light-sweep pada teks (ShinyText) + kilau diagonal halus pada kapsul pill
 * dengan kontras AA+ di Obsidian Dark maupun Coastal Alabaster Light.
 */
export default function TierBadge({
  tier,
  size = "sm",
  title,
  className = "",
}: {
  tier: TierValue;
  size?: "xs" | "sm" | "md";
  title?: string;
  className?: string;
}) {
  const norm = String(tier || "C").trim().toUpperCase();
  const cfg = TIER_VISUAL[norm] ?? TIER_VISUAL.C;

  const sizeCls =
    size === "xs"
      ? "px-2 py-[2px] text-[9.5px] tracking-[0.06em]"
      : size === "md"
        ? "px-2.5 py-[3px] text-[10.5px] tracking-[0.07em]"
        : "px-2.5 py-[2.5px] text-[10px] tracking-[0.065em]";

  return (
    <span
      title={title}
      data-tier={norm}
      className={`tier-pill tier-pill-${cfg.key} ${sizeCls} ${className}`.trim()}
      style={
        {
          "--tier-tone": cfg.color,
          "--tier-glint": cfg.shineColor,
          "--tier-speed": `${cfg.speedSec}s`,
        } as CSSProperties
      }
    >
      <ShinyText
        color={cfg.color}
        shineColor={cfg.shineColor}
        speedSec={cfg.speedSec}
        className="relative z-10 font-mono font-extrabold uppercase leading-none"
      >
        TIER {norm}
      </ShinyText>
    </span>
  );
}
