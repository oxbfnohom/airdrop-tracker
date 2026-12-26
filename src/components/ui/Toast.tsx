"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import SwipeToast from "../reactbits/SwipeToast";

type Tone = "info" | "done" | "warn" | "danger";
interface Toast {
  id: number;
  msg: string;
  tone: Tone;
}

const ToastCtx = createContext<(msg: string, tone?: Tone) => void>(() => {});

/** Hook notifikasi kecil — paling gampang: const toast = useToast(); toast("beres", "done") */
export function useToast() {
  return useContext(ToastCtx);
}

const TONE_COLOR: Record<Tone, string> = {
  info: "var(--accent)",
  done: "var(--done)",
  warn: "var(--warn)",
  danger: "var(--danger)",
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((msg: string, tone: Tone = "info") => {
    const id = ++seq.current;
    setToasts((prev) => [...prev.slice(-2), { id, msg, tone }]);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      {/* fixed di bawah kanan desktop / tengah mobile, di atas bottom nav */}
      <div className="pointer-events-none fixed inset-x-0 bottom-16 z-50 flex flex-col items-center gap-2 px-4 md:inset-x-auto md:right-6 md:bottom-6 md:items-end max-md:bottom-20">
        <AnimatePresence mode="popLayout">
          {toasts.map((t) => (
            <SwipeToast
              key={t.id}
              title={t.msg}
              accentColor={TONE_COLOR[t.tone]}
              duration={3500}
              onDismiss={() => dismiss(t.id)}
            />
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}
