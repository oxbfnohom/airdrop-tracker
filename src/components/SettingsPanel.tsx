"use client";

import { useCallback, useEffect, useState } from "react";
import type { ProjectView } from "@/lib/tracker";
import Badge from "./ui/Badge";
import ConfirmDialog from "./ui/ConfirmDialog";
import { useToast } from "./ui/Toast";
import { BezelCard } from "./MotionPrimitives";
import KeyReveal from "./reactbits/KeyReveal";
import PrecisionMeter from "./PrecisionMeter";

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <BezelCard tilt={false} coreClassName="space-y-3 p-5">
      <div>
        <h2 className="font-display text-[14px] font-bold tracking-tight text-text">{title}</h2>
        {desc && <p className="mt-1 text-xs leading-relaxed text-muted">{desc}</p>}
      </div>
      {children}
    </BezelCard>
  );
}

const inputCls = "input-well min-h-10 px-3.5 py-2 text-[13px]";
const btnGhost = "btn-secondary min-h-10 px-4 py-2 text-[12.5px] text-muted hover:text-text";

/* ── Wallet ── */
interface Wallet {
  id: number;
  label: string;
  address: string;
}

function WalletsSection() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [etherscanOn, setEtherscanOn] = useState(true);
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const toast = useToast();

  const load = useCallback(async () => {
    const data = await fetch("/api/wallets").then((r) => r.json());
    setWallets(data.wallets ?? []);
    setEtherscanOn(Boolean(data.etherscan));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch sekali pas mount
    void load();
  }, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/wallets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label, address }),
    });
    if (res.ok) {
      setLabel("");
      setAddress("");
      void load();
      toast("Wallet masuk.", "done");
    } else {
      const d = await res.json();
      toast(d.error ?? "Gagal.", "danger");
    }
  }

  return (
    <Section
      title="Wallet on-chain"
      desc="Wallet dicek tiap 30 menit. Ada transaksi hari ini, task on-chain nyentang sendiri."
    >
      {!etherscanOn && <Badge tone="warn">butuh ETHERSCAN_API_KEY di .env.local</Badge>}
      {wallets.length > 0 && (
        <ul className="space-y-1.5">
          {wallets.map((w) => (
            <li key={w.id} className="flex items-center gap-2 text-xs">
              <span className="w-20 shrink-0 truncate font-medium text-muted">{w.label || "-"}</span>
              <KeyReveal
                value={w.address}
                prefix={8}
                suffix={5}
                defaultMasked
                hideAfterMs={8000}
                onCopied={() => toast("Alamat wallet ke-copy.", "done")}
              />
              <button
                onClick={async () => {
                  await fetch(`/api/wallets/${w.id}`, { method: "DELETE" });
                  void load();
                  toast("Wallet kehapus.", "info");
                }}
                className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-xs text-faint transition-colors hover:bg-surface-2 hover:text-danger"
                aria-label={`Hapus wallet ${w.label || w.address}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap gap-2">
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="label (opsional)" className={`${inputCls} w-36`} />
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="0x…" className={`${inputCls} min-w-40 flex-1 font-mono`} />
        <button className={btnGhost} disabled={!address.trim()}>
          + wallet
        </button>
      </form>
    </Section>
  );
}

/* ── Telegram userbot ── */
function TgUserSection() {
  const [state, setState] = useState<{ configured: boolean; loggedIn: boolean } | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [needPassword, setNeedPassword] = useState(false);
  const [chatList, setChatList] = useState<Array<{ username: string; title: string; messages?: number }>>([]);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();

  const load = useCallback(async () => {
    const [s, c] = await Promise.all([
      fetch("/api/tg-user/login").then((r) => r.json()).catch(() => null),
      fetch("/api/tg-user/chats").then((r) => r.json()).catch(() => null),
    ]);
    if (s) setState(s);
    if (Array.isArray(c?.chats)) setChatList(c.chats);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch sekali pas mount
    void load();
  }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/tg-user/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code, password: password || undefined }),
    });
    const data = await res.json();
    setBusy(false);
    if (data.step === "code_sent") {
      setNeedCode(true);
      toast("Kode dikirim. Cek chat Telegram, bukan bot.", "info");
    } else if (data.step === "password_needed") {
      setNeedPassword(true);
      toast("Akun 2FA, masukin password cloud Telegram.", "warn");
    } else if (data.step === "done" || data.ok) {
      toast("Nyambung. Grup mulai ke-monitor.", "done");
      void load();
    } else {
      toast(data.error ?? "Gagal.", "danger");
    }
  }

  const lockedGroupsCard = chatList.length > 0 && (
    <div className="space-y-2 rounded-[12px] border border-border bg-well/75 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
          🔒 3 Grup Sumber Terkunci
        </span>
        <span className="font-mono text-[10px] text-done-fg">Arsip 1 thn · Peluang &amp; Berita 4 bln</span>
      </div>
      <ul className="space-y-1.5">
        {chatList.map((g) => (
          <li key={g.username} className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate font-medium text-text">
              {g.title}{" "}
              <span className="font-mono text-[10px] text-faint">@{g.username}</span>
            </span>
            <span className="shrink-0 rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-muted tabular-nums">
              {(g.messages ?? 0).toLocaleString("id-ID")} pesan
            </span>
          </li>
        ))}
      </ul>
      <div className="pt-1">
        <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            const r = await fetch("/api/maintenance/sync", { method: "POST" }).then((x) => x.json()).catch(() => null);
            setSyncing(false);
            if (r?.ok) {
              toast(`Sinkron 3 grup beres: +${r.tasksAdded} task, +${r.newsAdded} berita.`, "done");
              void load();
            } else {
              toast(r?.error ?? "Gagal sinkron.", "danger");
            }
          }}
          className={btnGhost}
        >
          {syncing ? "Menyinkronkan…" : "Sinkron & gabung task dari 3 grup"}
        </button>
      </div>
    </div>
  );

  if (state && !state.configured) {
    return (
      <Section title="Monitor grup komunitas (3 grup terkunci)" desc="Hanya mengambil data dari Airdrop Finder, BANG PATENG | AIRDROP, & AIRDROP ASC.">
        {lockedGroupsCard}
        <p className="text-xs leading-relaxed text-muted">
          Butuh <code className="text-text">TG_API_ID</code> dan <code className="text-text">TG_API_HASH</code> di{" "}
          <code>.env.local</code> (gratis dari{" "}
          <a className="text-accent hover:underline" href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">
            my.telegram.org/apps
          </a>
          ) untuk menarik pesan baru real-time.
        </p>
      </Section>
    );
  }

  return (
    <Section
      title="Monitor grup komunitas (3 grup terkunci)"
      desc="Bot & userbot dikunci ketat hanya membaca 3 grup sumber di bawah. Chat pribadi & grup lain tidak pernah masuk."
    >
      {lockedGroupsCard}
      {state?.loggedIn ? (
        <div className="space-y-2.5">
          <p className="flex items-center gap-2 text-xs text-muted">
            <Badge tone="done">aktif</Badge>
            {`${chatList.length || 3} grup terkunci ke-monitor, poll tiap 5 menit`}
          </p>
          <button
            onClick={async () => {
              setScanning(true);
              const r = await fetch("/api/scan-archive", { method: "POST" }).then((x) => x.json());
              setScanning(false);
              toast(r.ok ? `History 3 grup masuk, ${r.scanned} pesan.` : (r.error ?? "Gagal."), r.ok ? "done" : "danger");
              void load();
            }}
            disabled={scanning}
            className={btnGhost}
          >
            {scanning ? "narik history… (bisa beberapa menit)" : "Tarik history 3 grup (deep scan)"}
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+628…" className={`${inputCls} w-32 font-mono`} />
          {needCode && (
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="kode OTP" className={`${inputCls} w-24 font-mono`} />
          )}
          {needPassword && (
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password 2FA" className={`${inputCls} w-36`} />
          )}
          <button disabled={busy || !phone} className={btnGhost}>
            {busy ? "…" : needCode ? "Verifikasi" : "Kirim kode"}
          </button>
        </form>
      )}
    </Section>
  );
}

/* ── Test notifikasi ── */
function NotifSection() {
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  async function test(kind: "plain" | "digest" | "checkin") {
    setBusy(kind);
    const r = await fetch(`/api/telegram/test?kind=${kind}`).then((x) => x.json()).catch(() => null);
    setBusy(null);
    toast(r?.ok ? `Notif ${kind} keluar, cek Telegram.` : (r?.error ?? "Gagal kirim."), r?.ok ? "done" : "danger");
  }

  return (
    <Section
      title="Test notifikasi Telegram"
      desc="Cek bot lo masih nyala: digest = ringkasan pagi 07:00, checkin = pengingat 20:00, plain = pesan polos."
    >
      <div className="flex flex-wrap gap-2">
        <button onClick={() => test("digest")} disabled={busy !== null} className={btnGhost}>
          {busy === "digest" ? "mengirim…" : "Digest pagi"}
        </button>
        <button onClick={() => test("checkin")} disabled={busy !== null} className={btnGhost}>
          {busy === "checkin" ? "mengirim…" : "Pengingat 20:00"}
        </button>
        <button onClick={() => test("plain")} disabled={busy !== null} className={btnGhost}>
          {busy === "plain" ? "mengirim…" : "Pesan polos"}
        </button>
      </div>
    </Section>
  );
}

/* ── On-chain auto-check ── */
interface OnchainStatus {
  etherscan: boolean;
  lastRun: string | null;
  todayAuto: Array<{ project: string; title: string; chain: string }>;
  watched: Array<{ chain: string; c: number }>;
}

function relTime(iso: string, now: number): string {
  const mins = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "baru aja";
  if (mins < 60) return `${mins} menit lalu`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `${hours} jam lalu` : `${Math.floor(hours / 24)} hari lalu`;
}

function OnchainSection() {
  const [st, setSt] = useState<OnchainStatus | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const data = await fetch("/api/onchain/status").then((r) => r.json());
    setSt(data);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- polling client-side, setState memang post-fetch
    void load();
    const t = setInterval(() => void load(), 30_000);
    const u = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearInterval(t);
      clearInterval(u);
    };
  }, [load]);

  const minsAgo = st?.lastRun ? Math.max(0, Math.floor((now - new Date(st.lastRun).getTime()) / 60_000)) : null;
  const fresh = minsAgo !== null ? minsAgo < 35 : false;
  const freshnessPct = minsAgo === null ? 0 : Math.max(8, Math.min(100, Math.round(((35 - Math.min(35, minsAgo)) / 35) * 100)));
  const watchedTotal = st ? st.watched.reduce((n, w) => n + w.c, 0) : 0;

  return (
    <Section
      title="On-chain auto-check"
      desc="Tiap 30 menit cron ngecek transaksi wallet. Ada aktivitas hari ini, task nyentang sendiri."
    >
      {st === null ? (
        <span className="text-xs text-faint">loading…</span>
      ) : (
        <div className="space-y-3 rounded-[12px] border border-border bg-well/75 p-3.5">
          <PrecisionMeter
            compact
            label="Kesehatan Cron (siklus 30m)"
            valueLabel={st.lastRun ? relTime(st.lastRun, now) : "belum jalan"}
            pct={!st.etherscan ? 0 : freshnessPct}
            color={!st.etherscan ? "var(--warn)" : fresh ? "var(--done)" : "var(--warn)"}
            statusLabel={!st.etherscan ? "API KEY" : fresh ? "GOOD" : st.lastRun ? "MACET" : "STANDBY"}
            statusTone={!st.etherscan ? "warn" : fresh ? "done" : st.lastRun ? "warn" : "neutral"}
          />
          <PrecisionMeter
            compact
            label="Task On-chain Dipantau"
            valueLabel={watchedTotal > 0 ? `${watchedTotal} task · ${st.watched.length} chain` : "0 task"}
            pct={watchedTotal > 0 ? Math.min(100, watchedTotal * 20) : 0}
            color="var(--accent)"
            statusLabel={watchedTotal > 0 ? "AKTIF" : "KOSONG"}
            statusTone={watchedTotal > 0 ? "accent" : "neutral"}
          />
          <PrecisionMeter
            compact
            label="Kecentang Otomatis Hari Ini"
            valueLabel={`${st.todayAuto.length} selesai`}
            pct={watchedTotal > 0 ? Math.min(100, Math.round((st.todayAuto.length / watchedTotal) * 100)) : 0}
            color="var(--done)"
            statusLabel={st.todayAuto.length > 0 ? "SYNCED" : "MENUNGGU"}
            statusTone={st.todayAuto.length > 0 ? "done" : "neutral"}
          />
        </div>
      )}

      {st && !st.etherscan && (
        <Badge tone="warn">butuh ETHERSCAN_API_KEY di .env.local (chain EVM gak kecekin)</Badge>
      )}

      {st && st.watched.length > 0 && (
        <p className="font-mono text-[11px] text-muted">
          di-watch: {st.watched.map((w) => `${w.chain} (${w.c})`).join(", ")}
        </p>
      )}
      {st && st.watched.length === 0 && (
        <p className="text-[11px] leading-relaxed text-faint">
          Belum ada task on-chain yang di-watch. Pas bikin task, centang &quot;on-chain&quot; dan pilih chain-nya.
        </p>
      )}

      {st && st.todayAuto.length > 0 && (
        <div className="space-y-1">
          <p className="font-mono text-[10px] uppercase tracking-widest text-faint">Log otomatis hari ini</p>
          <ul className="space-y-1">
            {st.todayAuto.map((a, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className="text-done">✓</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-muted">{a.project}</span>, {a.title}
                </span>
                <span className="shrink-0 font-mono text-[10px] text-accent">{a.chain}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

/* ── Arsip ── */
function ArchiveSection({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<ProjectView[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDel, setConfirmDel] = useState<ProjectView | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    const [a, d] = await Promise.all([
      fetch("/api/projects?status=archived").then((r) => r.json()),
      fetch("/api/projects?status=done").then((r) => r.json()),
    ]);
    setItems([...(a.projects ?? []), ...(d.projects ?? [])]);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch sekali pas mount
    void load();
  }, [load]);

  async function restore(p: ProjectView) {
    await fetch(`/api/projects/${p.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "active" }),
    });
    void load();
    onChanged();
    toast(`${p.name} balik ke garapan.`, "done");
  }

  return (
    <Section title="Arsip" desc="Project yang udah lu arsipkan / tandain selesai. Restore buat balikin ke garapan.">
      {loading ? (
        <p className="text-xs text-faint">loading…</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-faint">Arsip kosong.</p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((p) => (
            <li key={p.id} className="flex items-center gap-2 text-xs">
              <Badge>{p.status}</Badge>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button onClick={() => restore(p)} className="shrink-0 font-mono text-[11px] text-accent hover:underline">
                restore
              </button>
              <button
                onClick={() => setConfirmDel(p)}
                className="shrink-0 font-mono text-[11px] text-faint transition-colors hover:text-danger"
              >
                hapus
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirmDel !== null}
        title={`Hapus ${confirmDel?.name ?? ""}?`}
        description="Berita & misinya ikut kehapus permanen. Gak bisa dibalikin."
        onCancel={() => setConfirmDel(null)}
        onConfirm={async () => {
          if (confirmDel) {
            await fetch(`/api/projects/${confirmDel.id}`, { method: "DELETE" });
            setConfirmDel(null);
            void load();
            toast("Kehapus permanen.", "danger");
          }
        }}
      />
    </Section>
  );
}

export default function SettingsPanel({
  onChanged,
  isAdmin = false,
}: {
  onChanged: () => void;
  isAdmin?: boolean;
}) {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {isAdmin && <NotifSection />}
      {isAdmin && <TgUserSection />}
      <WalletsSection />
      <OnchainSection />
      <ArchiveSection onChanged={onChanged} />
    </div>
  );
}