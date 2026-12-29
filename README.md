# AirdropTracker Rust

**Web server, API, bot Telegram, sync grup, dan cron AirdropTracker dalam satu binary Rust.**

Situs live: **[airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)**  
Bot resmi: **[@airdroptrackeridbot](https://t.me/airdroptrackeridbot)**

[![Rust](https://img.shields.io/badge/Rust-2021-orange?style=for-the-badge&logo=rust)](https://www.rust-lang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-rusqlite-003B57?style=for-the-badge&logo=sqlite)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](./LICENSE)

> Source TypeScript/Next.js lama sudah diganti dengan implementasi Rust di repo ini. UI web yang sudah di-build tersedia sebagai aset statis di [`static/`](./static) dan dilayani langsung oleh server Rust. Tidak perlu Node.js, npm, atau toolchain TypeScript untuk menjalankan server.

---

## Daftar Isi

- [Fitur](#fitur)
- [Arsitektur](#arsitektur)
- [Struktur Repository](#struktur-repository)
- [Kebutuhan Build](#kebutuhan-build)
- [Quick Start](#quick-start)
- [Konfigurasi Environment](#konfigurasi-environment)
- [CLI](#cli)
- [Setup Telegram](#setup-telegram)
- [Deploy Produksi](#deploy-produksi)
- [API & Keamanan](#api--keamanan)
- [Backup & Maintenance](#backup--maintenance)
- [Catatan & Batasan](#catatan--batasan)
- [Lisensi](#lisensi)

---

## Fitur

- **Satu binary Rust** untuk HTTP server, REST API, bot Telegram, sinkronisasi grup, dan cron internal.
- **Web UI + API** memakai `hyper` + `tokio`; aset UI statis dilayani dari `STATIC_DIR` dengan fallback halaman embedded di `src/html.rs`.
- **Login multi-user via bot Telegram**: browser minta kode, user klik `/start login_<kode>` di bot pusat, browser poll sampai terverifikasi. Nonce sekali pakai dan kedaluwarsa 10 menit.
- **News 3 grup terkunci**: hanya `@airdropfind`, `@airdropasc`, dan `@bangpateng_airdrop` yang diambil. Pesan di luar tiga grup dibersihkan dari DB.
- **Sync Telegram pure Rust** memakai `grammers` (MTProto) dengan lock single-flight, retry `FLOOD_WAIT` terbatas, retensi 365 hari, dan ekstraksi berita deterministik.
- **Tracking garapan**: project, ekosistem/sub-project, task harian/mingguan/once, streak, checklist, dan progres.
- **Radar peluang & TGE**: daftar peluang airdrop, tier, aksi adopsi/lewati, dan jadwal TGE.
- **Wallet**: simpan wallet EVM/Solana dengan validasi alamat; status Etherscan mengikuti ketersediaan `ETHERSCAN_API_KEY`.
- **Bot Telegram pusat**: webhook satu endpoint, command `/start`, `/garapan`, `/berita`, `/peluang`, `/tge`, `/web`, `/stats`, `/help`, tombol inline, dan reply keyboard.
- **Cron internal**:
  - retention + dedupe cleanup 15 detik setelah boot, lalu tiap 1 jam;
  - backup SQLite harian jam 04:30 WIB, simpan 7 backup terakhir;
  - sync 3 grup tiap 5 menit setelah session `grammers` tersedia;
  - pengingat task harian jam 20:00 WIB.
- **Mode maintenance**: env `MAINTENANCE_MODE=1` atau file `data/.maintenance`; `/api/health` dan webhook bot pusat tetap bisa diakses.
- **Hardening dasar**: cookie `HttpOnly` + `SameSite=Lax` (+ `Secure`/HSTS saat `COOKIE_SECURE=1`), rate limit per bucket, body limit, security headers, proteksi path traversal, perbandingan token constant-time, dan tanpa fallback secret hardcoded.

---

## Arsitektur

```text
                    ┌──────────────────────────────┐
                    │   Browser / Web UI statis    │
                    └──────────────┬───────────────┘
                                   │ HTTP
┌──────────────────┐               ▼
│ Telegram Bot API │──webhook──► hyper + tokio (src/main.rs)
│ @airdroptracker  │               │
└──────────────────┘               ├──► engine.rs  : REST API, auth, project/task/news/opps/TGE/wallet
                                   ├──► bot.rs     : command, callback, notifikasi bot pusat
┌──────────────────┐  MTProto      ├──► cron.rs    : cleanup, backup, reminder, sync
│ 3 grup Telegram  │◄─────────────►│
└──────────────────┘  tg_scraper.rs│
                                   ▼
                           SQLite (rusqlite)
                           AIRDROP_DB (WAL, read pool)
```

- **`main.rs`** — bootstrap, config, HTTP server, routing statis, security headers, health check, graceful shutdown.
- **`engine.rs`** — seluruh dispatch `/api/*`: auth, news, opportunities, projects, tasks, TGE, wallets, onchain status, endpoint maintenance/cron.
- **`bot.rs`** — webhook bot pusat, verifikasi secret, parsing command, callback inline, pengiriman pesan.
- **`tg_scraper.rs`** — login CLI `grammers`, session storage, sync tiga grup, ekstraksi berita, lock file.
- **`cron.rs`** — background task: cleanup, backup harian, daily reminder, sync Telegram.
- **`db.rs`** — pool SQLite read/write, pragma WAL/busy timeout, backup API.
- **`security.rs`** — konfigurasi env, cookie, rate limiter, constant-time compare, header keamanan.
- **`html.rs`** — halaman landing/login/app fallback yang ditanam di binary.

---

## Struktur Repository

```text
.
├── Cargo.toml
├── Cargo.lock
├── LICENSE
├── README.md
├── README.en.md
├── .env.example
├── .gitignore
├── .gitattributes
├── src
│   ├── main.rs
│   ├── engine.rs
│   ├── bot.rs
│   ├── tg_scraper.rs
│   ├── cron.rs
│   ├── db.rs
│   ├── security.rs
│   └── html.rs
└── static
    ├── index.html
    ├── login.html
    ├── app.html
    ├── project.html
    ├── maintenance.html
    ├── groups/
    └── _next/
```

`static/` berisi build UI web siap saji (HTML, CSS, JS, font, ikon, avatar grup). Folder ini **bukan** source TypeScript; source aplikasi yang dirawat di repo ini hanya Rust di `src/`. Folder `static/` ditandai sebagai aset vendored/generated di `.gitattributes` agar GitHub Languages menghitung source Rust, bukan bundle UI.

---

## Kebutuhan Build

- Rust stable, edition 2021 (dites dengan `rustc 1.100.1` / `cargo 1.100.1`).
- Linux: compiler C untuk dependency native (`build-essential` atau `gcc`).
- `git` untuk clone.
- Opsional untuk cross-compile dari Windows/Linux ke Linux: `cargo-zigbuild` + Zig.

Dependency utama ada di `Cargo.toml`: `tokio`, `hyper`, `hyper-util`, `http`, `rusqlite` (SQLite bundled), `serde`, `serde_json`, `regex`, `sha2`, `getrandom`, `chrono`, `reqwest`, `grammers-client`, `grammers-session`, `grammers-tl-types`.

---

## Quick Start

```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker

cp .env.example .env.local
# edit .env.local sesuai kebutuhan (minimal APP_URL dan Telegram untuk fitur bot)

cargo build --release
./target/release/airdrop-tracker-rust
```

Buka `http://127.0.0.1:3111`. Untuk development cepat bisa juga `cargo run --release`.

Build tanpa `.env.local` tetap bisa start, tetapi `STATIC_DIR=static` harus diset lewat environment supaya UI penuh dilayani, dan fitur Telegram tidak aktif tanpa kredensial.

Cross-compile ke Linux dari mesin lain:

```bash
cargo zigbuild --release --target x86_64-unknown-linux-gnu.2.39
```

---

## Konfigurasi Environment

Server membaca environment proses, lalu fallback ke `.env.local` di working directory. Jangan commit `.env.local`.

| Variabel | Default / contoh | Keterangan |
|---|---|---|
| `HOST` | `127.0.0.1` | Alamat bind. Gunakan `0.0.0.0` hanya di belakang firewall/reverse proxy. |
| `PORT` | `3111` | Port HTTP server. |
| `TZ` | `Asia/Jakarta` | Zona waktu proses/cron; logika WIB juga dihitung eksplisit. |
| `AIRDROP_DB` | `data/airdrop.db` | Path SQLite. |
| `STATIC_DIR` | `static` (contoh repo) | Folder UI statis. Default internal kode: `ui-build/out`. |
| `COOKIE_SECURE` | `0` lokal, `1` produksi | `1` menambahkan atribut `Secure` dan HSTS. Fallback `NODE_ENV=production` juga dianggap aktif. |
| `MAINTENANCE_MODE` | `0` | `1`/`true`/`yes` mengaktifkan halaman maintenance. |
| `APP_URL` | `https://airdrop-tracker-id.vercel.app` | Base URL untuk link login/magic dan tombol bot. |
| `APP_PIN` | kosong | Jika diisi, mengaktifkan login PIN legacy `/api/login`. |
| `ADMIN_WORKSPACE_ID` | `1` | Workspace admin utama. |
| `CENTRAL_BOT_TOKEN` | kosong | Token bot pusat; alias: `TELEGRAM_BOT_TOKEN`. |
| `CENTRAL_BOT_USERNAME` | `airdroptrackeridbot` | Username bot tanpa `@`. |
| `CENTRAL_WEBHOOK_SECRET` | kosong | Secret di path webhook; alias: `CENTRAL_BOT_WEBHOOK_SECRET`. Jika kosong webhook ditolak (fail-closed). |
| `TELEGRAM_CHAT_ID` | kosong | Chat admin opsional untuk fallback notifikasi. |
| `TG_API_ID` / `TG_API_HASH` | kosong | Kredensial API Telegram untuk userbot `grammers`. |
| `TG_SESSION_PATH` | `data/tg-grammers.session` | Lokasi file session; default mengikuti folder `AIRDROP_DB`. |
| `DISABLE_TELEGRAM` | `0` | `1` mematikan pengiriman bot dan sync Telegram. |
| `ETHERSCAN_API_KEY` | kosong | Menandai status Etherscan tersedia; jangan pakai key publik. |
| `CRON_TOKEN` | kosong | Bearer token untuk `/api/cron/news` dan `/api/cron/onchain` dari cron eksternal. |

> Engine Rust saat ini tidak memanggil LLM. Klasifikasi peluang dan ringkasan berita berjalan deterministik/heuristik. Variabel `LLM_*` dari versi TypeScript lama tidak dibaca oleh binary Rust.

---

## CLI

```text
airdrop-tracker-rust [options]

  (tanpa argumen)   Jalankan HTTP server, webhook bot, dan cron background
  --tg-login        Login OTP Telegram interaktif sekali saja (grammers)
  --tg-sync         Sync tiga grup sekali lalu keluar
  --limit <n>       Jumlah pesan per grup untuk --tg-sync (default 40, max 500)
  --dry-run         Scan saja tanpa menulis DB (gabung dengan --tg-sync)
  --help, -h        Tampilkan bantuan
```

Contoh:

```bash
# Login userbot sekali, simpan session ke data/tg-grammers.session
./target/release/airdrop-tracker-rust --tg-login

# Tes sync tanpa menulis database
./target/release/airdrop-tracker-rust --tg-sync --limit 40 --dry-run

# Sync manual
./target/release/airdrop-tracker-rust --tg-sync --limit 40
```

Sync manual dan sync otomatis memakai lock single-flight serta lockfile `data/.tg-archive.lock`, jadi tidak akan jalan dobel. `FLOOD_WAIT` di atas 60 detik akan menghentikan sync dengan aman.

---

## Setup Telegram

### 1. Bot pusat (wajib untuk login web dan notifikasi)

1. Buat bot di [@BotFather](https://t.me/BotFather), salin token ke `CENTRAL_BOT_TOKEN`.
2. Set `CENTRAL_BOT_USERNAME` dan `APP_URL`.
3. Buat secret acak panjang untuk `CENTRAL_WEBHOOK_SECRET`.
4. Setelah server punya URL HTTPS publik, daftarkan webhook:

```bash
curl -sS "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=https://domain-anda/api/tg/central/<SECRET>"
```

Endpoint `POST /api/tg/central/<secret>` selalu terbuka meskipun maintenance mode aktif, tetapi tetap memverifikasi secret dan rate limit. Jangan bagikan token atau secret ke publik.

### 2. Userbot sync tiga grup (opsional)

1. Isi `TG_API_ID` dan `TG_API_HASH` dari [my.telegram.org](https://my.telegram.org).
2. Jalankan `./target/release/airdrop-tracker-rust --tg-login`, ikuti OTP.
3. Session tersimpan di `TG_SESSION_PATH` (default `data/tg-grammers.session`) dan tidak boleh di-commit.
4. Selama session valid, cron akan sync tiap 5 menit; atau jalankan `--tg-sync` manual.

Hanya tiga grup ini yang diproses: `airdropfind`, `airdropasc`, `bangpateng_airdrop`. Pesan grup lain tidak pernah dimasukkan ke database.

---

## Deploy Produksi

Contoh unit systemd generik:

```ini
[Unit]
Description=AirdropTracker Rust Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=airdrop
WorkingDirectory=/opt/airdrop-tracker
EnvironmentFile=/opt/airdrop-tracker/.env.local
Environment=HOST=127.0.0.1
Environment=PORT=3111
Environment=AIRDROP_DB=/opt/airdrop-tracker/data/airdrop.db
Environment=STATIC_DIR=/opt/airdrop-tracker/static
Environment=COOKIE_SECURE=1
Environment=MAINTENANCE_MODE=0
Environment=TZ=Asia/Jakarta
ExecStart=/opt/airdrop-tracker/airdrop-tracker-rust
Restart=always
RestartSec=3
MemoryMax=250M
NoNewPrivileges=true
PrivateTmp=true
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

Install dan jalankan:

```bash
sudo cp target/release/airdrop-tracker-rust /opt/airdrop-tracker/airdrop-tracker-rust
sudo chown -R airdrop:airdrop /opt/airdrop-tracker
sudo systemctl daemon-reload
sudo systemctl enable --now airdrop-tracker-rust
sudo journalctl -u airdrop-tracker-rust -f
```

Checklist produksi:

- Pasang reverse proxy HTTPS (Nginx/Caddy) di depan Rust server atau batasi port dengan firewall.
- Set `COOKIE_SECURE=1` dan `APP_URL` ke domain HTTPS publik.
- Pastikan folder `data/` bisa ditulis user service, tapi tidak bisa diakses publik.
- Jangan expose file `.env.local`, database, session, atau backup.
- Pantau `GET /api/health` (`{"ok":true,"engine":"rust",...}`).

---

## API & Keamanan

Ringkasan area endpoint:

| Area | Endpoint |
|---|---|
| Health | `GET /api/health` |
| Auth | `GET /api/auth/me`, `POST /api/auth/tg/start`, `POST /api/auth/tg/poll`, `POST /api/auth/logout`, `POST /api/auth/logout-all`, `GET/POST /api/auth/magic`, `GET/POST/PUT /api/auth/pair`, `POST /api/login` (jika `APP_PIN` diset) |
| Feed | `GET /api/news`, `GET /api/opportunities`, `POST/DELETE /api/opportunities/:id` |
| Garapan | `GET/POST /api/projects`, `GET/PATCH/DELETE /api/projects/:id`, `GET /api/projects/:id/view`, `POST /api/projects/:id/rescan`, `POST /api/projects/:id/channel`, `POST /api/projects/:id/tasks`, `POST /api/projects/:id/tasks/toggle-all`, `POST /api/tasks/:id/toggle`, `PATCH/DELETE /api/tasks/:id` |
| TGE & Wallet | `GET/POST/PATCH/DELETE /api/tge`, `DELETE /api/tge/:id`, `GET/POST /api/wallets`, `DELETE /api/wallets/:id`, `GET /api/onchain/status` |
| Bot & Cron | `POST /api/tg/central/:secret`, `POST /api/telegram/test`, `GET /api/tg-user/chats`, `POST /api/cron/news`, `POST /api/cron/onchain` |
| Maintenance | `POST /api/scan-archive`, `GET /api/maintenance/llmusage`, `POST /api/maintenance/relink`, `POST /api/maintenance/retier`, `POST /api/maintenance/sync`, `POST /api/maintenance/verifyclaims` |

Catatan keamanan:

- Endpoint user butuh session cookie yang valid; endpoint admin/cron butuh session admin atau token yang sesuai.
- Rate limit bucket: auth 20 req/menit/IP, feed 90 req/menit/IP, webhook 120 req/menit/IP.
- Body request dibatasi; path traversal ditolak; response memakai `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, dan `Referrer-Policy`, ditambah `Permissions-Policy` pada halaman HTML.
- Secret tidak boleh masuk repo. `.env.local`, `data/`, `backups/`, file session, database, key, dan certificate sudah di-ignore oleh `.gitignore`.

---

## Backup & Maintenance

- **Backup otomatis**: setiap hari 04:30 WIB ke `<folder AIRDROP_DB>/backups/airdrop-YYYY-MM-DD.db`, menyimpan 7 file terakhir.
- **Mode maintenance**: set `MAINTENANCE_MODE=1` lalu restart, atau buat file `data/.maintenance`. Halaman `/maintenance` tetap dilayani; API publik mengembalikan `503` dengan `Retry-After`; `/api/health` dan webhook bot pusat tetap terbuka.
- **Matikan Telegram saat maintenance/debug**: `DISABLE_TELEGRAM=1`.
- **Cleanup otomatis**: membersihkan pesan/berita/peluang di luar tiga grup sumber dan data yang melewati retensi.

---

## Catatan & Batasan

- Repo ini adalah backend + static UI Rust. Source frontend TypeScript/Next.js lama sudah tidak ada di tree `main`; UI yang dipakai adalah aset statis di `static/`.
- Session Telegram memakai format `grammers`; file session lama dari userbot TypeScript tidak kompatibel langsung. Login ulang dengan `--tg-login`.
- Engine Rust belum melakukan panggilan LLM; klasifikasi peluang memakai aturan deterministik/heuristik.
- Binary production sebaiknya di-build di environment yang sama dengan target (Linux x86_64) dan dijalankan sebagai service dengan batas memori.
- Jangan pernah membagikan `.env.local`, token bot, API hash, file session, atau isi database.

---

## Lisensi

MIT — lihat [LICENSE](./LICENSE).
