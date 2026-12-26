"use client";

import WarmTooltip from "../reactbits/WarmTooltip";

/** Heatmap aktivitas ala GitHub — kotak nyala kalau hari itu ada task ter-log (data: activeDays). */
const DAY_MS = 86_400_000;

function fmt(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function Heatmap({ days, weeks = 12, cell = 10 }: { days: string[]; weeks?: number; cell?: number }) {
  const set = new Set(days);
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  // mulai dari Senin, (weeks-1) minggu sebelum minggu ini biar kolom rapi Senin–Minggu
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - (weeks - 1) * 7);
  const cols: string[] = [];
  for (let d = new Date(monday); d.getTime() <= today.getTime(); d = new Date(d.getTime() + DAY_MS)) cols.push(fmt(d));

  return (
    <div className="flex gap-[2px] overflow-hidden" role="img" aria-label={`Aktif ${days.length} hari dalam ${weeks} minggu terakhir`}>
      {Array.from({ length: weeks }, (_, w) => (
        <div key={w} className="flex flex-col gap-[2px]">
          {Array.from({ length: 7 }, (_, r) => {
            const date = w * 7 + r < cols.length ? cols[w * 7 + r] : null;
            const lit = date !== null && set.has(date);
            const square = (
              <span
                className={`block shrink-0 rounded-[2px] transition-transform duration-150 ${
                  lit
                    ? "bg-done hover:scale-125"
                    : date
                      ? "bg-surface-2 hover:bg-surface-3"
                      : "bg-transparent"
                }`}
                style={{ width: cell, height: cell }}
              />
            );
            if (!date) return <span key={r}>{square}</span>;
            return (
              <WarmTooltip
                key={r}
                content={
                  <span className="font-mono text-[10.5px]">
                    {date} {lit ? <span className="text-done-fg">· aktif ✓</span> : <span className="text-faint">· kosong</span>}
                  </span>
                }
              >
                {square}
              </WarmTooltip>
            );
          })}
        </div>
      ))}
    </div>
  );
}
