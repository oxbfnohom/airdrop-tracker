import Link from "next/link";
import BrandLogo from "@/components/BrandLogo";
import { BezelCard } from "@/components/MotionPrimitives";
import db from "@/lib/db";
import { ALLOWED_TG_SQL_IN } from "@/lib/tgSources";

export const dynamic = "force-dynamic";

const SOURCE_GROUPS = [
  {
    username: "airdropfind",
    name: "Airdrop Finder",
    avatar: "/groups/airdropfind.jpg",
    subs: "495.5K subs",
    note: "global · harian",
    href: "https://t.me/airdropfind",
  },
  {
    username: "airdropasc",
    name: "AIRDROP ASC",
    avatar: "/groups/airdropasc.jpg",
    subs: "43.2K subs",
    note: "kurasi · update",
    href: "https://t.me/airdropasc",
  },
  {
    username: "bangpateng_airdrop",
    name: "BANG PATENG | AIRDROP",
    avatar: "/groups/bangpateng_airdrop.jpg",
    subs: "55.9K subs",
    note: "id · sejak 2017",
    href: "https://t.me/bangpateng_airdrop",
  },
] as const;

function getLiveCounts(): { messages: number; opps: number } {
  try {
    const messages = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM tg_messages WHERE lower(chat) IN (${ALLOWED_TG_SQL_IN})`)
        .get() as { c: number }
    ).c;
    const opps = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM opportunities WHERE created_at >= datetime('now', '-120 days')`)
        .get() as { c: number }
    ).c;
    return { messages, opps };
  } catch {
    return { messages: 0, opps: 0 };
  }
}

export default function HomePage() {
  const { messages, opps } = getLiveCounts();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-between gap-8 px-5 py-6 sm:px-8 sm:py-8 lg:px-10">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/" className="group flex shrink-0 items-center gap-2.5">
          <BrandLogo size={40} />
          <span className="font-impact text-[20px] leading-none text-text transition-colors group-hover:text-accent-fg">
            Airdrop<span className="text-accent">Tracker</span>
          </span>
        </Link>

        <nav className="flex shrink-0 items-center gap-2">
          <Link
            href="/app?tab=oppo"
            className="hidden rounded-full px-3 py-1.5 font-mono text-[11.5px] text-muted transition-colors hover:text-text sm:inline-flex"
          >
            peluang
          </Link>
          <Link
            href="/login"
            className="btn-secondary min-h-9 px-3.5 font-mono text-[11.5px] font-medium lowercase text-muted hover:text-text"
          >
            konek telegram
          </Link>
          <Link
            href="/app"
            className="btn-primary min-h-9 px-4 font-mono text-[11.5px] font-bold lowercase"
          >
            masuk →
          </Link>
        </nav>
      </header>

      {/* Main Content — Scales cleanly across 1024px, 1280px, 1440px, 1920px & mobile */}
      <section className="flex flex-col gap-9 py-2 lg:gap-11">
        <div className="max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface/85 px-3 py-1 font-mono text-[10.5px] text-muted backdrop-blur-sm">
            <span className="dot-live !size-[6px]" />
            <span>
              {messages > 0
                ? `${messages.toLocaleString("id-ID")} pesan terarsip · ${opps.toLocaleString("id-ID")} peluang aktif`
                : "sinkron langsung dari 3 grup telegram"}
            </span>
          </div>

          <h1
            className="font-impact leading-[0.98] text-text"
            style={{ fontSize: "clamp(2.5rem, 6.2vw, 4.75rem)" }}
          >
            Source buat lu{" "}
            <span className="text-accent">penggarap airdrop.</span>
          </h1>

          <p className="max-w-2xl font-mono text-[13px] leading-[1.7] text-muted sm:text-[14px]">
            daripada scroll tiga grup Telegram satu-satu cuma buat nyari update, link claim, atau info testnet yang udah ketumpuk — semua kita kumpulin rapi di satu tempat. tiap berita tetap nyambung ke pesan aslinya di Telegram. kalau lo butuh nyatet checklist &amp; streak harian, cukup klik START sekali di bot resmi Telegram kita.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link
              href="/app"
              className="btn-primary min-h-11 px-6 font-mono text-[13px] font-bold lowercase"
            >
              buka berita →
            </Link>
            <Link
              href="/app?tab=oppo"
              className="btn-secondary min-h-11 px-5 font-mono text-[12.5px] font-semibold lowercase text-accent-fg hover:border-accent/55"
            >
              cek peluang
            </Link>
            <Link
              href="/app?tab=today"
              className="btn-secondary min-h-11 px-5 font-mono text-[12.5px] lowercase text-muted hover:text-text"
            >
              garapan gw
            </Link>
          </div>
        </div>

        {/* 3 Real Telegram Source Group Profiles — Aligned Side-by-Side (Finder · ASC · Bang Pateng) */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Sumber Telegram
            </p>
            <p className="font-mono text-[11px] italic text-faint">
              hanya 3 grup ini yang diambil — chat lain gak pernah masuk.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {SOURCE_GROUPS.map((g, idx) => (
              <a
                key={g.username}
                href={g.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group block min-w-0 focus:outline-none"
              >
                <BezelCard
                  delay={idx * 0.05}
                  tilt={false}
                  coreClassName="flex h-full flex-col justify-between gap-4 p-4 transition-transform duration-200 group-hover:-translate-y-0.5 lg:p-5"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-3.5">
                    <div
                      className="shrink-0 overflow-hidden rounded-full border border-border-strong bg-surface-2 shadow-sm ring-2 ring-accent/20 transition-all group-hover:ring-accent/55"
                      style={{ width: 52, height: 52, minWidth: 52, minHeight: 52 }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- local static Telegram group avatar */}
                      <img
                        src={g.avatar}
                        alt={g.name}
                        width={52}
                        height={52}
                        style={{ width: 52, height: 52, objectFit: "cover", display: "block" }}
                        loading="eager"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-[14px] font-bold leading-snug text-text transition-colors group-hover:text-accent-fg lg:text-[15px]">
                        {g.name}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-faint">
                        @{g.username}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 font-mono text-[10.5px]">
                    <span className="text-muted">
                      {g.subs} <span className="text-faint">· {g.note}</span>
                    </span>
                    <span className="shrink-0 text-accent-fg transition-transform group-hover:translate-x-0.5">
                      buka ↗
                    </span>
                  </div>
                </BezelCard>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4 font-mono text-[11px] text-faint">
        <span>airdroptracker · tanpa wallet, cukup telegram.</span>
        <div className="flex items-center gap-4">
          <a
            href="https://x.com/OxbfnoHome"
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-text"
          >
            x / @OxbfnoHome ↗
          </a>
          <a
            href="https://github.com/oxbfnohom/airdrop-tracker"
            target="_blank"
            rel="noopener noreferrer"
            className="transition-colors hover:text-text"
          >
            github ↗
          </a>
        </div>
      </footer>
    </main>
  );
}
