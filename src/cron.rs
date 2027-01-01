use crate::AppState;
use chrono::{Duration, NaiveTime, Utc};
use rusqlite::params;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration as StdDuration;

const ALLOWED_TG_SQL_IN: &str = "'airdropfind','airdropasc','bangpateng_airdrop'";
const BACKUP_KEEP: usize = 7;

static CLEANUP_RUNNING: AtomicBool = AtomicBool::new(false);
static BACKUP_RUNNING: AtomicBool = AtomicBool::new(false);
static DAILY_REMINDER_RUNNING: AtomicBool = AtomicBool::new(false);
static DAILY_DIGEST_RUNNING: AtomicBool = AtomicBool::new(false);

pub fn start_cron(state: Arc<AppState>) {
    // Periodic retention + dedupe cleanup (15s after boot, then every 1 hour)
    let cleanup_state = Arc::clone(&state);
    tokio::spawn(async move {
        tokio::time::sleep(StdDuration::from_secs(15)).await;
        loop {
            let st = Arc::clone(&cleanup_state);
            let _ = tokio::task::spawn_blocking(move || run_cleanup_once(&st)).await;
            tokio::time::sleep(StdDuration::from_secs(3600)).await;
        }
    });

    // Daily safe SQLite backup at 04:30 WIB (UTC+7)
    let backup_state = Arc::clone(&state);
    tokio::spawn(async move {
        loop {
            let wait = duration_until_next_wib_time(4, 30);
            tokio::time::sleep(wait).await;
            let st = Arc::clone(&backup_state);
            let _ = tokio::task::spawn_blocking(move || run_backup_once(&st)).await;
            // Guard against clock jitter re-triggering within the same minute
            tokio::time::sleep(StdDuration::from_secs(65)).await;
        }
    });

    // Pure-Rust grammers TG archive sync every 5 minutes (active only once session exists)
    let tg_state = Arc::clone(&state);
    tokio::spawn(async move {
        tokio::time::sleep(StdDuration::from_secs(30)).await;
        loop {
            if !crate::tg_scraper::telegram_disabled()
                && crate::tg_scraper::session_exists(&tg_state.cfg)
            {
                match crate::tg_scraper::sync_once(&tg_state.cfg, &tg_state.db, 40, false).await {
                    Ok(msg) => println!("{msg}"),
                    Err(err) => eprintln!("[tg-sync-rs] error: {err}"),
                }
                // Always drain pending Telegram rows into Peluang, even if this sync failed.
                let opp_state = Arc::clone(&tg_state);
                let added = tokio::task::spawn_blocking(move || {
                    crate::engine::process_pending_opportunities(&opp_state, 250)
                })
                .await
                .unwrap_or(0);
                if added > 0 {
                    println!("[tg-opps-rs] added={added}");
                }
            }
            tokio::time::sleep(StdDuration::from_secs(300)).await;
        }
    });

    // Morning digest at 07:00 WIB
    let digest_state = Arc::clone(&state);
    tokio::spawn(async move {
        loop {
            let wait = duration_until_next_wib_time(7, 0);
            tokio::time::sleep(wait).await;
            let st = Arc::clone(&digest_state);
            run_daily_digest(st).await;
            tokio::time::sleep(StdDuration::from_secs(65)).await;
        }
    });

    // Daily reminder at 20:00 WIB (4 hours before midnight reset):
    // notifies admin chat and central-bot workspaces that still have pending `daily` tasks.
    // At 00:00 WIB, only generic "Daily task" and daily login/check-in tasks reset;
    // all other checked tasks stay done.
    let daily_state = Arc::clone(&state);
    tokio::spawn(async move {
        loop {
            let wait = duration_until_next_wib_time(20, 0);
            tokio::time::sleep(wait).await;
            let st = Arc::clone(&daily_state);
            run_daily_reset_reminders(st).await;
            tokio::time::sleep(StdDuration::from_secs(65)).await;
        }
    });
}

fn workspace_for_chat_or(state: &AppState, chat_id: &str, fallback_ws: i64) -> i64 {
    state
        .db
        .with_read(|conn| {
            Ok(conn
                .query_row(
                    "SELECT id FROM workspaces
                     WHERE bot_chat_id = ?1 AND bot_token_enc = 'central'
                     ORDER BY id ASC LIMIT 1",
                    params![chat_id],
                    |r| r.get::<_, i64>(0),
                )
                .ok())
        })
        .ok()
        .flatten()
        .unwrap_or(fallback_ws)
}

