<div align="center">

<img src="./src/app/icon.svg" alt="AirdropTracker Logo" width="84" height="84" />

# AirdropTracker

### Multi-user airdrop radar, 3-group news feed & daily quest tracker via 1 Telegram Bot

**Live site:** **[https://airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)** · **Official bot:** **[@airdroptrackeridbot](https://t.me/airdroptrackeridbot)**

**Turn noisy Telegram alpha groups into clean news & tiered opportunities, auto-merge missions across groups without duplicates, and isolate every user's progress inside their own workspace with 1-click Telegram START, no Google, no BotFather, and no wallet connect required**
Runs full-featured with optional LLM (`LLM_ENABLED=0` for zero-token mode)

<br/>

[![Next.js 16](https://img.shields.io/badge/Next.js-16%20App%20Router-000000?style=for-the-badge&logo=next.js&logoColor=white)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![SQLite](https://img.shields.io/badge/Storage-SQLite%20WAL-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](https://sqlite.org/)
[![Telegram Bot API](https://img.shields.io/badge/Auth%20%26%20Sync-Telegram%20Bot%20API-26A5E4?style=for-the-badge&logo=telegram&logoColor=white)](https://core.telegram.org/bots/api)
[![Tailwind CSS 4](https://img.shields.io/badge/UI-Tailwind%204%20%2B%20Motion-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

[![Live App](https://img.shields.io/badge/Live%20App-airdrop--tracker--id.vercel.app-22c55e?style=flat-square)](https://airdrop-tracker-id.vercel.app)
[![Multi-User](https://img.shields.io/badge/Workspaces-Isolated%20per%20User-38bdf8?style=flat-square)](#multi-user-isolation--security)
[![Zero LLM](https://img.shields.io/badge/LLM-Optional%20(0%20Token%20Ready)-f59e0b?style=flat-square)](#environment-variables-envlocal)
[![On-Chain](https://img.shields.io/badge/Auto--Check-EVM%20V2%20%2B%20Solana-a78bfa?style=flat-square)](#core-features)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

**[Live App](https://airdrop-tracker-id.vercel.app) · [Features](#core-features) · [Architecture](#system-architecture) · [User Onboarding](#getting-started-with-botfather) · [Security & Isolation](#multi-user-isolation--security) · [Self-Host / VPS](#local-setup--vps-deploy) · [Bahasa Indonesia](./README.md)**

</div>

---

## Table of Contents

- [Why AirdropTracker](#why-airdroptracker)
- [Core Features](#core-features)
- [System Architecture](#system-architecture)
- [Multi-User Isolation & Security](#multi-user-isolation--security)
- [Getting Started with `@BotFather`](#getting-started-with-botfather)
- [Environment Variables (`.env.local`)](#environment-variables-envlocal)
- [Local Setup & VPS Deploy](#local-setup--vps-deploy)
- [Honest Scope & Limitations](#honest-scope--limitations)
- [Troubleshooting](#troubleshooting)
- [License & Support](#license--support)

---

## Why AirdropTracker

Farming airdrops across active Telegram groups usually breaks in **four places at once**:

1. **Duplicate, scattered leads.** The same project gets posted across multiple groups with split links and updates.
2. **Misattributed tasks.** Naive keyword matching mixes quests between unrelated projects or turns daily recaps into fake opportunities.
3. **Broken daily streaks.** Without a calendar, TGE countdown, and Telegram reminders, active farms quietly slip.
4. **Heavy onboarding.** Most web trackers force Google OAuth or wallet signatures just to keep a checklist.

> **AirdropTracker brings it together in one fast app:** locked-source opportunity radar, strict campaign-key mission & news deduplication, real-date streak calendar, automated EVM/Solana checks, and **private workspaces powered by each user's own Telegram Bot** — no Google, no wallet connect.

---

## Core Features

### 1. Private Telegram Bot Workspaces
- **Zero-friction onboarding with `@BotFather`:** paste your bot token, click **START** in Telegram, and your private workspace is live — complete with an in-app 5-step beginner guide.
- **Cross-device login:** open your workspace on another phone or laptop via a 1-time **Magic Link** (5 min expiry) or **6-digit pairing code**.
- **Live Telegram bot sync:** auto-updating progress card, new-project & status notifications, and commands (`/garapan`, `/saran`, `/tge`, `/login`, `/pair`, `/logoutall`).
- **Per-workspace storage:** tracked projects, tasks, streaks, news, TGE alerts, watched wallets, and adopt/skip opportunity states are strictly isolated by `workspace_id`.

### 2. Automated Opportunity Radar & Deduplication
- **Strict source lock:** only watches configured finder groups — private DMs and unrelated chats never enter the feed.
- **Cross-group merge:** multiple posts about the same project collapse into a single card with every original source link preserved.
- **Noise filtering:** automatically drops daily recaps, multi-project digests, closed/no-airdrop updates, and mobile-only promos (`play.google.com`, `apps.apple.com`, `.apk`).
- **Composite S/A/B/C tiering:** scores airdrop clarity, funding, X reach, group replies/reactions, and promotes **Instant Money** leads directly to **Tier S**.
- **Strict task sync:** new missions match tracked projects via canonical campaign keys and domains so unrelated quests never leak across cards.
- **Clean retention:** opportunities stay active for **4 months** (`-120 days`) and project news for **3 months** (`-90 days`) with automatic scheduled cleanup.

### 3. Daily Quests, Ecosystems, News & On-Chain Checks
- **Add by link:** paste Galxe, Zealy, Layer3, or direct project URLs to detect platform/category and pull matching archive tasks & news.
- **Nested ecosystems:** `mainnet`/`testnet` projects support child ecosystem cards with independent checklists and streaks.
- **Real-date `StreakCalendar`:** monthly grid, intensity levels, connected streak ribbons, and daily project breakdown.
- **Galxe-style checklists:** one-off (`1×`) missions never reset; recurring tasks reset daily with bulk **Check all / Uncheck all** actions.
- **TGE Radar & Project News:** tracks confirmed TGE dates with H-7 warnings and deduplicated project news from official channels, RSS, and locked finder groups.
- **On-chain auto-check (every 30 min):** EVM multichain via **Etherscan V2** and **Solana** via public RPC.

### 4. Smooth Dual-Theme UI (60/120fps)
- **Malam (Dark):** Obsidian `#07080c` × Ember Coral `#ff5a36` × Gold `#f5b02e` × Aurora Mint `#10d9a0`.
- **Siang (Light):** Pearl Sky `#edf2fa` × Electric Cobalt `#2563eb` × Solar Amber `#e69100` × Lagoon Emerald `#0ca678`.
- **GPU-friendly motion:** `rAF`-throttled CSS variable `BorderGlow`, continuous SVG `FocusBeam`, lightweight `BrandLogo`, reduced-churn `RollingNumber`, and hidden-tab polling pause.
- **Desktop & mobile PWA:** floating sidebar rail, mobile bottom nav, `Ctrl+K` Command Palette, and crisp SVG/PNG PWA icons.

---

## System Architecture

```mermaid
flowchart LR
    TG3["Locked Telegram\nSource Groups"] -->|MTProto Reader| ARCH["SQLite Archive\n(tg_messages)"]
    ARCH --> PIPE["Automated Pipeline\nDedupe · Filter · Tier S/A/B/C"]
    PIPE --> OPP["Public Opportunities\n(4-Month Retention)"]
    PIPE --> SYNC["Strict Task & News Sync\n(Domain / Campaign Key)"]

    USER["User (Browser / PWA)"] -->|HTTPS / Session Cookie| APP["AirdropTracker\nNext.js 16 + SQLite WAL"]
    APP --> WS["Private Workspace\n(Isolated workspace_id)"]
    WS --> BOT["User Telegram Bot\n(@BotFather · AES-256-GCM)"]
    SYNC --> WS
    OPP -->|"Adopt / Skip\n(per workspace)"| WS
    CHAIN["Etherscan V2 & Solana RPC"] -->|"Auto-check 30m"| WS
```

---

## Multi-User Isolation & Security

| Layer | Scope | Protection |
| :--- | :--- | :--- |
| **Projects, Tasks & Streaks** | Per `workspace_id` | All reads and writes enforce ownership from the verified session cookie. |
| **News, TGE & Wallets** | Per `workspace_id` | Unauthenticated guests receive empty responses; users cannot view or modify another workspace. |
| **Opportunity Decisions** | Per `workspace_opps` | Adopting or skipping an item never hides it or leaks `adopted_name` to other users. |
| **User Bot Tokens** | Encrypted at rest | **AES-256-GCM** encrypted in SQLite; never returned to the browser. |
| **Web Sessions** | Per device (`sessions`) | `HttpOnly`, `SameSite=Lax`, `Secure` (HTTPS) cookies, stored as **SHA-256** hashes (30-day TTL). |
| **Magic Links & Pairing Codes** | Single-use (5 min) | Magic links are never leaked in HTTP responses on Telegram delivery failure; `/pair` enforces expiry. |
| **Bot Webhooks** | Per workspace | Secret validated with `crypto.timingSafeEqual`; `/start` never overwrites an already-paired `chat_id`. |
| **Admin & Host Guards** | Server-side | Local-request bypass disabled in `production` (ignores spoofed forwarded headers); admin/maintenance/userbot routes return `404` for non-admins; cron endpoints accept `Bearer $CRON_TOKEN`. |

---

## Getting Started with `@BotFather`

1. Open **[airdrop-tracker-id.vercel.app](https://airdrop-tracker-id.vercel.app)** and click **Masuk dengan Bot**.
2. Open **`@BotFather`** in Telegram, send `/newbot`, and follow the prompts (username must end in `bot`).
3. Copy the **HTTP API Token** (`123456789:AAH...`).
4. Paste it into the app and click **Hubungkan Bot**.
5. For a brand-new bot, click **Buka Bot & Klik START** in Telegram — your workspace links and syncs automatically.

To sign in on another device, use the **Lintas Perangkat** tab for a 1-time **Magic Link** or a **6-digit pairing code** (`/pair 123456`). Send `/logoutall` to revoke all active sessions.

---

## Environment Variables (`.env.local`)

Copy `.env.example` to `.env.local`. **Never commit `.env.local`, database files, or Telegram sessions.**

| Variable | Required | Description |
| :--- | :--- | :--- |
| `LLM_ENABLED` | no | `0` disables all LLM calls (zero tokens); rule-based radar, dedupe, news, and manual checklists keep working. |
| `LLM_BASE_URL` | if LLM on | OpenAI-compatible base URL reachable from the server. |
| `LLM_API_KEY` | if LLM on | Provider API key. |
| `LLM_MODEL` | if LLM on | Model identifier. |
| `LLM_DAILY_BUDGET` | no | Hard daily call cap. |
| `TELEGRAM_BOT_TOKEN` | optional | Primary notification bot from `@BotFather`. |
| `TELEGRAM_CHAT_ID` | optional | Server owner chat ID. |
| `TG_API_ID` / `TG_API_HASH` | group reader | MTProto credentials from [my.telegram.org](https://my.telegram.org). |
| `ETHERSCAN_API_KEY` | EVM checks | Free Etherscan V2 multichain API key. |
| `SOLANA_RPC_URL` | no | Defaults to public Solana mainnet RPC. |
| `APP_PIN` | optional | Leave empty for public bot-workspace mode; set a PIN for private single-owner hosting. |
| `CRON_TOKEN` | no | Bearer token for external `/api/cron/*` triggers. |
| `PORT` / `TZ` | no | Default port `3111` (PM2), timezone `Asia/Jakarta`. |
| `NEWS_FEEDS` | no | Comma-separated extra RSS feeds. |

---

## Local Setup & VPS Deploy

### Local Development
```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker
npm install
cp .env.example .env.local
npm run build
npm run start
```
Open `http://localhost:3000`. Use `npm run dev` for hot reload.

### VPS Production (Ubuntu, Node 20+, PM2)
```bash
git clone https://github.com/oxbfnohom/airdrop-tracker.git
cd airdrop-tracker
npm ci
cp .env.example .env.local && chmod 600 .env.local
nano .env.local
npm run build

pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

Verify health:
```bash
curl http://localhost:3111/api/health
```
Confirm `"ok": true` and `"poll_stale": false`. SQLite (`data/airdrop.db`) backs up automatically every day at `04:30` to `data/backups/` (7-day retention).

---

## Honest Scope & Limitations

- **Social quest tasks (Galxe/Zealy/Layer3)** have no public completion API and remain manual checklists. Automated verification covers **on-chain** EVM (Etherscan V2) and Solana activity only.
- **Zero-LLM mode (`LLM_ENABLED=0`)** is a first-class mode with full radar, deduplication, TGE alerts, and manual checklists.
- **Avoid dual polling:** never run two instances polling the same Telegram bot token simultaneously. Set `DISABLE_TELEGRAM=1` in local dev while production is live.
- **Secret hygiene:** keep `.env.local` at `chmod 600` and never commit `data/`, `backups/`, `*.db*`, or `*.session*`.

---

## Troubleshooting

- **Radar stopped updating:** inspect `/api/health` (`poll_stale`, `tg_userbot_session_ok`). Re-authenticate the group reader session if invalidated by another login.
- **Bot messages missing:** ensure the user pressed **START** in their own bot and has not blocked it.
- **EVM auto-check fails:** verify you are using an **Etherscan V2** API key and that a wallet is saved in the active workspace.
- **Stale UI assets after deploy:** press **`Ctrl + Shift + R`** (`Ctrl + F5`) to hard-refresh the browser cache.

---

## License & Support

Released under the **[MIT License](./LICENSE)**.

<div align="center">

If AirdropTracker helps your daily farming, optional tips help cover server costs 🙏

**EVM** (`ETH · BSC · Base · Arbitrum · Polygon`)
```text
0x32125c40CfccAD2C809AD9F83EfccE270647f04E
```

</div>
