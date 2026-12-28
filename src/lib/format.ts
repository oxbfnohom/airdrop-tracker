/**
 * Parse timestamp DB (SQLite UTC "YYYY-MM-DD HH:MM:SS", ISO, atau tanggal "YYYY-MM-DD")
 * secara akurat tanpa geser timezone 7 jam di browser WIB.
 */
export function parseDbDate(s: string): Date {
  const raw = (s ?? "").trim();
  if (!raw) return new Date(NaN);
  // Date-only "YYYY-MM-DD" → tengah hari lokal biar gak geser hari
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T12:00:00+07:00`);
  }
  // Sudah punya Z atau offset timezone (+07:00, -05:00)
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    return new Date(raw);
  }
  // SQLite UTC "YYYY-MM-DD HH:MM:SS" (atau ISO tanpa Z) → wajib perlakukan sebagai UTC
  return new Date(`${raw.replace(" ", "T")}Z`);
}

/**
 * Waktu relatif bahasa Indonesia — biar kebaca sekilas tanpa mikir.
 * "baru saja", "5 mnt lalu", "3 jam lalu", "kemarin", "4 hari lalu",
 * lebih lama dari seminggu → tanggal singkat ("13 Okt").
 */
export function timeAgo(s: string): string {
  const d = parseDbDate(s);
  if (isNaN(d.getTime())) return s;
  const mnt = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mnt < 1) return "baru saja";
  if (mnt < 60) return `${mnt} mnt lalu`;
  const jam = Math.floor(mnt / 60);
  if (jam < 24) return `${jam} jam lalu`;
  const hari = Math.floor(jam / 24);
  if (hari === 1) return "kemarin";
  if (hari < 7) return `${hari} hari lalu`;
  return d.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
}
