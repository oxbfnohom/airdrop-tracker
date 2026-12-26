"use client";

import { useId, type CSSProperties } from "react";
import { useTheme } from "./ThemeAmbient";

/**
 * Multi-layered volumetric crimson signal smoke plumes rising continuously in real time
 * from the crate's recessed signal flare canister (zero parachute, pure GPU CSS keyframes).
 */
const VOLUMETRIC_PLUMES = [
  // Deep dense crimson core plumes
  { cx: 39.2, cy: 29.0, rx: 4.8, ry: 4.1, fill: "#ff1e1a", anim: "pubg-plume-a", dur: "2.7s", delay: "0s" },
  { cx: 37.6, cy: 28.4, rx: 4.3, ry: 3.7, fill: "#ff3b2f", anim: "pubg-plume-b", dur: "3.0s", delay: "-0.55s" },
  { cx: 40.5, cy: 29.5, rx: 4.5, ry: 3.8, fill: "#e61922", anim: "pubg-plume-a", dur: "2.55s", delay: "-1.1s" },
  { cx: 38.4, cy: 28.0, rx: 5.0, ry: 4.2, fill: "#ff5745", anim: "pubg-plume-b", dur: "3.15s", delay: "-1.68s" },
  { cx: 39.8, cy: 28.8, rx: 4.2, ry: 3.6, fill: "#ff2d24", anim: "pubg-plume-a", dur: "2.85s", delay: "-2.2s" },
  // Lighter upper highlight wisps
  { cx: 38.9, cy: 27.6, rx: 3.4, ry: 3.0, fill: "#ff8573", anim: "pubg-plume-b", dur: "2.4s", delay: "-0.82s" },
];

const FLARE_EMBERS = [
  { cx: 38.6, cy: 29.5, r: 1.05, dur: "1.65s", delay: "-0.15s" },
  { cx: 40.4, cy: 30.2, r: 0.85, dur: "1.95s", delay: "-0.72s" },
  { cx: 37.8, cy: 28.8, r: 0.9, dur: "2.15s", delay: "-1.3s" },
  { cx: 39.6, cy: 29.0, r: 0.75, dur: "1.5s", delay: "-1.05s" },
];

/**
 * Flagship 3D Isometric PUBG Tactical Supply Drop Crate emblem (ZERO parachute)
 * with continuous real-time billowing volumetric crimson signal smoke & glowing flare beacon.
 */
