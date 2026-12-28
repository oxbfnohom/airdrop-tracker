<div align="center">

<img src="./src/app/icon.svg" alt="AirdropTracker Logo" width="84" height="84" />

# AirdropTracker

### Radar peluang airdrop, berita 3 grup & tracking garapan harian via 1 Bot Telegram

**Situs resmi:** **[https://airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)** · **Bot resmi:** **[@airdroptrackeridbot](https://t.me/airdroptrackeridbot)**

**Ubah ribuan pesan grup Telegram jadi berita & peluang ber-tier yang rapi, gabungkan task lintas grup otomatis tanpa duplikat, dan simpan progres tiap pengguna di workspace terisolasi dengan 1 klik START di bot resmi tanpa Google, tanpa BotFather, dan tanpa konek wallet**
Jalan dengan mode 0-token (`LLM_ENABLED=0`) maupun riset LLM opsional

<br/>

[![Next.js 16](https://img.shields.io/badge/Next.js-16%20App%20Router-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/Storage-SQLite%20WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Telegram Bot API](https://img.shields.io/badge/Auth%20%26%20Sync-Telegram%20Bot%20API-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)](https://core.telegram.org/bots/api)
[![Tailwind CSS 4](https://img.shields.io/badge/UI-Tailwind%204%20%2B%20Motion-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

[![Live App](https://img.shields.io/badge/Live%20App-airdrop--tracker--id.vercel.app-22c55e?style=flat-square)](https://airdrop-tracker-id.vercel.app)
[![Multi-User](https://img.shields.io/badge/Workspace-Terisolasi%20per%20User-38bdf8?style=flat-square)](#isolasi-data--keamanan-multi-user)
[![Zero LLM](https://img.shields.io/badge/LLM-Opsional%20(0%20Token%20Ready)-f59e0b?style=flat-square)](#environment-variables-envlocal)
[![On-Chain](https://img.shields.io/badge/Auto--Check-EVM%20V2%20%2B%20Solana-a78bfa?style=flat-square)](#fitur-utama)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

**[Live App](https://airdrop-tracker-id.vercel.app) · [Fitur Utama](#fitur-utama) · [Arsitektur](#arsitektur-sistem) · [Cara Masuk (BotFather)](#cara-pakai-untuk-pengguna-baru) · [Isolasi & Keamanan](#isolasi-data--keamanan-multi-user) · [Self-Host / VPS](#instalasi--deploy-vps) · [English README](./README.en.md)**

</div>

---

## Daftar Isi

- [Kenapa AirdropTracker](#kenapa-airdroptracker)
- [Fitur Utama](#fitur-utama)
- [Arsitektur Sistem](#arsitektur-sistem)
- [Isolasi Data & Keamanan Multi-User](#isolasi-data--keamanan-multi-user)
- [Cara Pakai untuk Pengguna Baru](#cara-pakai-untuk-pengguna-baru)
- [Environment Variables (`.env.local`)](#environment-variables-envlocal)
- [Instalasi & Deploy VPS](#instalasi--deploy-vps)
- [Catatan Jujur & Batasan](#catatan-jujur--batasan)
- [Troubleshooting](#troubleshooting)
- [Lisensi & Dukungan](#lisensi--dukungan)

---

## Kenapa AirdropTracker

Berburu airdrop dari banyak grup Telegram biasanya gagal di **empat titik yang sama**:

1. **Info dobel & tercecer di banyak grup.** Proyek yang sama dibahas berkali-kali di beberapa grup alpha, kadang dengan tautan dan misi yang terpecah — bikin bingung mana yang asli dan mana yang duplikat.
2. **Task sering ketukar antar garapan.** Menggabungkan pesan secara asal sering membuat misi proyek A nyasar ke proyek B, atau daily recap tercampur jadi kartu peluang palsu.
3. **Progres harian gampang lupa & patah streak.** Tanpa kalender harian, radar TGE, dan pengingat Telegram, garapan aktif sering kelewat begitu saja.
4. **Aplikasi publik butuh login ribet.** Kebanyakan tracker memaksa login Google atau tanda tangan wallet.

> **AirdropTracker menyatukan semuanya dalam satu dashboard cepat:** radar peluang otomatis dari grup sumber terkunci, pencocokan & dedupe misi ketat per proyek, kalender streak harian, auto-check on-chain EVM & Solana, serta **workspace privat berbasis Bot Telegram milik pengguna sendiri** — tanpa Google dan tanpa konek wallet.

---

## Fitur Utama

### 1. Workspace Privat via Bot Telegram (Multi-User)
- **Login sat-set cukup dengan `BOT_TOKEN` dari `@BotFather`** — lengkap dengan panduan 5 langkah ramah pemula dan tombol pintas langsung ke `@BotFather`.
- **Sinkronisasi lintas perangkat** lewat 1-time **Magic Link** (berlaku 5 menit, dikirim ke Telegram pemilik bot) atau **Kode Pairing 6 digit**.
- **Notifikasi real-time ke bot pribadi** — kartu progres harian yang ter-update otomatis, notifikasi garapan baru, status selesai/arsip/hapus, serta perintah `/garapan`, `/saran`, `/tge`, `/login`, `/pair`, dan `/logoutall`.
- **Data terisolasi penuh** — project, checklist, berita, TGE, wallet pantauan, status skip/garap peluang, dan streak tersimpan terpisah per `workspace_id`.

### 2. Radar Peluang & Sinkronisasi Misi Otomatis
- **Sumber grup terkunci & real-time** — memantau hanya grup sumber resmi yang dikonfigurasi (chat pribadi dan grup lain tidak pernah masuk).
- **Dedupe lintas grup & pembersihan otomatis** — posting proyek yang sama dari banyak grup digabung jadi satu kartu rapi lengkap dengan daftar link sumber aslinya.
- **Filter ketat anti-noise** — menolak otomatis *daily recap*, digest multi-proyek, garapan tutup/tanpa airdrop, dan promo *mobile-only* (`play.google.com`, `apps.apple.com`, `.apk`).
- **Penilaian Tier S/A/B/C komposit** — memperhitungkan kejelasan airdrop, *funding*, ukuran komunitas X, aktivitas komentar/reaksi di grup, serta otomatis menaikkan peluang **Instant Money** ke **Tier S**.
- **Pencocokan misi ketat per proyek** — misi baru yang masuk di grup otomatis tergabung ke garapan terkait berdasarkan kunci kampanye/domain kanonis, bukan tebakan kata generik.
- **Retensi rapi** — peluang tampil aktif hingga **4 bulan** (`-120 days`) dan feed berita hingga **3 bulan** (`-90 days`); scheduler membersihkan data kedaluwarsa & duplikat secara otomatis.

### 3. Garapan Harian, Ekosistem, Berita & TGE
- **Tambah garapan via link** — tempel URL Galxe/Zealy/Layer3/situs proyek; platform, kategori, dan kecocokan dengan arsip grup langsung terdeteksi.
- **Kategori akurat & ekosistem bertingkat** — garapan otomatis masuk jenisnya (`Testnet`, `Mainnet`, `Quest`, `Waitlist`, `NFT`, dll.). Garapan `mainnet`/`testnet` bisa memiliki anak **ekosistem** dengan checklist & streak sendiri.
- **Kalender Streak Harian (`StreakCalendar`)** — grid tanggal kalender asli, indikator intensitas, pita streak menyambung, navigasi bulan, dan ringkasan harian per proyek.
- **Checklist Galxe-style + aksi cepat** — misi sekali jalan (`1×`) tidak pernah reset; misi harian reset tiap hari; tersedia tombol **Ceklis semua / Batal semua** dan ikon hapus cepat.
- **Radar TGE & Berita per-proyek** — memantau TGE/listing proyek yang sedang digarap, berita terkelompok per proyek dari channel resmi/RSS/grup sumber, dan peringatan H-7.
- **Auto-check on-chain (tiap 30 menit)** — mendukung EVM lewat **Etherscan V2** (satu key multichain) dan **Solana** lewat public RPC (tanpa API key).

### 4. UI/UX Dual-Theme Halus (60/120fps)
- **Dua tema dengan karakter warna berbeda tapi tetap selaras:**
  - **Malam:** Obsidian `#07080c` × Ember Coral `#ff5a36` × Gold `#f5b02e` × Aurora Mint `#10d9a0`.
  - **Siang:** Pearl Sky `#edf2fa` × Electric Cobalt `#2563eb` × Solar Amber `#e69100` × Lagoon Emerald `#0ca678`.
- **Optimasi performa GPU** — border glow kartu memakai CSS custom properties yang di-throttle `rAF` (tanpa re-render React berlebih), animasi `FocusBeam` SVG kontinu, `BrandLogo` ringan tanpa `feGaussianBlur` animasi, dan polling otomatis jeda saat tab tidak aktif.
- **Siap desktop & mobile (PWA)** — floating sidebar rail di desktop, bottom nav di HP, Command Palette (`Ctrl+K`), dan ikon PWA yang tajam.

---

## Arsitektur Sistem

```mermaid
flowchart LR
    TG3["Grup Sumber Telegram\n(Terkunci)"] -->|MTProto Reader| ARCH["Arsip SQLite\n(tg_messages)"]
    ARCH --> PIPE["Pipeline Otomatis\nDedupe · Filter · Tier S/A/B/C"]
    PIPE --> OPP["Peluang Publik\n(Retensi 4 Bulan)"]
    PIPE --> SYNC["Task & News Sync\n(Strict Domain / Campaign Key)"]

    USER["Pengguna (Browser / PWA)"] -->|Https / Session Cookie| APP["AirdropTracker\nNext.js 16 + SQLite WAL"]
    APP --> WS["Workspace Privat\n(workspace_id terisolasi)"]
    WS --> BOT["Bot Telegram Pribadi\n(@BotFather · AES-256-GCM)"]
    SYNC --> WS
    OPP -->|"Garap / Skip\n(per workspace)"| WS
    CHAIN["Etherscan V2 & Solana RPC"] -->|"Auto-check 30m"| WS
```

---

## Isolasi Data & Keamanan Multi-User

Setiap pengguna memiliki ruang data yang benar-benar terpisah di database:

| Komponen | Cakupan | Perlindungan |
| :--- | :--- | :--- |
| **Garapan, Task & Streak** | Privat per `workspace_id` | Seluruh endpoint membaca & memutasi hanya dengan filter `workspace_id` dari cookie sesi. |
| **Berita, TGE & Wallet Pantauan** | Privat per `workspace_id` | Guest menerima daftar kosong; user lain tidak bisa mengakses atau menghapus milik orang lain. |
| **Status Peluang (Garap/Skip)** | Privat di `workspace_opps` | Keputusan Garap/Skip seorang user tidak menyembunyikan peluang atau membocorkan `adopted_name` ke user lain. |
| **Token Bot Telegram User** | Terenkripsi di DB | Dienkripsi dengan **AES-256-GCM**; tidak pernah dikembalikan ke client. |
| **Sesi Login Web** | Per perangkat (`sessions`) | Cookie `HttpOnly`, `SameSite=Lax`, `Secure` (HTTPS), disimpan sebagai hash **SHA-256** (TTL 30 hari). |
| **Magic Link & Kode Pairing** | Sekali pakai (5 menit) | Magic link tidak pernah dibocorkan ke respons HTTP bila pengiriman Telegram gagal; kode `/pair` wajib aktif & belum kedaluwarsa. |
| **Webhook Bot Telegram** | Per workspace | Diverifikasi secret acak menggunakan `crypto.timingSafeEqual`; `/start` tidak menimpa `chat_id` yang sudah ter-pair. |
| **Guard Host & Route Sensitif** | Level server | Pengecekan host lokal nonaktif di `production` (anti header spoofing); route admin/maintenance/userbot mengembalikan `404` untuk non-admin; cron mendukung `Bearer $CRON_TOKEN`. |

---

## Cara Pakai untuk Pengguna Baru

Tanpa akun Google dan tanpa koneksi wallet — cukup buat 1 bot gratis di Telegram:

1. Buka aplikasi **[airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)** lalu klik **Masuk dengan Bot**.
2. Klik tombol **Buka `@BotFather` di Telegram ↗**, kirim `/newbot`, lalu ikuti instruksi penamaan bot (harus berakhiran `bot`).
3. Salin **HTTP API Token** yang dikirim `@BotFather` (format `123456789:AAH...`).
4. Tempel token di aplikasi lalu klik **Hubungkan Bot**.
5. Untuk bot baru, klik **Buka Bot & Klik START** di Telegram — setelah itu progres lo langsung tersimpan & tersinkronisasi otomatis ke bot tersebut!

**Buka di perangkat lain (HP ↔ Laptop):**
- Gunakan tab **Lintas Perangkat** untuk meminta **Magic Link** (otomatis dikirim ke bot lo) atau membuat **kode pairing 6 digit** (`/pair 123456`).
- Ketik `/logoutall` di bot kapan saja untuk memutus semua sesi aktif.

---

## Environment Variables (`.env.local`)

Salin `.env.example` ke `.env.local` dan sesuaikan nilainya. **Jangan pernah commit `.env.local`, database, atau file session ke Git.**

| Variable | Wajib | Keterangan |
| :--- | :--- | :--- |
| `LLM_ENABLED` | tidak | `0` = matiin seluruh panggilan LLM (0 token); radar, dedupe, checklist manual & berita tetap jalan penuh. |
| `LLM_BASE_URL` | jika LLM nyala | Endpoint OpenAI-compatible yang bisa dijangkau dari server. |
| `LLM_API_KEY` | jika LLM nyala | API key endpoint LLM. |
| `LLM_MODEL` | jika LLM nyala | Nama model (opsional). |
| `LLM_DAILY_BUDGET` | tidak | Batas panggilan LLM per hari. |
| `TELEGRAM_BOT_TOKEN` | untuk notif global | Token bot utama dari `@BotFather` (opsional untuk mode publik multi-user). |
| `TELEGRAM_CHAT_ID` | untuk notif global | Chat ID pemilik server. |
| `TG_API_ID` / `TG_API_HASH` | untuk reader grup | Kredensial MTProto dari [my.telegram.org](https://my.telegram.org) untuk membaca grup sumber. |
| `ETHERSCAN_API_KEY` | untuk auto-check EVM | API key gratis dari Etherscan V2 (satu key untuk banyak chain EVM). |
| `SOLANA_RPC_URL` | tidak | Default memakai public mainnet RPC. |
| `APP_PIN` | opsional | Kosongkan untuk mode publik workspace Bot Telegram; isi bila ingin mengunci server pribadi dengan PIN. |
| `CRON_TOKEN` | tidak | Bearer token untuk pemanggilan `/api/cron/*` dari crontab eksternal. |
| `PORT` / `TZ` | tidak | Default port `3111` (via PM2), timezone `Asia/Jakarta`. |
| `NEWS_FEEDS` | tidak | Daftar URL RSS tambahan (pisah koma). |

---

## Instalasi & Deploy VPS

### Jalankan Lokal
```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker
npm install
cp .env.example .env.local
npm run build
npm run start
```
Buka `http://localhost:3000`. Untuk pengembangan dengan reload otomatis gunakan `npm run dev`.

### Deploy Produksi di VPS (Ubuntu, Node 20+, PM2)
```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker
npm ci
cp .env.example .env.local && chmod 600 .env.local
nano .env.local
npm run build

# Jalankan persisten via PM2 (port 3111)
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

Cek kesehatan service:
```bash
curl http://localhost:3111/api/health
```
Pastikan respons mengembalikan `"ok": true` dan `"poll_stale": false`.

**Backup otomatis:** database SQLite tersimpan di `data/airdrop.db` dan dibackup otomatis setiap hari pukul `04:30` ke `data/backups/` (menyimpan 7 hari terakhir).

---

## Catatan Jujur & Batasan

- **Task sosial (Galxe/Zealy/Layer3)** tidak bisa diverifikasi otomatis karena platform tidak menyediakan API publik — tetap berupa checklist manual. Yang otomatis adalah aktivitas **on-chain** (EVM via Etherscan V2 & Solana via RPC).
- **Mode tanpa LLM (`LLM_ENABLED=0`)** adalah mode resmi yang didukung penuh: hemat 0 token, dedupe/tiering/radar peluang/TGE/berita berbasis aturan & arsip grup tetap berjalan.
- **Jangan jalankan dua server dengan token bot yang sama secara bersamaan** agar tidak terjadi konflik polling (`getUpdates`). Set `DISABLE_TELEGRAM=1` di lingkungan dev lokal bila server produksi sudah aktif.
- **Keamanan data:** selalu simpan `.env.local` dengan izin `600`, dan jangan pernah mengunggah folder `data/`, `backups/`, atau file `*.db*` / `*.session*` ke repositori publik.

---

## Troubleshooting

- **Peluang/berita belum ter-update:** cek `/api/health` (`poll_stale`, `tg_userbot_session_ok`). Jika sesi MTProto kedaluwarsa karena login ulang di perangkat lain, sambungkan ulang dari panel admin.
- **Notifikasi bot tidak masuk ke pengguna:** pastikan pengguna sudah klik **START** di bot miliknya sendiri dan belum memblokir bot tersebut.
- **Auto-check EVM gagal:** pastikan memakai API key **Etherscan V2** (key single-chain lama tidak didukung) dan wallet sudah didaftarkan di workspace pengguna.
- **Perubahan UI belum muncul di browser:** tekan **`Ctrl + Shift + R`** (`Ctrl + F5`) untuk memuat ulang aset terbaru tanpa cache lama.

---

## Lisensi & Dukungan

Dirilis di bawah lisensi **[MIT](./LICENSE)**.

<div align="center">

Kalau AirdropTracker membantu garapan harian lo, dukungan seikhlasnya sangat berarti buat biaya server & pengembangan 🙏

**EVM** (`ETH · BSC · Base · Arbitrum · Polygon`)
```text
0x7fC9557570DB851A1463EeAB078AC6D137B3A075
```

</div>
