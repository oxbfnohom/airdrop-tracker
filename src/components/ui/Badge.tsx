/** Badge kecil — subtle tinted pill dengan kontras AA+ di Dark & Light. */
type Tone = "neutral" | "accent" | "done" | "warn" | "danger" | "tier-s" | "tier-a" | "tier-b" | "tier-c";

const TONES: Record<Tone, string> = {
  neutral: "border-border bg-surface-2 text-muted",
  accent: "border-accent/25 bg-accent/10 text-accent-fg",
  done: "border-done/25 bg-done/10 text-done-fg",
  warn: "border-warn/25 bg-warn/10 text-warn-fg",
  danger: "border-danger/25 bg-danger/10 text-danger-fg",
  "tier-s": "border-tier-s/30 bg-tier-s/10 text-tier-s",
  "tier-a": "border-tier-a/30 bg-tier-a/10 text-tier-a",
  "tier-b": "border-tier-b/30 bg-tier-b/10 text-tier-b",
  "tier-c": "border-tier-c/30 bg-tier-c/10 text-tier-c",
};

export default function Badge({
  tone = "neutral",
  title,
  children,
}: {
  tone?: Tone;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      title={title}
      className={`inline-flex max-w-full items-center rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium leading-tight tracking-tight ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}