export default function BrandLogo({ size = 46 }: { size?: number }) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const bgId = `bg-${uid}`;
  const rimId = `rim-${uid}`;
  const glowId = `glow-${uid}`;
  const groundGlowId = `gglow-${uid}`;
  const topLidId = `top-${uid}`;
  const leftRedId = `lred-${uid}`;
  const rightRedId = `rred-${uid}`;
  const leftSteelId = `lstl-${uid}`;
  const rightSteelId = `rstl-${uid}`;
  const buckleId = `bkl-${uid}`;
  const smokeWispId = `wisp-${uid}`;
  const blurSoftId = `bsoft-${uid}`;
  const blurTightId = `btight-${uid}`;

  return (
    <span
      style={{ width: size, height: size }}
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-[14px] ring-1 transition-shadow duration-500 ${
        isLight
          ? "ring-[#0c2430]/20 shadow-[0_8px_22px_-8px_rgba(220,38,38,0.42),0_2px_6px_-1px_rgba(12,36,48,0.22)]"
          : "ring-white/15 shadow-[0_10px_26px_-8px_rgba(255,45,32,0.52),inset_0_1px_0_rgba(255,255,255,0.2)]"
      }`}
      aria-hidden="true"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="block h-full w-full"
      >
        <defs>
          {/* Deep machined obsidian-tactical backdrop */}
          <linearGradient id={bgId} x1="4" y1="0" x2="60" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isLight ? "#182f3c" : "#1c202e"} />
            <stop offset="52%" stopColor={isLight ? "#0f202a" : "#10131d"} />
            <stop offset="100%" stopColor={isLight ? "#09131a" : "#07090f"} />
          </linearGradient>

          {/* Subtle metallic top bevel frame */}
          <linearGradient id={rimId} x1="8" y1="0" x2="56" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff8a7a" stopOpacity="0.65" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#ff3b2f" stopOpacity="0.28" />
          </linearGradient>

          {/* Volumetric red beacon atmospheric glow */}
          <radialGradient id={glowId} cx="64%" cy="30%" r="62%">
            <stop offset="0%" stopColor="#ff281e" stopOpacity="0.68" />
            <stop offset="38%" stopColor="#ff3d2e" stopOpacity="0.28" />
            <stop offset="76%" stopColor="#b91c1c" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#ff281e" stopOpacity="0" />
          </radialGradient>

          {/* Warm crimson bounce glow under crate */}
          <radialGradient id={groundGlowId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#ff382b" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ff382b" stopOpacity="0" />
          </radialGradient>

          {/* Signature PUBG crimson ballistic tarp gradients */}
          <linearGradient id={topLidId} x1="12" y1="22" x2="52" y2="41" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff6b57" />
            <stop offset="48%" stopColor="#ee2b2b" />
            <stop offset="100%" stopColor="#c91620" />
          </linearGradient>
          <linearGradient id={leftRedId} x1="10" y1="32" x2="32" y2="49" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#e6282a" />
            <stop offset="100%" stopColor="#a9131b" />
          </linearGradient>
          <linearGradient id={rightRedId} x1="32" y1="32" x2="54" y2="49" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#bf1921" />
            <stop offset="100%" stopColor="#7c0c15" />
          </linearGradient>

          {/* Heavy armored gunmetal-blue lower crate hull */}
          <linearGradient id={leftSteelId} x1="11" y1="40" x2="32" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4c6e94" />
            <stop offset="55%" stopColor="#2e4766" />
            <stop offset="100%" stopColor="#1e3148" />
          </linearGradient>
          <linearGradient id={rightSteelId} x1="32" y1="40" x2="53" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#2f4969" />
            <stop offset="55%" stopColor="#1c2f47" />
            <stop offset="100%" stopColor="#111d2e" />
          </linearGradient>

          {/* Machined gold/brass clasp buckle */}
          <linearGradient id={buckleId} x1="29" y1="44" x2="35" y2="51" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>

          {/* Rising continuous smoke ribbon gradient */}
          <linearGradient id={smokeWispId} x1="39" y1="31" x2="49" y2="2" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ff281e" stopOpacity="0.92" />
            <stop offset="42%" stopColor="#ff4f3d" stopOpacity="0.62" />
            <stop offset="82%" stopColor="#ff8573" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#ffb3a7" stopOpacity="0" />
          </linearGradient>

          <filter id={blurSoftId} x="-70%" y="-70%" width="240%" height="240%">
            <feGaussianBlur stdDeviation="2.1" />
          </filter>
          <filter id={blurTightId} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.15" />
          </filter>
        </defs>

        {/* Stage background + subtle tactical micro-grid + volumetric sky glow */}
        <rect width="64" height="64" fill={`url(#${bgId})`} />
        <path
          d="M0 16H64M0 32H64M0 48H64M16 0V64M32 0V64M48 0V64"
          stroke="#ffffff"
          strokeOpacity="0.035"
          strokeWidth="0.7"
        />
        <rect width="64" height="64" fill={`url(#${glowId})`} />

        {/* Subtle crimson horizon glow & grounded drop shadow */}
        <ellipse cx="32" cy="56.5" rx="22" ry="5.2" fill={`url(#${groundGlowId})`} />
        <ellipse cx="32" cy="56.8" rx="18.5" ry="3.6" fill="#000000" fillOpacity="0.65" />

        {/* REAL-TIME VOLUMETRIC CRIMSON SIGNAL SMOKE COLUMN */}
        {/* Layer 1: Continuous sinuous volumetric smoke spine (layered soft strokes — zero live SVG blur overhead) */}
        <g className="pubg-wisp-sway">
          <path
            d="M39.2 31.2 C37.2 25.0, 44.5 21.0, 42.2 14.5 C40.4 9.2, 47.6 5.6, 48.8 0.5"
            stroke={`url(#${smokeWispId})`}
            strokeWidth="12"
            strokeOpacity="0.28"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M39.2 31.2 C37.2 25.0, 44.5 21.0, 42.2 14.5 C40.4 9.2, 47.6 5.6, 48.8 0.5"
            stroke={`url(#${smokeWispId})`}
            strokeWidth="6.4"
            strokeOpacity="0.72"
            strokeLinecap="round"
            fill="none"
          />
        </g>

        {/* Layer 2: Staggered billowing volumetric smoke puffs (translucent GPU-light ellipses) */}
        <g opacity="0.88">
          {VOLUMETRIC_PLUMES.map((p, idx) => (
            <ellipse
              key={idx}
              cx={p.cx}
              cy={p.cy}
              rx={p.rx}
              ry={p.ry}
              fill={p.fill}
              fillOpacity={0.58}
              className={p.anim}
              style={
                {
                  "--smoke-dur": p.dur,
                  "--smoke-delay": p.delay,
                } as CSSProperties
              }
            />
          ))}
        </g>

        {/* Layer 3: Hot rising crimson flare sparks */}
        {FLARE_EMBERS.map((e, idx) => (
          <circle
            key={idx}
            cx={e.cx}
            cy={e.cy}
            r={e.r}
            fill="#ffe5de"
            className="pubg-spark-rise"
            style={
              {
                "--smoke-dur": e.dur,
                "--smoke-delay": e.delay,
              } as CSSProperties
            }
          />
        ))}

        {/* 3D ISOMETRIC ARMORED PUBG SUPPLY CRATE (grounded, hyper-detailed, ZERO parachute) */}
        <g>
          {/* Lower Armored Gunmetal-Steel Hull */}
          <polygon points="12.5,39.8 32,49.4 32,58.2 12.5,48.6" fill={`url(#${leftSteelId})`} />
          <polygon points="51.5,39.8 32,49.4 32,58.2 51.5,48.6" fill={`url(#${rightSteelId})`} />

          {/* Recessed armored hull panel grooves & specular edge bevels */}
          <path
            d="M15.4 43.2L29.2 50.0M15.4 46.2L29.2 53.0"
            stroke="#93c5fd"
            strokeOpacity="0.18"
            strokeWidth="1.05"
            strokeLinecap="round"
          />
          <path
            d="M48.6 43.2L34.8 50.0M48.6 46.2L34.8 53.0"
            stroke="#090d16"
            strokeOpacity="0.48"
            strokeWidth="1.05"
            strokeLinecap="round"
          />
          {/* Steel hull bottom metallic rim */}
          <path
            d="M12.5 48.6L32 58.2L51.5 48.6"
            stroke="#7ca3cc"
            strokeOpacity="0.34"
            strokeWidth="1"
            strokeLinejoin="round"
          />

          {/* Signature PUBG Red Ballistic Tarp Upper Collar */}
          <polygon points="11.6,32.0 32,41.8 32,49.4 11.6,39.8" fill={`url(#${leftRedId})`} />
          <polygon points="52.4,32.0 32,41.8 32,49.4 52.4,39.8" fill={`url(#${rightRedId})`} />

          {/* Overhanging Tarp Seam Shadow onto Steel Hull */}
          <path
            d="M11.8 39.8L32 49.6L52.2 39.8"
            stroke="#070a12"
            strokeOpacity="0.58"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />

          {/* Top Ballistic Crimson Lid */}
          <polygon points="32,22.4 52.4,32.0 32,41.8 11.6,32.0" fill={`url(#${topLidId})`} />

          {/* Taut fabric highlight ridge & specular top bevel */}
          <path d="M21.2 27.6L42.8 36.4" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1.2" strokeLinecap="round" />
          <path
            d="M12.0 32.0L32 22.6L52.0 32.0"
            stroke="#ffb4a8"
            strokeOpacity="0.78"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
          <path
            d="M12.0 32.0L32 41.8L52.0 32.0"
            stroke="#ff9185"
            strokeOpacity="0.32"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />

          {/* Heavy Dual Cross Cargo Straps wrapping tightly over top & side walls */}
          <path
            d="M21.8 27.2L42.2 36.9V53.2M42.2 27.2L21.8 36.9V53.2"
            stroke="#0b101d"
            strokeOpacity="0.58"
            strokeWidth="2.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M21.8 27.2L42.2 36.9V53.2M42.2 27.2L21.8 36.9V53.2"
            stroke="#cbd5e1"
            strokeOpacity="0.16"
            strokeWidth="0.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Crisp front vertical armor seam */}
          <line x1="32" y1="41.8" x2="32" y2="58.0" stroke="#060911" strokeOpacity="0.52" strokeWidth="1.15" />

          {/* Machined Brass/Gold Front Lock Clasp + micro highlight */}
          <polygon points="29.0,44.6 35.0,44.6 32,48.6" fill={`url(#${buckleId})`} />
          <polygon points="30.2,45.2 33.8,45.2 32,47.4" fill="#fef9c3" fillOpacity="0.55" />

          {/* Subtle glowing emerald tactical status LED on left armor plate */}
          <circle cx="17.2" cy="44.2" r="1.1" fill="#10d9a0" className="pubg-led-pulse" />

          {/* Recessed Red Signal Flare Canister emitting the live plume */}
          <ellipse cx="39.2" cy="30.8" rx="3.8" ry="2.2" fill="#ff241a" fillOpacity="0.42" className="pubg-flare-pulse" />
          <ellipse cx="39.2" cy="30.8" rx="2.1" ry="1.25" fill="#ff5a47" />
          <circle cx="39.2" cy="30.6" r="1.25" fill="#fff3ef" />
        </g>

        {/* Precision chamfered outer rim + glowing top crimson edge-light */}
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="13.25" stroke={`url(#${rimId})`} strokeWidth="1.2" />
        <line
          x1="14"
          y1="0.9"
          x2="50"
          y2="0.9"
          stroke="#ff5e4d"
          strokeOpacity="0.85"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
