# Airdrop Tracker

Web pribadi untuk tracking garapan airdrop: misi harian gaya Galxe, ekosistem sub-garapan, bot berita per-project dari grup finder Telegram (userbot), radar peluang ber-tier, TGE radar, dan auto-check aktivitas on-chain. Riset otomatis pakai LLM itu **opsional** — bisa dimatiin total (0 token) dan app tetep jalan penuh.

## Fitur

- **Tambah airdrop via link** — tempel link Galxe/Zealy/Layer3/situs project; sistem deteksi platform + kategori, lalu LLM mengisi otomatis: ringkasan, founder, funding, investor, whitepaper, docs, X, channel Telegram, risk.
- **Misi otomatis (Galxe-style)** — pas project ditambah, LLM bikinin checklist misi spesifik (mint badge, instal ekstensi, swap testnet, dll) + task rutin harian. Misi sekali-jalan (1×) gak pernah reset; daily task reset tiap hari dengan streak 🔥. Halaman detail per-project: `/project?id=<id>`.
- **Ekosistem (sub-garapan)** — garapan mainnet/testnet bisa punya anak ekosistem (mis. Elysium → Signal). Nama auto dari link-nya (gak dobel sama nama induk), task & streak sendiri, dan tampil bertingkat rapat juga di pesan Telegram. Khusus kategori mainnet/testnet.
- **Monitoring grup finder via userbot Telegram** — akun Telegram sendiri (api_id/api_hash) baca semua grup/channel yang di-join. Setiap pesan di-arsip ke `tg_messages` (retensi ±13 bulan) dan diproses: kalau nyambung ke project yang digarap → jadi berita project; kalau peluang baru → dievaluasi LLM jadi tier S/A/B/C (tab **Peluang**, Garap/Skip).
- **Deep backfill** — nambah project baru → sistem narik history grup sampai ±1 tahun ke belakang, cari semua diskusi finder soal project itu, nempel sebagai berita + bahan misi. Tombol "Scan ulang history grup" ada di halaman detail project.
- **Bot berita per-project** — channel Telegram resmi project (t.me/s scraping, auto-tebak dari handle X atau isi manual), RSS blog project (`rss_url`), plus feed umum via `NEWS_FEEDS`. Kategori: tge/snapshot/mainnet/listing/claim/deadline/tokenomics/funding; yang penting di-push ke Telegram ≤5 menit.
- **TGE radar** — LLM cuma terima TGE/listing yang dikonfirmasi finder (rumor ditolak, tanggal relatif di-resolve ke absolut). Hasilnya di tab **TGE 🚨** + alarm web kalau TGE project portofolio ≤7 hari + push Telegram.
- **Auto-check on-chain** — task bertanda on-chain dicek tiap 30 menit: EVM via Etherscan V2, Solana via public RPC (tanpa API key).
- **Digest pagi** — 07:00 WIB Telegram ngasih tau semua yang belum dikerjakan + countdown TGE.
- **Health & backup** — `/api/health` buat uptime monitor; backup SQLite otomatis tiap hari 04:30 ke `data/backups/` (disimpan 7 hari).
- **PIN login** — opsional, WAJIB diisi kalau app di-expose ke internet.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind 4 · SQLite (better-sqlite3) · node-cron · LLM via endpoint OpenAI-compatible · Telegram Bot API + userbot (teleproto).

## Setup

```bash
npm install
cp .env.example .env.local   # isi minimal LLM_* (lihat tabel di bawah)
npm run build
npm run start                # default port 3000; -- --port 3111 buat ganti
```

Buka `http://localhost:3000`, login userbot sekali (panel Telegram User: phone → OTP → 2FA kalau ada). Session tersimpan di DB.

## Environment (`.env.local`)

