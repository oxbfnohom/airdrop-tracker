"use client";

import { useRef, useCallback, useEffect, useMemo, type CSSProperties, type ReactNode } from "react";

export interface BorderGlowProps {
  children?: ReactNode;
  className?: string;
  innerClassName?: string;
  edgeSensitivity?: number;
  glowColor?: string;
  backgroundColor?: string;
  borderRadius?: number;
  glowRadius?: number;
  glowIntensity?: number;
  coneSpread?: number;
  animated?: boolean;
  colors?: string[];
  fillOpacity?: number;
  lightSurface?: boolean;
}

function parseHSL(hslStr: string): { h: number; s: number; l: number } {
  const match = hslStr.match(/([\d.]+)\s*([\d.]+)%?\s*([\d.]+)%?/);
  if (!match) return { h: 14, s: 95, l: 60 };
  return { h: parseFloat(match[1]), s: parseFloat(match[2]), l: parseFloat(match[3]) };
}

function buildBoxShadow(glowColor: string, intensity: number): string {
  const { h, s, l } = parseHSL(glowColor);
  const base = `${h}deg ${s}% ${l}%`;
  const layers: [number, number, number, number, number, boolean][] = [
    [0, 0, 0, 1, 95, true],
    [0, 0, 2, 0, 55, true],
    [0, 0, 6, 0, 38, true],
    [0, 0, 14, 0, 24, true],
    [0, 0, 1, 0, 58, false],
    [0, 0, 4, 0, 44, false],
    [0, 0, 12, 0, 28, false],
    [0, 0, 24, 1, 16, false],
  ];
  return layers
    .map(([x, y, blur, spread, alpha, inset]) => {
      const a = Math.min(alpha * intensity, 100);
      return `${inset ? "inset " : ""}${x}px ${y}px ${blur}px ${spread}px hsl(${base} / ${a}%)`;
    })
    .join(", ");
}

function easeOutCubic(x: number) {
  return 1 - Math.pow(1 - x, 3);
}
function easeInCubic(x: number) {
  return x * x * x;
}

interface AnimateOpts {
  start?: number;
  end?: number;
  duration?: number;
  delay?: number;
  ease?: (t: number) => number;
  onUpdate: (v: number) => void;
  onEnd?: () => void;
}

function animateValue({
  start = 0,
  end = 100,
  duration = 1000,
  delay = 0,
  ease = easeOutCubic,
  onUpdate,
  onEnd,
}: AnimateOpts) {
  const t0 = performance.now() + delay;
  let frame = 0;
  function tick() {
    const elapsed = performance.now() - t0;
    const t = Math.min(Math.max(elapsed / duration, 0), 1);
    onUpdate(start + (end - start) * ease(t));
    if (t < 1) frame = requestAnimationFrame(tick);
    else if (onEnd) onEnd();
  }
  const timer = setTimeout(() => {
    frame = requestAnimationFrame(tick);
  }, delay);
  return () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  };
}

const GRADIENT_POSITIONS = ["80% 55%", "69% 34%", "8% 6%", "41% 38%", "86% 85%", "82% 18%", "51% 4%"];
const COLOR_MAP = [0, 1, 2, 0, 1, 2, 1];

function buildMeshGradients(colors: string[]): string[] {
  const gradients: string[] = [];
  for (let i = 0; i < 7; i++) {
    const c = colors[Math.min(COLOR_MAP[i], colors.length - 1)];
    gradients.push(`radial-gradient(at ${GRADIENT_POSITIONS[i]}, ${c} 0px, transparent 52%)`);
  }
  gradients.push(`linear-gradient(${colors[0]} 0 100%)`);
  return gradients;
}

