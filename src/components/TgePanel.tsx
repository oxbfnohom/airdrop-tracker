"use client";

import { BezelCard } from "./MotionPrimitives";
import { useTheme } from "./ThemeAmbient";
import Radar from "./reactbits/Radar";
import SplitFlapText from "./reactbits/SplitFlapText";

export interface TgeEvent {
  id: number;
  name: string;
  tge_date: string | null;
  note: string;
  source: string;
  link: string;
  project_name: string | null;
  created_at: string;
}

export function daysUntil(date: string | null): number | null {
  if (!date) return null;
  return Math.ceil((new Date(date + "T00:00:00").getTime() - Date.now()) / 86_400_000);
}

/** Radar TGE dalam satu BezelCard utuh dengan live sweep React Bits Radar saat standby. */
export default function TgePanel({ events, onDismiss }: { events: TgeEvent[]; onDismiss: (id: number) => void }) {
  const { theme } = useTheme();
  const isLight = theme === "light";

  return (
    <BezelCard tilt={false} delay={0.14} coreClassName="p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width={14}
            height={14}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="text-accent"
          >
            <path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" />
            <path d="M4 6h.01" />
            <path d="M2.29 9.62A10 10 0 1 0 21.31 8.35" />
            <path d="M16.24 7.76A6 6 0 1 0 8.23 16.67" />
            <path d="M12 18h.01" />
            <path d="M17.99 11.66A6 6 0 0 1 15.77 16.67" />
            <circle cx="12" cy="12" r="2" />
            <path d="m13.41 10.59 5.66-5.66" />
          </svg>
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-text">
            TGE Radar
          </h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-muted">
          <span className="size-1.5 rounded-full bg-done" />
          {events.length > 0 ? `${events.length} aktif` : "live scan"}
        </span>
      </div>

      {events.length === 0 ? (
        <div className="mt-3 overflow-hidden rounded-[13px] border border-border bg-well/85">
          <div className="relative h-[132px] w-full">
            <Radar
              color={isLight ? "#0ca678" : "#10d9a0"}
              lightMode={isLight}
              speed={0.85}
              ringCount={4}
              targets={4}
              className="h-full w-full"
            />
            <span className="pointer-events-none absolute top-2 left-2.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
              360° FEED
            </span>
            <span className="pointer-events-none absolute top-2 right-2.5 font-mono text-[9px] text-done-fg">
              SYNC OK
            </span>
          </div>
          <div className="border-t border-border bg-surface/65 px-3 py-2.5">
            <p className="text-[12px] font-semibold text-text">Radar aktif memantau</p>
            <p className="mt-0.5 text-[11px] leading-snug text-faint">
              Jadwal TGE &amp; listing dari finder otomatis masuk di sini.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {events.map((e) => {
            const d = daysUntil(e.tge_date);
            const isMine = Boolean(e.project_name);
            const soon = d !== null && d >= 0 && d <= 7;
            return (
              <div
                key={e.id}
                className={`rounded-[12px] border p-3 transition-colors ${
                  soon
                    ? "border-warn/45 bg-warn/10"
                    : isMine
                      ? "border-done/35 bg-done/8"
                      : "border-border bg-well/70"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-text">
                      {soon && <span className="animate-pulse-dot size-1.5 shrink-0 rounded-full bg-warn" />}
                      <span className="truncate">{e.name}</span>
                    </p>
                    {e.note && <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted">{e.note}</p>}
                    <p className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-faint">
                      {e.tge_date && (
                        <SplitFlapText
                          text={d === null ? e.tge_date : d < 0 ? `LEWAT ${Math.abs(d)}H` : d === 0 ? "HARI INI" : `T-${d}H`}
                          tone={soon ? "warn" : isMine ? "done" : "neutral"}
                        />
                      )}
                      <a href={e.link} target="_blank" rel="noreferrer" className="truncate hover:text-accent hover:underline">
                        {e.source.replace(/^tg:/, "")}
                      </a>
                      {isMine ? ` · ${e.project_name}` : ""}
                    </p>
                  </div>
                  <button
                    onClick={() => onDismiss(e.id)}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-danger"
                    title="Buang event ini"
                    aria-label={`Buang event ${e.name}`}
                  >
                    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                      <path d="M18 6 6 18M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </BezelCard>
  );
}
