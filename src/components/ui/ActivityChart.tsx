"use client";

import { useId, useState } from "react";
import { motion } from "framer-motion";
import { BezelCard, EASE_EXPO, RollingNumber } from "../MotionPrimitives";

const HARI = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function lastDays(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getTime() - i * 86_400_000);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`);
  }
  return out;
}

function smoothPath(pts: Array<[number, number]>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}

export default function ActivityChart({
  title,
  data,
  color = "var(--accent)",
  days = 7,
  delay = 0,
  seriesKey = "default",
  headerSlot,
  className = "",
}: {
  title: string;
  data: Map<string, number>;
  color?: string;
  days?: number;
  delay?: number;
  seriesKey?: string;
  headerSlot?: React.ReactNode;
  className?: string;
}) {
  const raw = useId();
  const gid = `g${raw.replace(/[^a-zA-Z0-9]/g, "")}`;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const labels = lastDays(days);
  const values = labels.map((d) => data.get(d) ?? 0);
  const total = values.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...values);
  const H = 36;
  const PAD = 3.5;
  const step = (100 - PAD * 2) / Math.max(1, labels.length - 1);
  const y = (v: number) => H - (v / max) * (H - 5.5) - 2.5;
  const P = values.map((v, i) => [PAD + i * step, y(v)] as [number, number]);

  const line = smoothPath(P);
  const area = `${line} L${P[P.length - 1][0].toFixed(2)},${H} L${P[0][0].toFixed(2)},${H} Z`;
  const last = P.length - 1;
  const shownVal = hoverIdx !== null ? values[hoverIdx] : total;
  const shownSub =
    hoverIdx !== null
      ? `${HARI[new Date(labels[hoverIdx] + "T12:00:00").getDay()]} · ${labels[hoverIdx].slice(5)}`
      : `dalam ${days} hari`;

  return (
    <BezelCard delay={delay} className={`h-full ${className}`} coreClassName="flex h-full flex-col justify-between p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-[13px] font-bold tracking-[-0.02em] text-text">{title}</h3>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-[24px] font-extrabold leading-none tracking-[-0.035em] text-text tabular-nums">
              <RollingNumber value={shownVal} />
            </span>
            <span className="font-mono text-[10px] text-faint">{shownSub}</span>
          </div>
        </div>
        {headerSlot}
      </div>

      <svg
        key={seriesKey}
        viewBox="0 0 100 45"
        className="mt-2.5 w-full overflow-visible"
        role="img"
        aria-label={`${title}: ${values.join(", ")}`}
        onPointerLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.3" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.33, 0.66].map((f) => (
          <line
            key={f}
            x1="0"
            y1={(H * f).toFixed(1)}
            x2="100"
            y2={(H * f).toFixed(1)}
            stroke="var(--border)"
            strokeWidth="0.3"
            strokeDasharray="1.2 1.8"
          />
        ))}
        <line x1="0" y1={H + 0.5} x2="100" y2={H + 0.5} stroke="var(--border)" strokeWidth="0.35" />

        {/* Vertical crosshair line on hovered day */}
        {hoverIdx !== null && (
          <line
            x1={P[hoverIdx][0].toFixed(2)}
            y1="1.5"
            x2={P[hoverIdx][0].toFixed(2)}
            y2={H}
            stroke={color}
            strokeWidth="0.45"
            strokeDasharray="1.2 1.2"
            opacity="0.55"
          />
        )}

        <motion.path
          d={area}
          fill={`url(#${gid})`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.55, delay: 0.15, ease: EASE_EXPO }}
        />
        <motion.path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={{ pathLength: 0, opacity: 0.45 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 0.8, ease: EASE_EXPO }}
          style={{ filter: `drop-shadow(0 0 2.5px color-mix(in srgb, ${color} 55%, transparent))` }}
        />
        {P.map(([x, yy], i) => {
          const isHot = hoverIdx === i || (hoverIdx === null && i === last);
          return (
            <motion.g
              key={labels[i]}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.1 + i * 0.045, ease: EASE_EXPO }}
              onPointerEnter={() => setHoverIdx(i)}
              className="cursor-pointer"
            >
              {/* Generous invisible hit column for effortless day scrubbing */}
              <rect x={(x - step / 2).toFixed(2)} y="0" width={step.toFixed(2)} height="44" fill="transparent" />
              {isHot && (
                <motion.circle
                  cx={x.toFixed(2)}
                  cy={yy.toFixed(2)}
                  fill={color}
                  initial={{ r: 2.2, opacity: 0.35 }}
                  animate={{ r: [2.2, 4.4, 2.2], opacity: [0.38, 0.06, 0.38] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
                />
              )}
              <circle
                cx={x.toFixed(2)}
                cy={yy.toFixed(2)}
                r={isHot ? "1.7" : "0.95"}
                fill={isHot ? color : "var(--surface)"}
                stroke={color}
                strokeWidth="0.6"
              />
            </motion.g>
          );
        })}
        {labels.map((d, i) => {
          const isHot = hoverIdx === i || (hoverIdx === null && i === last);
          return (
            <text
              key={d}
              x={(PAD + i * step).toFixed(2)}
              y={H + 4.4}
              textAnchor="middle"
              fontSize="2.8"
              fontWeight={isHot ? "700" : "400"}
              fill={isHot ? "var(--text)" : "var(--faint)"}
              fontFamily="var(--font-mono), monospace"
            >
              {HARI[new Date(d + "T12:00:00").getDay()]}
            </text>
          );
        })}
      </svg>
    </BezelCard>
  );
}