fn duration_until_next_wib_time(hour: u32, min: u32) -> StdDuration {
    let now_wib = (Utc::now() + Duration::hours(7)).naive_utc();
    let target_time = NaiveTime::from_hms_opt(hour, min, 0).unwrap_or(NaiveTime::MIN);
    let mut target_dt = now_wib.date().and_time(target_time);
    if target_dt <= now_wib {
        if let Some(next_date) = now_wib.date().succ_opt() {
            target_dt = next_date.and_time(target_time);
        }
    }
    let diff = target_dt.signed_duration_since(now_wib);
    let secs = diff.num_seconds().max(60) as u64;
    StdDuration::from_secs(secs)
}

async fn run_daily_digest(state: Arc<AppState>) {
    if crate::tg_scraper::telegram_disabled() || !crate::bot::central_bot_configured(&state.cfg) {
        return;
    }
    if DAILY_DIGEST_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }
    if let Some(chat_id) = state
        .cfg
        .admin_chat_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        // Always build from the workspace actually bound to this chat, not a stale admin workspace.
        let ws_id = workspace_for_chat_or(&state, chat_id, state.cfg.admin_workspace_id);
        let text = crate::engine::build_daily_digest_text(&state, ws_id);
        match crate::bot::send_central_message(&state, chat_id, &text, None).await {
            Ok(()) => {
                record_job_ok(&state, "digest");
                println!("[cron:daily-digest] sent=1");
            }
            Err(err) => eprintln!("[cron:daily-digest] error: {err}"),
        }
    }
    DAILY_DIGEST_RUNNING.store(false, Ordering::SeqCst);
}

fn record_job_ok(state: &AppState, name: &str) {
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let key = format!("job_ok:{name}");
    let _ = state.db.with_write(|conn| {
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
            params![key, now],
        )
    });
}

async fn run_daily_reset_reminders(state: Arc<AppState>) {
    if crate::tg_scraper::telegram_disabled() || !crate::bot::central_bot_configured(&state.cfg) {
        return;
    }
    if DAILY_REMINDER_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let mut targets: Vec<(i64, String)> = Vec::new();
    let mut seen_chats: HashSet<String> = HashSet::new();
    if let Some(admin_chat) = state.cfg.admin_chat_id.as_deref().map(str::trim) {
        if !admin_chat.is_empty() && !admin_chat.starts_with("local_") {
            let ws_id = workspace_for_chat_or(&state, admin_chat, state.cfg.admin_workspace_id);
            targets.push((ws_id, admin_chat.to_string()));
            seen_chats.insert(admin_chat.to_string());
        }
    }

    let ws_rows: Vec<(i64, String)> = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT DISTINCT w.id, w.bot_chat_id
                 FROM workspaces w
                 JOIN projects p ON p.workspace_id = w.id
                 JOIN tasks t ON t.project_id = p.id
                 WHERE w.bot_token_enc = 'central'
                   AND w.bot_chat_id != ''
                   AND w.bot_chat_id NOT LIKE 'local_%'
                   AND p.status = 'active'
                   AND COALESCE(t.freq, 'daily') = 'daily'
                 ORDER BY w.id ASC",
            )?;
            let rows = stmt
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
                .filter_map(|r| r.ok())
                .collect::<Vec<_>>();
            Ok(rows)
        })
        .unwrap_or_default();
    for (ws_id, chat_id) in ws_rows {
        if seen_chats.insert(chat_id.clone()) {
            targets.push((ws_id, chat_id));
        }
    }

    let app_url = state.cfg.app_url.trim_end_matches('/').to_string();
    let markup = serde_json::json!({
        "inline_keyboard": [
            [
                { "text": "\u{1F4DD} Buka Daily di Web", "url": format!("{app_url}/app?tab=today") }
            ]
        ]
    });

    let mut sent = 0usize;
    for (ws_id, chat_id) in targets {
        let Some(text) = crate::engine::build_checkin_reminder_text(&state, ws_id) else {
            continue;
        };
        if crate::bot::send_central_message(&state, &chat_id, &text, Some(markup.clone()))
            .await
            .is_ok()
        {
            sent += 1;
        }
        tokio::time::sleep(StdDuration::from_millis(120)).await;
    }

    record_job_ok(&state, "checkin");
    if sent > 0 {
        println!("[cron:daily-reminder] sent={sent}");
    }
    DAILY_REMINDER_RUNNING.store(false, Ordering::SeqCst);
}
fn normalize_alnum_space(s: &str) -> String {
    let mut out = String::new();
    let mut last_space = true;
    for c in s.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            last_space = false;
        } else if !last_space {
            out.push(' ');
            last_space = true;
        }
    }
    out.trim().to_string()
}

