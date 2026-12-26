"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { MotionConfig, motion, useScroll, useSpring } from "framer-motion";
import ClickSpark from "./reactbits/ClickSpark";
import { WarmTooltipGroup } from "./reactbits/WarmTooltip";

export type ThemeMode = "dark" | "light";

interface ThemeContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (t: ThemeMode) => void;
}

const ThemeCtx = createContext<ThemeContextValue>({
  theme: "dark",
  toggleTheme: () => {},
  setTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeCtx);
}

const STORAGE_KEY = "airdrop-tracker-theme";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("dark");
  const cursorGridRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll();
  const smoothScroll = useSpring(scrollYProgress, { stiffness: 260, damping: 32, restDelta: 0.001 });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const initial: ThemeMode = saved === "light" ? "light" : "dark";
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync persisted preference once on mount
      setThemeState(initial);
      document.body.dataset.theme = initial;
    } catch {
      document.body.dataset.theme = "dark";
    }
  }, []);

  useEffect(() => {
    document.body.dataset.theme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = theme === "light" ? "#edf2fa" : "#07080c";
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* ignore private-mode storage failures */
    }
  }, [theme]);

  // Smooth rAF GPU-composited cursor glow (transform translate3d only — zero mask repaint, skipped on touch)
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    let raf = 0;
    let mx = window.innerWidth * 0.55;
    let my = window.innerHeight * 0.18;

    const flush = () => {
      raf = 0;
      if (cursorGridRef.current) {
        cursorGridRef.current.style.transform = `translate3d(${mx - 190}px, ${my - 190}px, 0)`;
      }
    };

    const onMove = (e: PointerEvent) => {
      mx = e.clientX;
      my = e.clientY;
      if (!raf) raf = window.requestAnimationFrame(flush);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const setTheme = useCallback((t: ThemeMode) => setThemeState(t), []);
  const toggleTheme = useCallback(() => setThemeState((prev) => (prev === "dark" ? "light" : "dark")), []);

  const sparkPalette =
    theme === "light"
      ? ["#2563eb", "#0ca678", "#f59e0b"]
      : ["#ff5a36", "#10d9a0", "#f5b02e"];

  return (
    <MotionConfig reducedMotion="user">
      <ThemeCtx.Provider value={{ theme, toggleTheme, setTheme }}>
        <motion.div className="scroll-track-bar" style={{ scaleX: smoothScroll }} aria-hidden="true" />
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
          <div className="coord-grid" />
          <div ref={cursorGridRef} className="coord-grid-cursor" />
          <div className="horizon-bloom" />
        </div>
        <div className="grain-veil" aria-hidden="true" />
        <WarmTooltipGroup delay={250} warmWindow={550}>
          <ClickSpark
            sparkColor={sparkPalette}
            sparkSize={theme === "light" ? 9 : 10}
            sparkRadius={theme === "light" ? 20 : 22}
            sparkCount={8}
            sparkWidth={1.7}
            duration={400}
            shape="streak"
            glow={theme === "light" ? 0.2 : 0.6}
            className="relative z-10"
          >
            {children}
          </ClickSpark>
        </WarmTooltipGroup>
      </ThemeCtx.Provider>
    </MotionConfig>
  );
}
