# AirdropTracker Rust

**AirdropTracker web server, API, Telegram bot, group sync, and cron in one Rust binary.**

Live site: **[airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)**  
Official bot: **[@airdroptrackeridbot](https://t.me/airdroptrackeridbot)**

[![Rust](https://img.shields.io/badge/Rust-2021-orange?style=for-the-badge&logo=rust)](https://www.rust-lang.org/)
[![SQLite](https://img.shields.io/badge/SQLite-rusqlite-003B57?style=for-the-badge&logo=sqlite)](https://www.sqlite.org/)
[![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)](./LICENSE)

> The old TypeScript/Next.js source has been replaced by the Rust implementation in this repository. The prebuilt web UI lives in [`static/`](./static) and is served directly by the Rust server. No Node.js, npm, or TypeScript toolchain is required to run it.

## Features

- Single Rust binary: HTTP server, REST API, central Telegram bot, Telegram group sync, and background cron.
- `hyper` + `tokio` server with static UI serving from `STATIC_DIR` and embedded fallback pages in `src/html.rs`.
- Multi-user login via the central Telegram bot: browser requests a code, user sends `/start login_<code>` to the bot, browser polls until verified. Nonces are single-use and expire after 10 minutes.
- Locked to three Telegram sources only: `@airdropfind`, `@airdropasc`, and `@bangpateng_airdrop`.
- Pure-Rust Telegram sync using `grammers` with single-flight locking, bounded `FLOOD_WAIT` retries, 365-day retention, and deterministic news extraction.
- Project/task tracker with ecosystems, daily/weekly/once tasks, streaks, and checklists.
- Opportunity radar and TGE schedule.
- EVM/Solana wallet storage with address validation; Etherscan status follows `ETHERSCAN_API_KEY` availability.
- Central bot commands: `/start`, `/garapan`, `/berita`, `/peluang`, `/tge`, `/web`, `/stats`, `/help`, inline buttons, and reply keyboard.
- Internal cron: hourly cleanup, daily SQLite backup at 04:30 WIB (keep 7), Telegram sync every 5 minutes, and daily reminders at 20:00 WIB.
- Maintenance mode via `MAINTENANCE_MODE=1` or `data/.maintenance`; `/api/health` and the central bot webhook remain reachable.
- Basic hardening: `HttpOnly` + `SameSite=Lax` cookies (plus `Secure`/HSTS when `COOKIE_SECURE=1`), rate limits, body limits, security headers, path traversal protection, constant-time token checks, and no hardcoded secret fallback.

## Architecture

```text
Browser / static web UI
        │ HTTP
        ▼
hyper + tokio (src/main.rs)
        ├── engine.rs      REST API, auth, projects/tasks/news/opps/TGE/wallet
        ├── bot.rs         central bot commands, callbacks, notifications
        ├── cron.rs        cleanup, backup, reminder, sync
        ├── tg_scraper.rs  grammers group sync
        └── db.rs          SQLite read/write pool
                 │
                 ▼
        SQLite (AIRDROP_DB)
```

## Repository Layout

```text
.
├── Cargo.toml
├── Cargo.lock
├── README.md
├── README.en.md
├── LICENSE
├── .env.example
├── .gitignore
├── .gitattributes
├── src/
│   ├── main.rs
│   ├── engine.rs
│   ├── bot.rs
│   ├── tg_scraper.rs
│   ├── cron.rs
│   ├── db.rs
│   ├── security.rs
│   └── html.rs
└── static/            prebuilt web UI assets (HTML/CSS/JS/fonts/icons)
```

`static/` holds prebuilt UI assets (not TypeScript source); the only maintained application source is Rust in `src/`. It is marked as vendored/generated in `.gitattributes` so GitHub Languages reports Rust instead of the UI bundle.

## Requirements

- Rust stable, edition 2021 (tested with `rustc 1.100.1` / `cargo 1.100.1`).
- C compiler such as `gcc` / `build-essential` on Linux for native dependencies.
- Optional cross-compile: `cargo-zigbuild` + Zig.

## Quick Start

```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker

cp .env.example .env.local
# edit .env.local (set APP_URL, Telegram credentials as needed)

cargo build --release
./target/release/airdrop-tracker-rust
```

Open `http://127.0.0.1:3111`.

Cross-compile to Linux from another platform:

```bash
cargo zigbuild --release --target x86_64-unknown-linux-gnu.2.39
```

## Environment

The server reads process environment variables, falling back to `.env.local` in the working directory. Never commit `.env.local`.

| Variable | Default / example | Description |
|---|---|---|
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` only behind a firewall/reverse proxy. |
| `PORT` | `3111` | HTTP port. |
| `TZ` | `Asia/Jakarta` | Process timezone; WIB is also calculated explicitly. |
| `AIRDROP_DB` | `data/airdrop.db` | SQLite database path. |
| `STATIC_DIR` | `static` (repo example) | Static UI directory. Code fallback default: `ui-build/out`. |
| `COOKIE_SECURE` | `0` local, `1` production | Adds `Secure` cookie and HSTS. `NODE_ENV=production` also enables it. |
| `MAINTENANCE_MODE` | `0` | `1`/`true`/`yes` enables the maintenance page. |
| `APP_URL` | `https://airdrop-tracker-id.vercel.app` | Public base URL used for login links and bot buttons. |
| `APP_PIN` | empty | Enables legacy PIN login at `/api/login` when set. |
| `ADMIN_WORKSPACE_ID` | `1` | Primary admin workspace. |
| `CENTRAL_BOT_TOKEN` | empty | Central bot token; alias: `TELEGRAM_BOT_TOKEN`. |
| `CENTRAL_BOT_USERNAME` | `airdroptrackeridbot` | Bot username without `@`. |
| `CENTRAL_WEBHOOK_SECRET` | empty | Secret in webhook path; alias: `CENTRAL_BOT_WEBHOOK_SECRET`. Empty means fail-closed. |
| `TELEGRAM_CHAT_ID` | empty | Optional admin fallback chat. |
| `TG_API_ID` / `TG_API_HASH` | empty | Telegram API credentials for the `grammers` userbot. |
| `TG_SESSION_PATH` | `data/tg-grammers.session` | Session path; defaults next to `AIRDROP_DB`. |
| `DISABLE_TELEGRAM` | `0` | `1` disables Telegram sending and sync. |
| `ETHERSCAN_API_KEY` | empty | Marks Etherscan availability. |
| `CRON_TOKEN` | empty | Bearer token for `/api/cron/news` and `/api/cron/onchain`. |

> The Rust engine currently does not call an LLM. Opportunity classification and news summaries are deterministic/heuristic. Legacy `LLM_*` variables from the TypeScript version are not read by the Rust binary.

## CLI

```text
airdrop-tracker-rust [options]

  (none)          Run HTTP server, bot webhook, and background cron
  --tg-login      One-time interactive Telegram OTP login (grammers)
  --tg-sync       One-shot sync of the three allowed groups
  --limit <n>     Messages per group for --tg-sync (default 40, max 500)
  --dry-run       Scan only without writing DB (with --tg-sync)
  --help, -h      Show help
```

Examples:

```bash
./target/release/airdrop-tracker-rust --tg-login
./target/release/airdrop-tracker-rust --tg-sync --limit 40 --dry-run
./target/release/airdrop-tracker-rust --tg-sync --limit 40
```

## Telegram Setup

1. Create a bot with [@BotFather](https://t.me/BotFather), set `CENTRAL_BOT_TOKEN`.
2. Set `CENTRAL_BOT_USERNAME`, `APP_URL`, and a long random `CENTRAL_WEBHOOK_SECRET`.
3. Register the HTTPS webhook:

```bash
curl -sS "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=https://your-domain/api/tg/central/<SECRET>"
```

For the optional group sync userbot, set `TG_API_ID` and `TG_API_HASH`, then run `--tg-login` once. The session is stored at `TG_SESSION_PATH` and must never be committed.

## Production Deployment

Example systemd unit:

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

Install the binary, set permissions on `data/`, put HTTPS reverse proxy (Nginx/Caddy) in front, set `COOKIE_SECURE=1`, and monitor `GET /api/health`. Never expose `.env.local`, database files, session files, or backups.

## Main API Areas

- Health: `GET /api/health`
- Auth: `/api/auth/me`, `/api/auth/tg/start`, `/api/auth/tg/poll`, `/api/auth/logout`, `/api/auth/logout-all`, `/api/auth/magic`, `/api/auth/pair`, `/api/login` (if `APP_PIN` set)
- Feed: `/api/news`, `/api/opportunities`
- Tracker: `/api/projects`, `/api/projects/:id/view`, `/api/projects/:id/rescan`, `/api/projects/:id/channel`, `/api/projects/:id/tasks`, `/api/projects/:id/tasks/toggle-all`, `/api/tasks/:id/toggle`
- TGE & wallets: `/api/tge`, `/api/wallets`, `/api/onchain/status`
- Bot & cron: `POST /api/tg/central/:secret`, `/api/telegram/test`, `/api/tg-user/chats`, `/api/cron/news`, `/api/cron/onchain`
- Maintenance: `/api/scan-archive`, `/api/maintenance/llmusage`, `/api/maintenance/relink`, `/api/maintenance/retier`, `/api/maintenance/sync`, `/api/maintenance/verifyclaims`

## Backup & Maintenance

- Automatic backup at 04:30 WIB to `<AIRDROP_DB dir>/backups/airdrop-YYYY-MM-DD.db`, keeping the latest 7 files.
- Maintenance mode: set `MAINTENANCE_MODE=1` and restart, or create `data/.maintenance`. `/api/health` and the bot webhook remain reachable.
- Disable Telegram with `DISABLE_TELEGRAM=1`.
- Hourly cleanup removes data outside the three allowed groups and data beyond retention.

## Notes

- This repository contains the Rust backend and static UI; legacy TypeScript/Next.js source is no longer in the `main` tree.
- Telegram sessions use `grammers` format. Legacy TypeScript userbot sessions are not directly compatible; log in again with `--tg-login`.
- Never share `.env.local`, bot tokens, API hashes, session files, or database dumps.

## License

MIT — see [LICENSE](./LICENSE).