fn normalize_url_key(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(&trimmed);
    let without_www = without_scheme.strip_prefix("www.").unwrap_or(without_scheme);
    let no_query = without_www.split(['?', '#']).next().unwrap_or("");
    no_query.trim_end_matches('/').to_string()
}

fn run_cleanup_once(state: &AppState) {
    if CLEANUP_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let result = state.db.with_write(|conn| {
        let cut_leak_tg = conn.execute(
            &format!("DELETE FROM tg_messages WHERE lower(chat) NOT IN ({ALLOWED_TG_SQL_IN})"),
            [],
        )?;
        let cut_old_tg = conn.execute(
            "DELETE FROM tg_messages WHERE date IS NULL OR datetime(date) < datetime('now', '-365 days')",
            [],
        )?;

        let cut_leak_opp = conn.execute(
            &format!(
                "DELETE FROM opportunities WHERE lower(replace(source, 'tg:', '')) NOT IN ({ALLOWED_TG_SQL_IN})"
            ),
            [],
        )?;

        let cut_leak_news = conn.execute(
            "DELETE FROM news_items
             WHERE source LIKE 'tg:%' AND lower(source) NOT IN (
               'tg:airdrop finder', 'tg:bang pateng | airdrop', 'tg:airdrop asc',
               'tg:airdropfind', 'tg:bangpateng_airdrop', 'tg:airdropasc',
               'tg:𝗕𝗔𝗡𝗚 𝗣𝗔𝗧𝗘𝗡𝗚 | 𝗔𝗜𝗥𝗗𝗥𝗢𝗣'
             )",
            [],
        )?;

        // Normalize canonical source labels in news_items
        conn.execute(
            "UPDATE news_items SET source = 'tg:Airdrop Finder'
             WHERE lower(source) IN ('tg:airdropfind', 'tg:airdrop finder')",
            [],
        )?;
        conn.execute(
            "UPDATE news_items SET source = 'tg:BANG PATENG | AIRDROP'
             WHERE source = 'tg:𝗕𝗔𝗡𝗚 𝗣𝗔𝗧𝗘𝗡𝗚 | 𝗔𝗜𝗥𝗗𝗥𝗢𝗣'
                OR lower(source) IN ('tg:bangpateng_airdrop', 'tg:bang pateng | airdrop')",
            [],
        )?;
        conn.execute(
            "UPDATE news_items SET source = 'tg:AIRDROP ASC'
             WHERE lower(source) IN ('tg:airdropasc', 'tg:airdrop asc')",
            [],
        )?;

        // Retention: 120 days for news_items and opportunities
        let cut_news = conn.execute(
            "DELETE FROM news_items WHERE day < date('now', '+7 hours', '-120 days')",
            [],
        )?;
        let cut_opps = conn.execute(
            "DELETE FROM opportunities WHERE datetime(created_at) < datetime('now', '-120 days')",
            [],
        )?;
        let cut_mobile = conn.execute(
            "DELETE FROM opportunities WHERE
               lower(url) LIKE '%play.google.com/store%' OR
               lower(url) LIKE '%apps.apple.com%' OR
               lower(url) LIKE '%testflight.apple.com%' OR
               lower(url) LIKE '%.apk%'",
            [],
        )?;

        // Purge stale TGE events past TGE + 1 day WIB
        let cut_tge = conn.execute(
            "DELETE FROM tge_events
             WHERE project_id IS NULL
                OR (tge_date IS NOT NULL AND tge_date < date('now', '+7 hours', '-1 day'))",
            [],
        )?;

        // Prune expired auth_nonces & expired sessions
        let cut_nonces = conn.execute(
            "DELETE FROM auth_nonces
             WHERE datetime(expires_at) < datetime('now', '-1 hour')
                OR (used = 1 AND datetime(created_at) < datetime('now', '-1 day'))",
            [],
        )?;
        let cut_sessions = conn.execute(
            "DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')",
            [],
        )?;

        // Prune old LLM usage settings (> 30 days)
        let cut_settings = conn.execute(
            "DELETE FROM settings
             WHERE key LIKE 'llm_usage_%'
               AND key < 'llm_usage_' || date('now', '+7 hours', '-30 days')",
            [],
        )?;

        // Safe dedupe: opportunities (status='new'), keep newest id
        let mut dup_opp_ids = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, name, url FROM opportunities
                 WHERE status = 'new'
                 ORDER BY id DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1).unwrap_or_default(),
                        r.get::<_, String>(2).unwrap_or_default(),
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;

            let mut seen_names = HashSet::new();
            let mut seen_urls = HashSet::new();
            for (id, name, url) in rows {
                let nkey = normalize_alnum_space(&name);
                let ukey = normalize_url_key(&url);
                let dup_name = nkey.len() >= 4 && !seen_names.insert(nkey);
                let dup_url = ukey.contains('.') && ukey.contains('/') && !seen_urls.insert(ukey);
                if dup_name || dup_url {
                    dup_opp_ids.push(id);
                }
            }
        }
        let mut dedup_opps = 0usize;
        for id in dup_opp_ids {
            dedup_opps += conn.execute("DELETE FROM opportunities WHERE id = ?1", params![id])?;
        }

        // Safe dedupe: news_items per day by normalized title
        let mut dup_news_ids = Vec::new();
        {
            let mut stmt = conn.prepare(
                "SELECT id, day, title FROM news_items ORDER BY id DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1).unwrap_or_default(),
                        r.get::<_, String>(2).unwrap_or_default(),
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;

            let mut seen = HashSet::new();
            for (id, day, title) in rows {
                let tkey = normalize_alnum_space(&title);
                if tkey.len() >= 20 {
                    let key = format!("{day}|{tkey}");
                    if !seen.insert(key) {
                        dup_news_ids.push(id);
                    }
                }
            }
        }
        let mut dedup_news = 0usize;
        for id in dup_news_ids {
            dedup_news += conn.execute("DELETE FROM news_items WHERE id = ?1", params![id])?;
        }

        Ok((
            cut_leak_tg,
            cut_old_tg,
            cut_leak_opp,
            cut_leak_news,
            cut_news,
            cut_opps,
            cut_mobile,
            cut_tge,
            cut_nonces,
            cut_sessions,
            cut_settings,
            dedup_opps,
            dedup_news,
        ))
    });

    CLEANUP_RUNNING.store(false, Ordering::SeqCst);

    match result {
        Ok((
            cut_leak_tg,
            cut_old_tg,
            cut_leak_opp,
            cut_leak_news,
            cut_news,
            cut_opps,
            cut_mobile,
            cut_tge,
            cut_nonces,
            cut_sessions,
            cut_settings,
            dedup_opps,
            dedup_news,
        )) => {
            let total = cut_leak_tg
                + cut_old_tg
                + cut_leak_opp
                + cut_leak_news
                + cut_news
                + cut_opps
                + cut_mobile
                + cut_tge
                + cut_nonces
                + cut_sessions
                + cut_settings
                + dedup_opps
                + dedup_news;
            if total > 0 {
                println!(
                    "[cron:retention] tg_leak={cut_leak_tg} tg_old={cut_old_tg} opp_leak={cut_leak_opp} news_leak={cut_leak_news} news_old={cut_news} opp_old={cut_opps} mobile={cut_mobile} tge={cut_tge} nonces={cut_nonces} sessions={cut_sessions} settings={cut_settings} dedup_opp={dedup_opps} dedup_news={dedup_news}"
                );
            }
        }
        Err(err) => {
            eprintln!("[cron:retention] skipped/error: {err}");
        }
    }
}

