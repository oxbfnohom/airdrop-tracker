"use client";

import { useEffect } from "react";

/** Daftarin service worker (khusus production — di dev lokal otomatis bersihin cache SW lama biar perubahan selalu langsung tampil). */
export default function PWARegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const isLocal =
      window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocal || process.env.NODE_ENV !== "production") {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ("caches" in window) {
        void caches
          .keys()
          .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tracker-shell-")).map((k) => caches.delete(k))))
          .catch(() => {});
      }
      return;
    }
    const t = setTimeout(() => void navigator.serviceWorker.register("/sw.js").catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, []);
  return null;
}
