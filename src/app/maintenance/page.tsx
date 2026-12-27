import Link from "next/link";
import BrandLogo from "@/components/BrandLogo";

export const metadata = {
  title: "Maintenance · AirdropTracker",
  description: "Sedang dalam pemeliharaan dan perbaikan.",
};

export default function MaintenancePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-6 px-5 py-12 text-center">
      <div className="relative">
        <BrandLogo size={68} />
      </div>

      <div className="space-y-3">
        <p className="inline-flex items-center gap-2 rounded-full border border-warn/40 bg-warn/12 px-3 py-1 font-mono text-[10.5px] font-semibold lowercase tracking-[0.06em] text-warn-fg">
          <span className="size-1.5 animate-pulse rounded-full bg-warn" />
          maintenance · perbaikan
        </p>

        <h1 className="font-impact text-[42px] leading-[0.98] text-text sm:text-[54px]">
          lagi <span className="text-accent">maintenance.</span>
        </h1>

        <p className="mx-auto max-w-md font-mono text-[13px] leading-relaxed text-muted">
          kita lagi banyak perbaikan &amp; perapihan biar makin akurat dan nyaman dipakai.{" "}
          <em className="text-text">data &amp; bot lo tetap aman.</em>
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <Link
          href="/"
          className="btn-primary min-h-10 px-5 font-mono text-[12px] font-bold lowercase"
        >
          cek lagi
        </Link>
        <a
          href="https://x.com/OxbfnoHome"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary min-h-10 px-4 font-mono text-[12px] lowercase text-muted hover:text-text"
        >
          update di x ↗
        </a>
      </div>

      <p className="font-mono text-[10.5px] italic text-faint">
        makasih udah sabar nunggu — bentar lagi balik.
      </p>
    </main>
  );
}