export default function BorderGlow({
  children,
  className = "",
  innerClassName = "",
  edgeSensitivity = 26,
  glowColor = "14 95 60",
  backgroundColor = "#12141b",
  borderRadius = 16,
  glowRadius = 24,
  glowIntensity = 0.85,
  coneSpread = 26,
  animated = false,
  colors = ["#ff5a36", "#f5b02e", "#10d9a0"],
  fillOpacity = 0.36,
  lightSurface = false,
}: BorderGlowProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ hovered: false, sweep: false, angle: 45, proximity: 0, raf: 0, px: 0, py: 0 });

  const colorSensitivity = edgeSensitivity + 18;

  const applyVars = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const st = stateRef.current;
    const visible = st.hovered || st.sweep;
    const borderOp = visible
      ? Math.max(0, (st.proximity * 100 - colorSensitivity) / Math.max(1, 100 - colorSensitivity))
      : 0;
    const glowOp = visible
      ? Math.max(0, (st.proximity * 100 - edgeSensitivity) / Math.max(1, 100 - edgeSensitivity))
      : 0;
    card.style.setProperty("--bg-angle", `${st.angle.toFixed(1)}deg`);
    card.style.setProperty("--bg-border-op", borderOp.toFixed(3));
    card.style.setProperty("--bg-fill-op", (borderOp * fillOpacity).toFixed(3));
    card.style.setProperty("--bg-glow-op", glowOp.toFixed(3));
  }, [colorSensitivity, edgeSensitivity, fillOpacity]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const st = stateRef.current;
      st.px = e.clientX;
      st.py = e.clientY;
      if (st.raf) return;
      st.raf = requestAnimationFrame(() => {
        st.raf = 0;
        const card = cardRef.current;
        if (!card) return;
        const rect = card.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const dx = st.px - rect.left - cx;
        const dy = st.py - rect.top - cy;
        const kx = dx !== 0 ? cx / Math.abs(dx) : Infinity;
        const ky = dy !== 0 ? cy / Math.abs(dy) : Infinity;
        st.proximity = Math.min(Math.max(1 / Math.min(kx, ky), 0), 1);
        if (dx !== 0 || dy !== 0) {
          let deg = Math.atan2(dy, dx) * (180 / Math.PI) + 90;
          if (deg < 0) deg += 360;
          st.angle = deg;
        }
        applyVars();
      });
    },
    [applyVars],
  );

  const handlePointerEnter = useCallback(() => {
    stateRef.current.hovered = true;
    applyVars();
  }, [applyVars]);

  const handlePointerLeave = useCallback(() => {
    stateRef.current.hovered = false;
    applyVars();
  }, [applyVars]);

  useEffect(() => {
    if (!animated) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const st = stateRef.current;
    const angleStart = 110;
    const angleEnd = 465;
    st.sweep = true;
    st.angle = angleStart;
    applyVars();

    const animations = [
      animateValue({
        duration: 480,
        onUpdate: (v) => {
          st.proximity = v / 100;
          applyVars();
        },
      }),
      animateValue({
        ease: easeInCubic,
        duration: 1300,
        end: 50,
        onUpdate: (v) => {
          st.angle = (angleEnd - angleStart) * (v / 100) + angleStart;
          applyVars();
        },
      }),
      animateValue({
        ease: easeOutCubic,
        delay: 1300,
        duration: 1850,
        start: 50,
        end: 100,
        onUpdate: (v) => {
          st.angle = (angleEnd - angleStart) * (v / 100) + angleStart;
          applyVars();
        },
      }),
      animateValue({
        ease: easeInCubic,
        delay: 2200,
        duration: 1200,
        start: 100,
        end: 0,
        onUpdate: (v) => {
          st.proximity = v / 100;
          applyVars();
        },
        onEnd: () => {
          st.sweep = false;
          applyVars();
        },
      }),
    ];

    return () => {
      animations.forEach((cancel) => cancel());
      if (st.raf) cancelAnimationFrame(st.raf);
      st.sweep = false;
    };
  }, [animated, applyVars]);

  const colorsKey = colors.join("|");
  const { borderBg, fillBg, shadowCss } = useMemo(() => {
    const meshGradients = buildMeshGradients(colorsKey.split("|"));
    return {
      borderBg: [
        `linear-gradient(${backgroundColor} 0 100%) padding-box`,
        "linear-gradient(rgb(255 255 255 / 0%) 0% 100%) border-box",
        ...meshGradients.map((g) => `${g} border-box`),
      ].join(", "),
      fillBg: meshGradients.map((g) => `${g} padding-box`).join(", "),
      shadowCss: buildBoxShadow(glowColor, glowIntensity),
    };
  }, [backgroundColor, colorsKey, glowColor, glowIntensity]);

  const edgeMask = `conic-gradient(from var(--bg-angle, 45deg) at center, black ${coneSpread}%, transparent ${coneSpread + 15}%, transparent ${100 - coneSpread - 15}%, black ${100 - coneSpread}%)`;
  const fillMask = [
    "linear-gradient(to bottom, black, black)",
    "radial-gradient(ellipse at 50% 50%, black 42%, transparent 68%)",
    "radial-gradient(ellipse at 66% 66%, black 5%, transparent 40%)",
    "radial-gradient(ellipse at 33% 33%, black 5%, transparent 40%)",
    "radial-gradient(ellipse at 66% 33%, black 5%, transparent 40%)",
    "radial-gradient(ellipse at 33% 66%, black 5%, transparent 40%)",
    "conic-gradient(from var(--bg-angle, 45deg) at center, transparent 5%, black 15%, black 85%, transparent 95%)",
  ].join(", ");
  const haloMask = "conic-gradient(from var(--bg-angle, 45deg) at center, black 3%, transparent 11%, transparent 89%, black 97%)";

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      className={`relative isolate grid min-w-0 max-w-full ${className}`}
      style={
        {
          borderRadius: `${borderRadius}px`,
          transform: "translate3d(0, 0, 0.01px)",
          "--bg-angle": "45deg",
          "--bg-border-op": "0",
          "--bg-fill-op": "0",
          "--bg-glow-op": "0",
        } as CSSProperties
      }
    >
      {/* Conic luminous mesh border (CSS var driven — zero React re-renders!) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
        style={{
          border: "1.5px solid transparent",
          background: borderBg,
          opacity: "var(--bg-border-op)" as unknown as number,
          maskImage: edgeMask,
          WebkitMaskImage: edgeMask,
          transition: "opacity 0.32s ease-out",
        }}
      />

      {/* Edge inner color sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[2] rounded-[inherit]"
        style={
          {
            border: "1px solid transparent",
            background: fillBg,
            maskImage: fillMask,
            WebkitMaskImage: fillMask,
            maskComposite: "subtract, add, add, add, add, add",
            WebkitMaskComposite: "source-out, source-over, source-over, source-over, source-over, source-over",
            opacity: "var(--bg-fill-op)",
            mixBlendMode: lightSurface ? "multiply" : "soft-light",
            transition: "opacity 0.32s ease-out",
          } as CSSProperties
        }
      />

      {/* Soft halo bloom around active border arc */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute z-[3] rounded-[inherit]"
        style={
          {
            inset: `${-glowRadius}px`,
            maskImage: haloMask,
            WebkitMaskImage: haloMask,
            opacity: "var(--bg-glow-op)",
            mixBlendMode: lightSurface ? "normal" : "plus-lighter",
            transition: "opacity 0.32s ease-out",
          } as CSSProperties
        }
      >
        <span
          className="absolute rounded-[inherit]"
          style={{
            inset: `${glowRadius}px`,
            boxShadow: shadowCss,
          }}
        />
      </span>

      <div className={`relative z-[4] flex min-w-0 max-w-full flex-col rounded-[inherit] ${innerClassName}`}>
        {children}
      </div>
    </div>
  );
}
