"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthPanel, type AuthStatePayload } from "@/components/AuthPanel";
import BrandLogo from "@/components/BrandLogo";

const TRUST_CHIPS = ["tanpa wallet", "tanpa bikin bot", "1 klik start"] as const;

export default function LoginPage() {
  const router = useRouter();
  const [auth, setAuth] = useState<AuthStatePayload | null>(null);

  const loadAuth = useCallback(async () => {
    const data = await fetch("/api/auth/me").then((r) => r.json()).catch(() => null);
    if (data) setAuth(data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch session status on mount
    void loadAuth();
  }, [loadAuth]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col items-center justify-center gap-5 overflow-x-clip px-3.5 py-8 sm:px-4 sm:py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <BrandLogo size={52} />
        <h1 className="font-impact text-[38px] leading-[0.98] text-text sm:text-[50px]">
          masuk <span className="text-accent">telegram</span>
        </h1>
        <p className="max-w-lg font-mono text-[12.5px] text-muted">
          <em>klik start sekali di bot resmi</em>, semua garapan langsung ke-track
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {TRUST_CHIPS.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface/85 px-2.5 py-1 font-mono text-[10.5px] font-medium text-muted"
            >
              <span className="size-1.5 rounded-full bg-done" />
              {chip}
            </span>
          ))}
        </div>
      </div>

      <AuthPanel
        auth={auth}
        standalone
        onAuthenticated={async () => {
          await loadAuth();
          router.push("/app");
        }}
      />

      <div className="flex flex-wrap items-center justify-center gap-4 font-mono text-xs text-muted">
        <button
          type="button"
          onClick={() => router.push("/")}
          className="cursor-pointer underline-offset-4 transition-colors hover:text-text hover:underline"
        >
          ← kembali
        </button>
        {!auth?.authenticated && (
          <>
            <span className="text-border-strong" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => router.push("/app")}
              className="cursor-pointer underline-offset-4 transition-colors hover:text-text hover:underline"
            >
              lanjut ke berita tanpa login →
            </button>
          </>
        )}
      </div>
    </main>
  );
}
