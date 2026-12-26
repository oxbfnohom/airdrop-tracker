"use client";

import { useRef } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type HTMLMotionProps,
} from "framer-motion";
import { useTheme } from "./ThemeAmbient";
import BorderGlow from "./reactbits/BorderGlow";
import Counter from "./reactbits/Counter";

export const SPRING_SNAPPY = { type: "spring" as const, stiffness: 440, damping: 32, mass: 0.75 };
export const SPRING_GENTLE = { type: "spring" as const, stiffness: 280, damping: 28, mass: 0.9 };
export const EASE_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

type GlowPreset = "hero" | "done" | "tier-s";

function glowConfig(preset: GlowPreset, isLight: boolean) {
  if (preset === "done") {
    return isLight
      ? {
          colors: ["#0ca678", "#2dd4bf", "#2563eb"],
          glowColor: "162 86 35",
          backgroundColor: "#ffffff",
          fillOpacity: 0.26,
          glowIntensity: 0.72,
        }
      : {
          colors: ["#10d9a0", "#5ef0c5", "#2dd4bf"],
          glowColor: "163 86 48",
          backgroundColor: "#12141b",
          fillOpacity: 0.3,
          glowIntensity: 0.85,
        };
  }
  if (preset === "tier-s") {
    return isLight
      ? {
          colors: ["#db2777", "#2563eb", "#f59e0b"],
          glowColor: "330 81 51",
          backgroundColor: "#ffffff",
          fillOpacity: 0.28,
          glowIntensity: 0.76,
        }
      : {
          colors: ["#f43f8e", "#ff5a36", "#f5b02e"],
          glowColor: "334 89 60",
          backgroundColor: "#12141b",
          fillOpacity: 0.32,
          glowIntensity: 0.9,
        };
  }
  // hero flagship preset
  return isLight
    ? {
        colors: ["#2563eb", "#f59e0b", "#0ca678"],
        glowColor: "221 83 53",
        backgroundColor: "#ffffff",
        fillOpacity: 0.28,
        glowIntensity: 0.78,
      }
    : {
        colors: ["#ff5a36", "#f5b02e", "#10d9a0"],
        glowColor: "14 95 62",
        backgroundColor: "#12141b",
        fillOpacity: 0.34,
        glowIntensity: 0.92,
      };
}

/**
 * Machined Double-Bezel Hardware Card with real-time cursor specular glare,
 * subtle 3D spring perspective tilt, and React Bits BorderGlow for flagship states.
 */
export function BezelCard({
  children,
  className = "",
  coreClassName = "",
  variant = "default",
  glow,
  tilt = true,
  layout = false,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  coreClassName?: string;
  variant?: "default" | "done" | "tier-s";
  glow?: GlowPreset | false;
  tilt?: boolean;
  layout?: boolean;
  delay?: number;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const coreRef = useRef<HTMLDivElement>(null);
  const rawX = useMotionValue(0.5);
  const rawY = useMotionValue(0.5);

  const smoothX = useSpring(rawX, { stiffness: 240, damping: 26 });
  const smoothY = useSpring(rawY, { stiffness: 240, damping: 26 });

  const rotateX = useTransform(smoothY, [0, 1], [2.2, -2.2]);
  const rotateY = useTransform(smoothX, [0, 1], [-2.2, 2.2]);

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = coreRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    el.style.setProperty("--mx", `${px}px`);
    el.style.setProperty("--my", `${py}px`);
    if (tilt && rect.width > 0 && rect.height > 0) {
      rawX.set(px / rect.width);
      rawY.set(py / rect.height);
    }
  }

  function onPointerLeave() {
    if (tilt) {
      rawX.set(0.5);
      rawY.set(0.5);
    }
  }

  const variantCls = variant === "done" ? "bezel-done" : variant === "tier-s" ? "bezel-tier-s" : "";
  const resolvedGlow: GlowPreset | null =
    glow === false
      ? null
      : glow ?? (variant === "done" ? "done" : variant === "tier-s" ? "tier-s" : null);

  const coreNode = (
    <div ref={coreRef} className={`bezel-core ${coreClassName}`}>
      {children}
    </div>
  );

  return (
    <motion.div
      layout={layout ? "position" : false}
      initial={{ opacity: 0, y: 12, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.36, delay, ease: EASE_EXPO }}
      style={tilt ? { rotateX, rotateY, transformPerspective: 1100 } : undefined}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className={`bezel-shell ${variantCls} ${className}`}
    >
      {resolvedGlow ? (
        <BorderGlow
          {...glowConfig(resolvedGlow, isLight)}
          lightSurface={isLight}
          borderRadius={18}
          glowRadius={16}
          edgeSensitivity={22}
          animated={resolvedGlow === "hero"}
          className="h-full"
          innerClassName="h-full"
        >
          {coreNode}
        </BorderGlow>
      ) : (
        coreNode
      )}
    </motion.div>
  );
}

/**
 * Mechanical vertical rolling odometer counter powered by React Bits Counter.
 */
export function RollingNumber({
  value,
  suffix = "",
  intro = false,
  className = "",
}: {
  value: number;
  suffix?: string;
  intro?: boolean;
  className?: string;
}) {
  return (
    <Counter
      value={value}
      suffix={suffix || undefined}
      intro={intro}
      duration={0.52}
      bounce={0.16}
      stagger={0.035}
      fade={0.12}
      motionBlur={false}
      tabular
      className={className}
    />
  );
}

/**
 * Magnetic primary CTA button — subtle spring cursor attraction + sheen sweep + tactile press.
 */
export function MagneticButton({
  children,
  className = "",
  disabled,
  ...props
}: HTMLMotionProps<"button">) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 360, damping: 22 });
  const sy = useSpring(y, { stiffness: 360, damping: 22 });

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 7;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 5;
    x.set(dx);
    y.set(dy);
  }

  function onPointerLeave() {
    x.set(0);
    y.set(0);
  }

  return (
    <motion.button
      {...props}
      disabled={disabled}
      style={{ x: sx, y: sy }}
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={SPRING_SNAPPY}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      className={`btn-primary ${className}`}
    >
      {children}
    </motion.button>
  );
}

/**
 * Choreographed tab stage — crisp vertical shift + depth focus resolve on tab switches.
 */
export function TabStage({ stageKey, children }: { stageKey: string; children: React.ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={stageKey}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.22, ease: EASE_EXPO }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