| Var | Wajib | Keterangan |
|---|---|---|
| `LLM_BASE_URL` | ya (untuk riset/berita) | Endpoint OpenAI-compatible, harus reachable dari tempat app jalan. |
| `LLM_API_KEY` | ya | Key endpoint LLM. |
| `LLM_MODEL` | ya | Mis. `embercloud/glm-5.3-flash`. |
| `LLM_ENABLED` | tidak | `0` = matiin semua riset LLM (0 token): checklist diisi manual, berita & radar tetep jalan dari grup. Default nyala. |
| `LLM_DAILY_BUDGET` | tidak | Batas panggilan LLM per hari biar tagihan gak meledak. |
| `TELEGRAM_BOT_TOKEN` | untuk notif | Dari @BotFather. |
| `TELEGRAM_CHAT_ID` | untuk notif | Chat ID kamu (tanya @userinfobot). |
| `TG_API_ID` / `TG_API_HASH` | untuk monitoring grup | Dari my.telegram.org. |
| `ETHERSCAN_API_KEY` | untuk auto-check EVM | Gratis di etherscan.io (V2 multichain). |
| `SOLANA_RPC_URL` | tidak | Default public mainnet RPC. |
| `APP_PIN` | WAJIB di VPS | Kosong = tanpa login. |
| `CRON_TOKEN` | tidak | Bearer token buat crontab eksternal manggil `/api/cron/*`. |
| `TZ` | tidak | Default `Asia/Jakarta`. |
| `NEWS_FEEDS` | tidak | RSS tambahan, pisah koma. |

## Cara pakai

1. Login userbot sekali, join grup finder/alpha yang mau dimonitor (semua chat yang di-join otomatis ke-watch).
2. Tempel link airdrop / Garap peluang dari tab Peluang → project + misi terbentuk otomatis (misi muncul ±1-3 menit, riset LLM jalan di background).
3. Klik "Misi →" di kartu untuk halaman detail: checklist, info riset, berita project.
4. Daftarkan wallet (EVM &/atau Solana) buat auto-check on-chain.
5. Kalau tebakan channel Telegram resmi salah, isi manual di kartu project.

## Deploy ke VPS

```bash
# di VPS (Ubuntu, Node 20+):
git clone <repo> && cd airdrop-tracker
npm install && npm run build
cp .env.example .env.local && nano .env.local   # ISI APP_PIN! LLM_BASE_URL harus reachable dari VPS

# persisten via PM2:
npx pm2 start ecosystem.config.js
npx pm2 save
npx pm2 startup    # ikutin instruksi outputnya biar PM2 nyala pas VPS reboot
```

Cek `http://<ip-vps>:3111/api/health` — harus `ok: true`. Kalau `poll_stale: true` terus, berarti ada yang macet (cek `pm2 logs airdrop-tracker`).

Setelah deploy, login userbot lagi sekali di web (session Telegram gak bisa dipindah antar IP kena flag — kalau minta OTP lagi itu normal).

Catatan penting:

- `data/airdrop.db` = semua data termasuk session userbot. Backup otomatis harian ke `data/backups/` (7 file terakhir).
- Kalau LLM-nya nitip gateway di laptop (9Router), pindahin ke endpoint yang reachable dari VPS, atau jalanin 9Router-nya di VPS itu juga.
- Cron eksternal (opsional, kalau mau jaga-jaga scheduler internal): `*/5 * * * * curl -X POST -H "Authorization: Bearer $CRON_TOKEN" http://localhost:3111/api/cron/news`.

## Catatan jujur

- Progress task di platform quest (Galxe/Zealy/Layer3) **tidak bisa diverifikasi otomatis** — tidak ada API publik. Yang bisa otomatis cuma aktivitas on-chain (EVM/Solana). Task sosial tetap checklist manual.
- Misi hasil LLM itu bahan awal — kadang perlu diedit manual; editan manual gak akan ke-timpa ulang.
- Kualitas riset tergantung model; `glm-5.3-flash` terbukti akurat untuk funding/tokenomics.
- Mode tanpa LLM (`LLM_ENABLED=0`) itu mode penuh yang didukung: gak ada riset otomatis, misi awal diinput manual — berita, radar peluang/TGE, digest Telegram, dan auto-check on-chain tetep jalan.
- Monitoring grup terbatas ke chat yang akun userbot kamu join — makin banyak grup alpha yang dijoin, makin bagus radar peluang & TGE-nya.
