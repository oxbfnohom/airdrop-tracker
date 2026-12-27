import Link from "next/link";
import BrandLogo from "@/components/BrandLogo";

const HIGHLIGHTS = [
  {
    num: "01",
    title: "berita 3 grup",
    desc: "pembahasan asli dari airdrop finder, bang pateng & airdrop asc lengkap link pesan.",
  },
  {
    num: "02",
    title: "peluang ber-tier",
    desc: "disaring otomatis tanpa recap & duplikat. instant money langsung tier s.",
  },
  {
    num: "03",
    title: "garapan opsional",
    desc: "konek bot telegram lo kalau mau simpan checklist, streak & notif harian.",
  },
] as const;

export default function WelcomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col justify-center gap-8 px-5 py-12 sm:px-8">
      <div className="flex items-center gap-3">
        <BrandLogo size={52} />
        <div>
          <p className="font-impact text-[22px] leading-none text-text">
            Airdrop<span className="text-accent">Tracker</span>
          </p>
          <p className="mt-1 font-mono text-[10.5px] italic text-faint">
            live · 3 grup telegram terkunci.
          </p>
        </div>
      </div>

      <div className="space-y-4">
        <h1 className="font-impact text-[46px] leading-[0.96] text-text sm:text-[68px]">
          berita dulu. <span className="text-accent">garap belakangan.</span>
        </h1>
        <p className="max-w-xl font-mono text-[13.5px] leading-relaxed text-muted sm:text-[14.5px]">
          semua update airdrop dari <em className="text-text">3 grup telegram</em> dalam satu halaman. lengkap{" "}
          <strong className="text-text">nama grup</strong>, <strong className="text-text">pembahasan asli</strong>, dan{" "}
          <strong className="text-text">link sumber</strong>.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/"
          className="btn-primary min-h-11 px-6 font-mono text-[13px] font-bold lowercase"
        >
          buka berita →
        </Link>
        <Link
          href="/?tab=oppo"
          className="btn-secondary min-h-11 px-5 font-mono text-[12.5px] font-semibold lowercase text-accent-fg hover:border-accent/50"
        >
          peluang
        </Link>
        <Link
          href="/login"
          className="btn-secondary min-h-11 px-5 font-mono text-[12.5px] lowercase text-muted hover:text-text"
        >
          konek bot (opsional)
        </Link>
      </div>

      <div className="grid gap-3 border-t border-border/80 pt-6 sm:grid-cols-3">
        {HIGHLIGHTS.map((h) => (
          <div
            key={h.num}
            className="rounded-[14px] border border-border bg-surface/80 p-4"
          >
            <p className="font-mono text-[10.5px] font-bold text-accent-fg tabular-nums">{h.num}</p>
            <p className="mt-1 font-impact text-[20px] leading-none text-text">{h.title}</p>
            <p className="mt-2 font-mono text-[11.5px] leading-relaxed text-muted">{h.desc}</p>
          </div>
        ))}
      </div>
    </main>
  );
}
