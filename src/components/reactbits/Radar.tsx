"use client";

import { useEffect, useRef, type HTMLAttributes } from "react";

export interface RadarProps extends HTMLAttributes<HTMLDivElement> {
  color?: string;
  lightMode?: boolean;
  speed?: number;
  ringCount?: number;
  targets?: number;
  paused?: boolean;
}

interface Blip {
  x: number;
  y: number;
  vx: number;
  vy: number;
  pingAt: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) return [16, 217, 160];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/**
 * Interactive 60fps Canvas2D telemetry radar inspired by React Bits Radar.
 * Supports concentric range rings, perimeter ticks, rotating phosphor sweep,
 * drifting signal blips with echo ripples, mouse heat response, and light/dark palettes.
 */
export default function Radar({
  color = "#10d9a0",
  lightMode = false,
  speed = 0.9,
  ringCount = 4,
  targets = 4,
  paused = false,
  className = "",
  ...rest
}: RadarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ color, lightMode, speed, ringCount, targets, paused });

  useEffect(() => {
    propsRef.current = { color, lightMode, speed, ringCount, targets, paused };
  });

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const TAU = Math.PI * 2;
    let raf = 0;
    let visible = true;
    let last = performance.now();
    let sweep = -Math.PI * 0.35;
    let elapsed = 0;
    const pointer = { x: 0, y: 0, active: false };

    const blips: Blip[] = Array.from({ length: Math.max(1, Math.min(10, propsRef.current.targets)) }, (_, idx) => {
      const angle = (idx / Math.max(1, propsRef.current.targets)) * TAU + 0.65;
      const dist = 0.28 + ((idx * 0.19) % 0.52);
      return {
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        vx: (Math.sin(idx * 2.1) * 0.018),
        vy: (Math.cos(idx * 1.7) * 0.018),
        pingAt: -10,
      };
    });

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const s = propsRef.current;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w < 4 || h < 4) return;

      const [r, g, b] = hexToRgb(s.color);
      const rgba = (a: number) => `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
      const cx = w * 0.5;
      const cy = h * 0.52;
      const radius = Math.min(w * 0.44, h * 0.44);

      if (!s.paused && !reduce) {
        const prevSweep = sweep;
        const delta = dt * s.speed * 1.15;
        sweep = (sweep + delta) % TAU;
        elapsed += dt;

        for (const blip of blips) {
          blip.x += blip.vx * dt;
          blip.y += blip.vy * dt;
          const mag = Math.hypot(blip.x, blip.y);
          if (mag > 0.86 || mag < 0.16) {
            blip.vx = -blip.vx;
            blip.vy = -blip.vy;
          }
          const ang = (Math.atan2(blip.y, blip.x) + TAU) % TAU;
          const p0 = (prevSweep + TAU) % TAU;
          const p1 = (sweep + TAU) % TAU;
          const hit = p1 >= p0 ? ang >= p0 && ang <= p1 : ang >= p0 || ang <= p1;
          if (hit) blip.pingAt = elapsed;
        }
      }

      ctx.clearRect(0, 0, w, h);

      // Soft radial backdrop wash
      const bgGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.15);
      bgGrad.addColorStop(0, rgba(s.lightMode ? 0.09 : 0.12));
      bgGrad.addColorStop(0.65, rgba(s.lightMode ? 0.03 : 0.04));
      bgGrad.addColorStop(1, rgba(0));
      ctx.fillStyle = bgGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.15, 0, TAU);
      ctx.fill();

      // Concentric range rings
      const rings = Math.max(2, s.ringCount);
      ctx.lineWidth = 1;
      for (let i = 1; i <= rings; i++) {
        const rr = (radius * i) / rings;
        ctx.strokeStyle = rgba(i === rings ? (s.lightMode ? 0.34 : 0.32) : (s.lightMode ? 0.17 : 0.15));
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, TAU);
        ctx.stroke();
      }

      // Crosshair spokes (4 cardinal + 4 diagonal)
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.strokeStyle = rgba(i % 2 === 0 ? (s.lightMode ? 0.2 : 0.18) : (s.lightMode ? 0.1 : 0.09));
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * radius * 0.1, cy + Math.sin(a) * radius * 0.1);
        ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
        ctx.stroke();
      }

      // Perimeter calibration ticks
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * TAU;
        const major = i % 9 === 0;
        const inner = radius * (major ? 0.93 : 0.965);
        const outer = radius * (major ? 1.035 : 1.015);
        ctx.strokeStyle = rgba(major ? (s.lightMode ? 0.45 : 0.45) : (s.lightMode ? 0.2 : 0.2));
        ctx.lineWidth = major ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
        ctx.stroke();
      }

      // Phosphor sweep trail wedge (sliced arcs for universal Canvas2D support)
      const trailSpan = 1.25;
      const slices = 18;
      for (let i = 0; i < slices; i++) {
        const t0 = i / slices;
        const t1 = (i + 1) / slices;
        const a0 = sweep - trailSpan * t1;
        const a1 = sweep - trailSpan * t0;
        const strength = Math.pow(1 - t0, 2.2) * (s.lightMode ? 0.24 : 0.28);
        ctx.fillStyle = rgba(strength);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, radius, a0, a1);
        ctx.closePath();
        ctx.fill();
      }

      // Leading laser sweep arm
      ctx.strokeStyle = rgba(s.lightMode ? 0.85 : 0.92);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sweep) * radius, cy + Math.sin(sweep) * radius);
      ctx.stroke();

      // Blip targets & expanding echo rings
      for (const blip of blips) {
        const bx = cx + blip.x * radius;
        const by = cy + blip.y * radius;
        const age = elapsed - blip.pingAt;
        const echo = age >= 0 && age < 2.2 ? Math.exp(-age * 1.15) : 0.22;

        if (age >= 0 && age < 1.1) {
          const prog = age / 1.1;
          ctx.strokeStyle = rgba((1 - prog) * 0.7);
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(bx, by, 3 + prog * 13, 0, TAU);
          ctx.stroke();
        }

        ctx.fillStyle = rgba(echo * 0.3);
        ctx.beginPath();
        ctx.arc(bx, by, 5.2, 0, TAU);
        ctx.fill();

        ctx.fillStyle = rgba(Math.min(1, 0.35 + echo * 0.65));
        ctx.beginPath();
        ctx.arc(bx, by, 2.1, 0, TAU);
        ctx.fill();
      }

      // Interactive pointer thermal highlight inside scope
      if (pointer.active) {
        const dx = pointer.x - cx;
        const dy = pointer.y - cy;
        if (Math.hypot(dx, dy) <= radius) {
          const heat = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 26);
          heat.addColorStop(0, rgba(s.lightMode ? 0.35 : 0.42));
          heat.addColorStop(1, rgba(0));
          ctx.fillStyle = heat;
          ctx.beginPath();
          ctx.arc(pointer.x, pointer.y, 26, 0, TAU);
          ctx.fill();
        }
      }

      // Center origin beacon
      ctx.fillStyle = rgba(0.95);
      ctx.beginPath();
      ctx.arc(cx, cy, 2.6, 0, TAU);
      ctx.fill();

      if (!s.paused && !reduce) {
        raf = requestAnimationFrame(draw);
      }
    };

    const wake = () => {
      if (!raf && visible && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };

    const ro = new ResizeObserver(() => {
      if (container.clientWidth > 0 && container.clientHeight > 0) {
        visible = true;
      }
      resize();
      wake();
    });
    ro.observe(container);

    const io = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) wake();
    });
    io.observe(container);

    const onMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= rect.width && pointer.y <= rect.height;
    };
    const onLeave = () => {
      pointer.active = false;
    };

    const onVis = () => {
      if (!document.hidden) wake();
    };
    document.addEventListener("visibilitychange", onVis);
    container.addEventListener("pointermove", onMove, { passive: true });
    container.addEventListener("pointerleave", onLeave);
    resize();
    wake();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      container.removeEventListener("pointermove", onMove);
      container.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden ${className}`.trim()}
      {...rest}
    >
      <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
    </div>
  );
}