fn backup_dir_for(db_path: &str) -> PathBuf {
    let parent = Path::new(db_path).parent().unwrap_or_else(|| Path::new("data"));
    let parent = if parent.as_os_str().is_empty() {
        Path::new("data")
    } else {
        parent
    };
    parent.join("backups")
}

fn run_backup_once(state: &AppState) {
    if BACKUP_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let dir = backup_dir_for(&state.cfg.db_path);
    if let Err(err) = std::fs::create_dir_all(&dir) {
        eprintln!("[cron:backup] mkdir failed: {err}");
        BACKUP_RUNNING.store(false, Ordering::SeqCst);
        return;
    }

    let day = (Utc::now() + Duration::hours(7))
        .format("%Y-%m-%d")
        .to_string();
    let final_path = dir.join(format!("airdrop-{day}.db"));
    let final_str = final_path.to_string_lossy().to_string();

    match state.db.backup_to(&final_str) {
        Ok(()) => {
            let size_kb = std::fs::metadata(&final_path)
                .map(|m| m.len() / 1024)
                .unwrap_or(0);
            println!("[cron:backup] saved {} ({size_kb} KB)", final_path.display());
            prune_old_backups(&dir, BACKUP_KEEP);
        }
        Err(err) => {
            eprintln!("[cron:backup] skipped/error: {err}");
        }
    }

    BACKUP_RUNNING.store(false, Ordering::SeqCst);
}

fn prune_old_backups(dir: &Path, keep: usize) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok().map(|entry| entry.path()))
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.starts_with("airdrop-") && s.ends_with(".db"))
                .unwrap_or(false)
        })
        .collect();
    files.sort();
    while files.len() > keep {
        let old = files.remove(0);
        let _ = std::fs::remove_file(old);
    }
}
