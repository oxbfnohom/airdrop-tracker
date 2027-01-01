use crate::security::{self, ApiResponse, AppConfig};
use crate::AppState;
use chrono::{Duration, NaiveDate, NaiveDateTime, Utc};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Arc;
use std::time::Duration as StdDuration;

pub const CENTRAL_TOKEN_MARKER: &str = "central";
const ALLOWED_TG_USERNAMES: &[&str] = &["airdropfind", "airdropasc", "bangpateng_airdrop"];

#[derive(Debug, Clone)]
struct BotWorkspace {
    id: i64,
    label: String,
    bot_chat_id: String,
}

#[derive(Debug, Clone)]
struct BotReply {
    text: String,
    reply_markup: Option<Value>,
}

#[derive(Debug, Clone)]
struct ProjectTaskRow {
    id: i64,
    title: String,
    freq: String,
}

#[derive(Debug, Clone)]
struct ProjectSummary {
    name: String,
    tasks_done: usize,
    tasks_total: usize,
    streak_days: usize,
    task_lines: Vec<(bool, String)>,
}

pub fn central_bot_configured(cfg: &AppConfig) -> bool {
    cfg.central_bot_token
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

/// Fail-closed webhook secret accessor: returns None if unset or empty
pub fn get_central_webhook_secret(cfg: &AppConfig) -> Option<String> {
    cfg.central_webhook_secret
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn telegram_disabled() -> bool {
    std::env::var("DISABLE_TELEGRAM")
        .ok()
        .as_deref()
        == Some("1")
}

fn wib_today_string() -> String {
    (Utc::now() + Duration::hours(7))
        .format("%Y-%m-%d")
        .to_string()
}

fn wib_today_date() -> NaiveDate {
    (Utc::now() + Duration::hours(7)).date_naive()
}

fn parse_expiry_utc(raw: &str) -> Option<chrono::DateTime<Utc>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.with_timezone(&Utc));
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%d %H:%M:%S") {
        return Some(naive.and_utc());
    }
    if let Ok(naive) = NaiveDateTime::parse_from_str(trimmed, "%Y-%m-%dT%H:%M:%S") {
        return Some(naive.and_utc());
    }
    None
}

fn is_nonce_unexpired(expires_at: &str) -> bool {
    parse_expiry_utc(expires_at)
        .map(|exp| exp > Utc::now())
        .unwrap_or(false)
}

pub fn persistent_reply_keyboard() -> Value {
    json!({
        "keyboard": [
            [{ "text": "🔥 Garapan" }, { "text": "📰 Berita" }],
            [{ "text": "📡 Peluang" }, { "text": "📅 TGE" }],
            [{ "text": "⚡ Streak & Stats" }],
            [{ "text": "🌐 Buka Web" }, { "text": "❓ Bantuan" }]
        ],
        "resize_keyboard": true,
        "one_time_keyboard": false,
        "is_persistent": true
    })
}

fn berita_inline_bar(app_url: &str, scope_mine: bool) -> Value {
    let base = app_url.trim_end_matches('/');
    let all_label = if scope_mine {
        "🌐 Semua"
    } else {
        "• 🌐 Semua •"
    };
    let mine_label = if scope_mine {
        "• 🎯 Garapan Gw •"
    } else {
        "🎯 Garapan Gw"
    };
    let refresh_cb = if scope_mine {
        "berita:mine"
    } else {
        "berita:all"
    };
    let web_path = if scope_mine {
        "/app?tab=news&scope=mine"
    } else {
        "/app?tab=news"
    };
    json!({
        "inline_keyboard": [
            [
                { "text": all_label, "callback_data": "berita:all" },
                { "text": mine_label, "callback_data": "berita:mine" }
            ],
            [
                { "text": "🔄 Refresh", "callback_data": refresh_cb },
                { "text": "🌐 Buka di Web", "url": format!("{base}{web_path}") }
            ]
        ]
    })
}

fn short_group_name(raw: &str) -> &'static str {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.contains("pateng") {
        "BANG PATENG"
    } else if lower.contains("asc") {
        "AIRDROP ASC"
    } else {
        "Airdrop Finder"
    }
}

fn format_id_short_date(day: &str) -> String {
    let d_part = day.trim().split(' ').next().unwrap_or("");
    let mut parts = d_part.split('-');
    let (_y, Some(m), Some(d)) = (parts.next(), parts.next(), parts.next()) else {
        return d_part.to_string();
    };
    let month = match m {
        "01" => "Jan",
        "02" => "Feb",
        "03" => "Mar",
        "04" => "Apr",
        "05" => "Mei",
        "06" => "Jun",
        "07" => "Jul",
        "08" => "Agu",
        "09" => "Sep",
        "10" => "Okt",
        "11" => "Nov",
        "12" => "Des",
        _ => m,
    };
    let day_num = d.trim_start_matches('0');
    let day_num = if day_num.is_empty() { "0" } else { day_num };
    format!("{day_num} {month}")
}

fn is_allowed_news_source(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let stripped = trimmed
        .get(..3)
        .filter(|prefix| prefix.eq_ignore_ascii_case("tg:"))
        .and_then(|_| trimmed.get(3..))
        .unwrap_or(trimmed)
        .trim();
    let norm = normalize_fancy_text(stripped);
    matches!(
        norm.as_str(),
        "airdropfind"
            | "airdrop finder"
            | "bangpateng_airdrop"
            | "bang pateng | airdrop"
            | "airdropasc"
            | "airdrop asc"
    )
}

fn clean_news_heading(title: &str, body: &str, max_chars: usize) -> String {
    let picked = if !title.trim().is_empty() { title } else { body };
    let clean = short_snippet(picked, max_chars);
    if clean.is_empty() {
        "Update baru".to_string()
    } else {
        clean
    }
}

fn text_mentions_project(haystack_lower: &str, needle_lower: &str) -> bool {
    if needle_lower.chars().count() < 4 {
        return false;
    }
    let bytes = haystack_lower.as_bytes();
    let mut start = 0usize;
    while let Some(pos) = haystack_lower[start..].find(needle_lower) {
        let abs = start + pos;
        let end = abs + needle_lower.len();
        let left_ok = abs == 0
            || !bytes
                .get(abs - 1)
                .map(|b| b.is_ascii_alphanumeric())
                .unwrap_or(false);
        let right_ok = end >= bytes.len()
            || !bytes
                .get(end)
                .map(|b| b.is_ascii_alphanumeric())
                .unwrap_or(false);
        if left_ok && right_ok {
            return true;
        }
        start = abs
            + haystack_lower[abs..]
                .chars()
                .next()
                .map(char::len_utf8)
                .unwrap_or(1);
        if start >= haystack_lower.len() {
            break;
        }
    }
    false
}

fn norm_title_key(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric() || c.is_whitespace())
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase()
}

fn build_berita_reply(state: &AppState, ws_id: i64, scope_mine: bool) -> Result<BotReply, String> {
    let app_url = state.cfg.app_url.trim_end_matches('/');
    const GENERIC_SKIP: &[&str] = &[
        "airdrop", "testnet", "mainnet", "wallet", "claim", "portal", "points", "reward", "crypto",
        "update", "token", "quest", "tasks", "daily", "free", "beta", "alpha", "node", "mint",
    ];

    let (active_projects, news_rows) = state.db.with_read(|conn| {
        let mut p_stmt = conn.prepare(
            "SELECT id, name FROM projects
             WHERE workspace_id = ?1 AND status = 'active'
             ORDER BY created_at DESC",
        )?;
        let projects: Vec<(i64, String)> = p_stmt
            .query_map(params![ws_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;

        let mut n_stmt = conn.prepare(
            "SELECT project_id, source, title, body, url, category, COALESCE(important, 0), COALESCE(day, '')
             FROM news_items
             WHERE day >= date('now', '+7 hours', '-90 days')
             ORDER BY day DESC, id DESC
             LIMIT 220",
        )?;
        let items: Vec<(Option<i64>, String, String, String, String, String, i64, String)> = n_stmt
            .query_map([], |r| {
                Ok((
                    r.get(0)?,
                    r.get::<_, String>(1).unwrap_or_default(),
                    r.get::<_, String>(2).unwrap_or_default(),
                    r.get::<_, String>(3).unwrap_or_default(),
                    r.get::<_, String>(4).unwrap_or_default(),
                    r.get::<_, String>(5).unwrap_or_default(),
                    r.get::<_, i64>(6).unwrap_or(0),
                    r.get::<_, String>(7).unwrap_or_default(),
                ))
            })?
            .collect::<rusqlite::Result<_>>()?;

        Ok((projects, items))
    })?;

    if scope_mine && active_projects.is_empty() {
        return Ok(BotReply {
            text: "🎯 <b>BERITA · GARAPAN GW</b>\n<blockquote>Belum ada garapan aktif\nTambah dari menu <b>📡 Peluang</b> atau cek <b>🌐 Semua</b></blockquote>".to_string(),
            reply_markup: Some(berita_inline_bar(app_url, true)),
        });
    }

    let proj_by_id: std::collections::HashMap<i64, String> = active_projects
        .iter()
        .map(|(id, name)| (*id, name.clone()))
        .collect();
    let proj_matchers: Vec<(String, String)> = active_projects
        .iter()
        .filter_map(|(_, name)| {
            let trimmed = name.trim();
            let lower = trimmed.to_ascii_lowercase();
            let first = lower.split_whitespace().next().unwrap_or("");
            if lower.chars().count() < 4 || GENERIC_SKIP.contains(&lower.as_str()) {
                return None;
            }
            if trimmed.contains(' ') && first.chars().count() >= 5 && !GENERIC_SKIP.contains(&first) {
                Some((trimmed.to_string(), first.to_string()))
            } else {
                Some((trimmed.to_string(), lower))
            }
        })
        .collect();

    let mut seen = HashSet::new();
    let mut picked: Vec<(Option<String>, String, String, String, String, i64, String)> = Vec::new();

    for (pid, source, title, body, url, category, important, day) in news_rows {
        if !is_allowed_news_source(&source) {
            continue;
        }
        let heading = clean_news_heading(&title, &body, 88);
        let dedup_key = norm_title_key(&heading);
        if dedup_key.len() < 12 {
            continue;
        }

        let matched_project = if scope_mine {
            if let Some(id) = pid {
                proj_by_id.get(&id).cloned()
            } else {
                let hay = format!("{title} {body}").to_ascii_lowercase();
                proj_matchers
                    .iter()
                    .find(|(_, needle)| text_mentions_project(&hay, needle))
                    .map(|(name, _)| name.clone())
            }
        } else {
            pid.and_then(|id| proj_by_id.get(&id).cloned())
        };

        if scope_mine && matched_project.is_none() {
            continue;
        }
        if !seen.insert(dedup_key) {
            continue;
        }
        picked.push((matched_project, source, heading, url, category, important, day));
        if picked.len() >= 6 {
            break;
        }
    }

    if picked.is_empty() {
        let empty_msg = if scope_mine {
            "🎯 <b>BERITA · GARAPAN GW</b>\n<blockquote>Belum ada update berita untuk garapan aktif kamu\nCoba cek tab <b>🌐 Semua</b></blockquote>"
        } else {
            "📰 <b>BERITA · SEMUA</b>\n<blockquote>Belum ada berita baru dari 3 grup sumber</blockquote>"
        };
        return Ok(BotReply {
            text: empty_msg.to_string(),
            reply_markup: Some(berita_inline_bar(app_url, scope_mine)),
        });
    }

    let header = if scope_mine {
        "🎯 <b>BERITA · GARAPAN GW</b>".to_string()
    } else {
        "📰 <b>BERITA · SEMUA</b>".to_string()
    };

    let mut inner: Vec<String> = Vec::new();
    for (idx, (proj_opt, source, heading, url, category, important, day)) in
        picked.iter().enumerate()
    {
        if idx > 0 {
            inner.push(String::new());
        }
        let num = idx + 1;
        let fire = if *important > 0 { "🔥 " } else { "" };
        let cat_clean = category.trim().to_ascii_uppercase();
        let cat_tag = if !cat_clean.is_empty() && cat_clean != "OTHER" {
            format!("<code>[{cat_clean}]</code> ")
        } else {
            String::new()
        };
        let grp = short_group_name(source);
        let date_txt = format_id_short_date(day);
        let link_txt = if is_http_url(url) {
            format!(
                " · <a href=\"{}\">baca ↗</a>",
                security::escape_html(url.trim())
            )
        } else {
            String::new()
        };

        if scope_mine {
            let proj_name = proj_opt.as_deref().unwrap_or("Garapan");
            inner.push(format!(
                "<b>{num}.</b> {fire}📌 <b>{}</b> {cat_tag}",
                security::escape_html(proj_name)
            ));
            inner.push(security::escape_html(heading));
        } else {
            inner.push(format!(
                "<b>{num}.</b> {fire}{cat_tag}<b>{}</b>",
                security::escape_html(heading)
            ));
        }
        inner.push(format!("<i>{grp} · {date_txt}</i>{link_txt}"));
    }

    Ok(BotReply {
        text: format!("{header}\n<blockquote>{}</blockquote>", inner.join("\n")),
        reply_markup: Some(berita_inline_bar(app_url, scope_mine)),
    })
}

fn inline_bar(app_url: &str, refresh_key: &str, web_path: &str) -> Value {
    let base = app_url.trim_end_matches('/');
    json!({
        "inline_keyboard": [
            [
                { "text": "🔄 Refresh", "callback_data": format!("refresh:{refresh_key}") },
                { "text": "🌐 Buka di Web", "url": format!("{base}{web_path}") }
            ]
        ]
    })
}

fn progress_bar(done: usize, total: usize, size: usize) -> String {
    if total == 0 {
        return "▱".repeat(size);
    }
    let ratio = (done as f64 / total as f64).clamp(0.0, 1.0);
    let filled = (ratio * size as f64).round() as usize;
    let filled = filled.min(size);
    format!("{}{}", "▰".repeat(filled), "▱".repeat(size - filled))
}

fn short_snippet(raw: &str, max_chars: usize) -> String {
    let mut out = String::new();
    for word in raw.split_whitespace() {
        let lower = word.to_ascii_lowercase();
        if lower.starts_with("http://") || lower.starts_with("https://") {
            continue;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    let chars: Vec<char> = out.chars().collect();
    if chars.len() > max_chars && max_chars > 1 {
        let truncated: String = chars[..max_chars - 1].iter().collect();
        format!("{}…", truncated.trim_end())
    } else {
        out
    }
}

fn is_http_url(raw: &str) -> bool {
    let lower = raw.trim().to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

fn normalize_tg_username(raw: &str) -> String {
    let s = raw.trim();
    let s = s
        .strip_prefix("tg:")
        .or_else(|| s.strip_prefix("TG:"))
        .unwrap_or(s)
        .trim();
    let lower = s.to_ascii_lowercase();
    let s = lower
        .strip_prefix("https://t.me/s/")
        .or_else(|| lower.strip_prefix("http://t.me/s/"))
        .or_else(|| lower.strip_prefix("https://t.me/"))
        .or_else(|| lower.strip_prefix("http://t.me/"))
        .or_else(|| lower.strip_prefix("https://telegram.me/s/"))
        .or_else(|| lower.strip_prefix("http://telegram.me/s/"))
        .or_else(|| lower.strip_prefix("https://telegram.me/"))
        .or_else(|| lower.strip_prefix("http://telegram.me/"))
        .unwrap_or(&lower);
    let s = s.strip_prefix('@').unwrap_or(s);
    s.split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .trim()
        .to_string()
}

fn normalize_fancy_text(raw: &str) -> String {
    // Map common Unicode Mathematical Bold sans-serif letters used by Bang Pateng
    let mapped: String = raw
        .chars()
        .map(|c| match c {
            '𝗔'..='𝗭' => char::from_u32('A' as u32 + (c as u32 - '𝗔' as u32)).unwrap_or(c),
            '𝗮'..='𝘇' => char::from_u32('a' as u32 + (c as u32 - '𝗮' as u32)).unwrap_or(c),
            '𝟬'..='𝟵' => char::from_u32('0' as u32 + (c as u32 - '𝟬' as u32)).unwrap_or(c),
            _ if c.is_ascii_alphanumeric() || c == '|' || c == '_' || c == '-' || c.is_whitespace() => c,
            _ => ' ',
        })
        .collect();
    mapped
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_ascii_lowercase()
}

fn is_allowed_tg_source(source: &str) -> bool {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return false;
    }
    let u = normalize_tg_username(trimmed);
    if ALLOWED_TG_USERNAMES.contains(&u.as_str()) {
        return true;
    }
    let stripped = trimmed
        .strip_prefix("tg:")
        .or_else(|| trimmed.strip_prefix("TG:"))
        .unwrap_or(trimmed)
        .trim();
    let norm = normalize_fancy_text(stripped);
    matches!(
        norm.as_str(),
        "airdrop finder" | "bang pateng | airdrop" | "bang pateng airdrop" | "airdrop asc"
    )
}

fn canonical_tg_group_label(chat_or_source: &str) -> String {
    match normalize_tg_username(chat_or_source).as_str() {
        "airdropfind" => "Airdrop Finder".to_string(),
        "bangpateng_airdrop" => "BANG PATENG | AIRDROP".to_string(),
        "airdropasc" => "AIRDROP ASC".to_string(),
        _ => {
            let stripped = chat_or_source
                .trim()
                .strip_prefix("tg:")
                .or_else(|| chat_or_source.trim().strip_prefix("TG:"))
                .unwrap_or(chat_or_source)
                .trim();
            match normalize_fancy_text(stripped).as_str() {
                "airdrop finder" => "Airdrop Finder".to_string(),
                "bang pateng | airdrop" | "bang pateng airdrop" => "BANG PATENG | AIRDROP".to_string(),
                "airdrop asc" => "AIRDROP ASC".to_string(),
                _ => stripped.to_string(),
            }
        }
    }
}

fn normalize_central_action(text: &str) -> String {
    let trimmed = text.trim();
    match trimmed {
        "🔥 Garapan" | "Garapan" => return "/garapan".to_string(),
        "📰 Berita" | "Berita" => return "/berita".to_string(),
        "📡 Peluang" | "Peluang" => return "/peluang".to_string(),
        "📅 TGE" | "TGE" => return "/tge".to_string(),
        "⚡ Streak & Stats" | "Streak & Stats" => return "/streak".to_string(),
        "🌐 Buka Web" | "Buka Web" => return "/web".to_string(),
        "❓ Bantuan" | "Bantuan" => return "/help".to_string(),
        _ => {}
    }
    let first = trimmed.split_whitespace().next().unwrap_or("");
    first
        .split('@')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
}

fn parse_login_code(text: &str) -> Option<String> {
    let mut parts = text.trim().split_whitespace();
    let cmd = parts.next()?;
    let base_cmd = cmd.split('@').next().unwrap_or("").to_ascii_lowercase();
    if base_cmd != "/start" {
        return None;
    }
    let arg = parts.next()?;
    let code = arg
        .strip_prefix("login_")
        .or_else(|| arg.strip_prefix("LOGIN_"))?;
    if code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()) {
        Some(code.to_string())
    } else {
        None
    }
}

fn is_plain_start(text: &str) -> bool {
    let first = text.trim().split_whitespace().next().unwrap_or("");
    let base = first.split('@').next().unwrap_or("").to_ascii_lowercase();
    base == "/start"
}

fn last_n_chars(s: &str, n: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= n {
        s.to_string()
    } else {
        chars[chars.len() - n..].iter().collect()
    }
}

pub async fn send_central_message(
    state: &AppState,
    chat_id: &str,
    html_text: &str,
    reply_markup: Option<Value>,
) -> Result<(), String> {
    send_central_message_inner(state, chat_id, html_text, reply_markup)
        .await
        .map(|_| ())
}

pub async fn send_central_message_get_id(
    state: &AppState,
    chat_id: &str,
    html_text: &str,
    reply_markup: Option<Value>,
) -> Result<Option<i64>, String> {
    send_central_message_inner(state, chat_id, html_text, reply_markup).await
}

async fn send_central_message_inner(
    state: &AppState,
    chat_id: &str,
    html_text: &str,
    reply_markup: Option<Value>,
) -> Result<Option<i64>, String> {
    if telegram_disabled() {
        return Ok(None);
    }
    let cid = chat_id.trim();
    if cid.is_empty() || cid.starts_with("local_") {
        return Ok(None);
    }
    let Some(token) = state
        .cfg
        .central_bot_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Err("central bot token not configured".to_string());
    };

    let endpoint = format!("https://api.telegram.org/bot{token}/sendMessage");
    let mut payload = json!({
        "chat_id": cid,
        "text": html_text,
        "parse_mode": "HTML",
        "disable_web_page_preview": true
    });
    if let Some(markup) = reply_markup {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("reply_markup".to_string(), markup);
        }
    }

    for attempt in 0..2 {
        let res = state
            .http_client
            .post(&endpoint)
            .timeout(StdDuration::from_secs(10))
            .json(&payload)
            .send()
            .await;

        match res {
            Ok(resp) => {
                let status = resp.status();
                let body: Value = resp.json().await.unwrap_or(Value::Null);
                let ok = body.get("ok").and_then(Value::as_bool).unwrap_or(false);
                if status.is_success() && ok {
                    let msg_id = body
                        .get("result")
                        .and_then(|r| r.get("message_id"))
                        .and_then(Value::as_i64);
                    return Ok(msg_id);
                }
                eprintln!("[central-bot] sendMessage failed: HTTP {}", status.as_u16());
                return Err(format!("telegram sendMessage HTTP {}", status.as_u16()));
            }
            Err(err) => {
                let transient = err.is_timeout() || err.is_connect();
                if attempt == 0 && transient {
                    tokio::time::sleep(StdDuration::from_millis(700)).await;
                    continue;
                }
                let kind = if err.is_timeout() {
                    "timeout"
                } else if err.is_connect() {
                    "connect"
                } else {
                    "network"
                };
                eprintln!("[central-bot] sendMessage error: {kind}");
                return Err(format!("telegram sendMessage {kind} error"));
            }
        }
    }

    Err("telegram sendMessage retry exhausted".to_string())
}

pub async fn edit_central_message(
    state: &AppState,
    chat_id: &str,
    message_id: i64,
    html_text: &str,
    reply_markup: Option<Value>,
) -> Result<(), String> {
    if telegram_disabled() {
        return Ok(());
    }
    let cid = chat_id.trim();
    if cid.is_empty() || message_id <= 0 || cid.starts_with("local_") {
        return Ok(());
    }
    let Some(token) = state
        .cfg
        .central_bot_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Err("central bot token not configured".to_string());
    };

    let endpoint = format!("https://api.telegram.org/bot{token}/editMessageText");
    let mut payload = json!({
        "chat_id": cid,
        "message_id": message_id,
        "text": html_text,
        "parse_mode": "HTML",
        "disable_web_page_preview": true
    });
    if let Some(markup) = reply_markup {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("reply_markup".to_string(), markup);
        }
    }

    let resp = state
        .http_client
        .post(&endpoint)
        .timeout(StdDuration::from_secs(10))
        .json(&payload)
        .send()
        .await
        .map_err(|err| {
            let kind = if err.is_timeout() { "timeout" } else { "network" };
            format!("telegram editMessageText {kind} error")
        })?;

    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    let ok = body.get("ok").and_then(Value::as_bool).unwrap_or(false);
    if status.is_success() && ok {
        return Ok(());
    }
    let desc = body
        .get("description")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_ascii_lowercase();
    if desc.contains("not modified") {
        return Ok(());
    }
    Err(format!("telegram editMessageText HTTP {}", status.as_u16()))
}

pub async fn answer_central_callback(
    state: &AppState,
    callback_query_id: &str,
    text: Option<&str>,
) -> Result<(), String> {
    if telegram_disabled() {
        return Ok(());
    }
    let qid = callback_query_id.trim();
    if qid.is_empty() {
        return Ok(());
    }
    let Some(token) = state
        .cfg
        .central_bot_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Err("central bot token not configured".to_string());
    };

    let endpoint = format!("https://api.telegram.org/bot{token}/answerCallbackQuery");
    let mut payload = json!({ "callback_query_id": qid });
    if let Some(msg) = text {
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("text".to_string(), Value::String(msg.to_string()));
        }
    }

    let resp = state
        .http_client
        .post(&endpoint)
        .timeout(StdDuration::from_secs(8))
        .json(&payload)
        .send()
        .await
        .map_err(|_| "telegram answerCallbackQuery network error".to_string())?;

    if resp.status().is_success() {
        Ok(())
    } else {
        Err(format!("telegram answerCallbackQuery HTTP {}", resp.status().as_u16()))
    }
}

fn find_workspace_for_chat(state: &AppState, chat_id: &str) -> Result<Option<BotWorkspace>, String> {
    let admin_chat_id = state.cfg.admin_chat_id.as_deref().map(str::trim);
    let admin_ws_id = state.cfg.admin_workspace_id;

    state.db.with_read(|conn| {
        let found = conn
            .query_row(
                "SELECT id, label, bot_chat_id FROM workspaces
                 WHERE bot_chat_id = ?1 AND bot_token_enc = ?2
                 ORDER BY id ASC LIMIT 1",
                params![chat_id, CENTRAL_TOKEN_MARKER],
                |r| {
                    Ok(BotWorkspace {
                        id: r.get(0)?,
                        label: r.get(1)?,
                        bot_chat_id: r.get(2)?,
                    })
                },
            )
            .optional()?;

        if found.is_some() {
            return Ok(found);
        }

        if let Some(adm) = admin_chat_id {
            if !adm.is_empty() && chat_id == adm {
                return conn
                    .query_row(
                        "SELECT id, label, bot_chat_id FROM workspaces WHERE id = ?1 LIMIT 1",
                        params![admin_ws_id],
                        |r| {
                            Ok(BotWorkspace {
                                id: r.get(0)?,
                                label: r.get(1)?,
                                bot_chat_id: r.get(2)?,
                            })
                        },
                    )
                    .optional();
            }
        }
        Ok(None)
    })
}

fn find_or_create_telegram_workspace(
    state: &AppState,
    chat_id: &str,
    username: &str,
    first_name: &str,
) -> Result<BotWorkspace, String> {
    let clean_user = username.trim().trim_start_matches('@');
    let display_label = if !clean_user.is_empty() {
        format!("@{clean_user}")
    } else if !first_name.trim().is_empty() {
        first_name.trim().to_string()
    } else {
        format!("TG #{}", last_n_chars(chat_id, 4))
    };
    let lower_user = clean_user.to_ascii_lowercase();

    state.db.with_write(|conn| {
        let existing = conn
            .query_row(
                "SELECT id, label, bot_chat_id FROM workspaces
                 WHERE bot_chat_id = ?1 AND bot_token_enc = ?2
                 ORDER BY id ASC LIMIT 1",
                params![chat_id, CENTRAL_TOKEN_MARKER],
                |r| {
                    Ok(BotWorkspace {
                        id: r.get(0)?,
                        label: r.get(1)?,
                        bot_chat_id: r.get(2)?,
                    })
                },
            )
            .optional()?;

        if let Some(ws) = existing {
            if ws.label != display_label {
                conn.execute(
                    "UPDATE workspaces SET label = ?1, bot_username = ?2 WHERE id = ?3",
                    params![display_label, lower_user, ws.id],
                )?;
                return Ok(BotWorkspace {
                    id: ws.id,
                    label: display_label,
                    bot_chat_id: ws.bot_chat_id,
                });
            }
            return Ok(ws);
        }

        conn.execute(
            "INSERT INTO workspaces (label, bot_token_enc, bot_username, bot_chat_id, is_admin)
             VALUES (?1, ?2, ?3, ?4, 0)",
            params![display_label, CENTRAL_TOKEN_MARKER, lower_user, chat_id],
        )?;
        let id = conn.last_insert_rowid();
        Ok(BotWorkspace {
            id,
            label: display_label,
            bot_chat_id: chat_id.to_string(),
        })
    })
}

fn calc_streak(days: &HashSet<String>) -> usize {
    let mut day = wib_today_date();
    let today_s = day.format("%Y-%m-%d").to_string();
    if !days.contains(&today_s) {
        day = match day.pred_opt() {
            Some(prev) => prev,
            None => return 0,
        };
    }
    let mut streak = 0usize;
    loop {
        let key = day.format("%Y-%m-%d").to_string();
        if !days.contains(&key) {
            break;
        }
        streak += 1;
        day = match day.pred_opt() {
            Some(prev) => prev,
            None => break,
        };
    }
    streak
}

fn load_active_project_summaries(state: &AppState, ws_id: i64) -> Result<Vec<ProjectSummary>, String> {
    let today = wib_today_string();
    state.db.with_read(|conn| {
        let mut p_stmt = conn.prepare(
            "SELECT id, name FROM projects
             WHERE workspace_id = ?1 AND status = 'active'
             ORDER BY created_at DESC",
        )?;
        let projects: Vec<(i64, String)> = p_stmt
            .query_map(params![ws_id], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;

        let mut t_stmt = conn.prepare(
            "SELECT id, title, COALESCE(freq, 'daily') AS freq FROM tasks WHERE project_id = ?1 ORDER BY created_at ASC",
        )?;
        let mut days_stmt = conn.prepare(
            "SELECT DISTINCT tl.day FROM task_logs tl
             JOIN tasks t ON t.id = tl.task_id
             WHERE t.project_id = ?1",
        )?;

        let mut summaries = Vec::with_capacity(projects.len());
        for (pid, pname) in projects {
            let tasks: Vec<ProjectTaskRow> = t_stmt
                .query_map(params![pid], |r| {
                    Ok(ProjectTaskRow {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        freq: r.get(2)?,
                    })
                })?
                .collect::<rusqlite::Result<_>>()?;

            let days: HashSet<String> = days_stmt
                .query_map(params![pid], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<_>>()?;

            let mut done_count = 0usize;
            let mut task_lines = Vec::with_capacity(tasks.len());
            for t in &tasks {
                // Only daily login/check-in and generic "Daily task" entries reset after midnight (00:00 WIB); all other tasks stay done.
                let done = if crate::engine::task_resets_daily(&t.freq, &t.title) {
                    conn.query_row(
                        "SELECT 1 FROM task_logs WHERE task_id = ?1 AND day = ?2 LIMIT 1",
                        params![t.id, today],
                        |_| Ok(true),
                    )
                    .optional()?
                    .unwrap_or(false)
                } else {
                    conn.query_row(
                        "SELECT 1 FROM task_logs WHERE task_id = ?1 LIMIT 1",
                        params![t.id],
                        |_| Ok(true),
                    )
                    .optional()?
                    .unwrap_or(false)
                };
                if done {
                    done_count += 1;
                }
                task_lines.push((done, t.title.clone()));
            }

            summaries.push(ProjectSummary {
                name: pname,
                tasks_done: done_count,
                tasks_total: tasks.len(),
                streak_days: calc_streak(&days),
                task_lines,
            });
        }

        Ok(summaries)
    })
}

fn is_admin_chat(cfg: &AppConfig, chat_id: &str) -> bool {
    match cfg.admin_chat_id.as_deref().map(str::trim) {
        Some(adm) if !adm.is_empty() => security::constant_time_eq(adm.as_bytes(), chat_id.as_bytes()),
        _ => false,
    }
}

fn build_command_reply(
    state: &AppState,
    ws: &BotWorkspace,
    chat_id: &str,
    raw_text: &str,
) -> Result<Option<BotReply>, String> {
    let cmd = normalize_central_action(raw_text);
    let app_url = state.cfg.app_url.trim_end_matches('/');

    match cmd.as_str() {
        "/stats" => {
            if !is_admin_chat(&state.cfg, chat_id) {
                return Ok(None);
            }
            let stats = state.db.with_read(|conn| {
                let total_users: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM workspaces WHERE bot_token_enc = ?1",
                    params![CENTRAL_TOKEN_MARKER],
                    |r| r.get(0),
                )?;
                let active_sessions: i64 = conn.query_row(
                    "SELECT COUNT(DISTINCT w.id)
                     FROM workspaces w
                     JOIN sessions s ON s.workspace_id = w.id
                     WHERE w.bot_token_enc = ?1 AND datetime(s.expires_at) > datetime('now')",
                    params![CENTRAL_TOKEN_MARKER],
                    |r| r.get(0),
                )?;
                let active_builders: i64 = conn.query_row(
                    "SELECT COUNT(DISTINCT workspace_id) FROM projects
                     WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?1)",
                    params![CENTRAL_TOKEN_MARKER],
                    |r| r.get(0),
                )?;
                let total_proj: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM projects
                     WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?1)",
                    params![CENTRAL_TOKEN_MARKER],
                    |r| r.get(0),
                )?;
                let total_tasks: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM tasks
                     WHERE project_id IN (
                       SELECT id FROM projects
                       WHERE workspace_id IN (SELECT id FROM workspaces WHERE bot_token_enc = ?1)
                     )",
                    params![CENTRAL_TOKEN_MARKER],
                    |r| r.get(0),
                )?;
                let mut top_stmt = conn.prepare(
                    "SELECT w.label,
                            (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id) AS p,
                            (SELECT COUNT(*) FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.workspace_id = w.id) AS t
                     FROM workspaces w
                     WHERE w.bot_token_enc = ?1
                     ORDER BY p DESC, t DESC
                     LIMIT 5",
                )?;
                let top: Vec<(String, i64, i64)> = top_stmt
                    .query_map(params![CENTRAL_TOKEN_MARKER], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                    .collect::<rusqlite::Result<_>>()?;

                let mut newest_stmt = conn.prepare(
                    "SELECT label FROM workspaces
                     WHERE bot_token_enc = ?1
                     ORDER BY id DESC LIMIT 5",
                )?;
                let newest: Vec<String> = newest_stmt
                    .query_map(params![CENTRAL_TOKEN_MARKER], |r| r.get(0))?
                    .collect::<rusqlite::Result<_>>()?;

                Ok((total_users, active_sessions, active_builders, total_proj, total_tasks, top, newest))
            })?;

            let (total_users, active_sessions, active_builders, total_proj, total_tasks, top, newest) = stats;
            let mut lines = vec![
                "📊 <b>ADMIN STATS</b>".to_string(),
                format!("• Total pengguna: <b>{total_users}</b>"),
                format!("• Sesi browser aktif: <b>{active_sessions}</b>"),
                format!("• User udah garap: <b>{active_builders}</b>"),
                format!("• Total garapan / task: <b>{total_proj}</b> / <b>{total_tasks}</b>"),
                String::new(),
                "<b>Top 5 aktif</b>".to_string(),
            ];
            for (label, p, t) in top {
                lines.push(format!("• {} · {p}p / {t}t", security::escape_html(&label)));
            }
            lines.push(String::new());
            lines.push("<b>5 terbaru</b>".to_string());
            for label in newest {
                lines.push(format!("• {}", security::escape_html(&label)));
            }

            Ok(Some(BotReply {
                text: lines.join("\n"),
                reply_markup: Some(inline_bar(app_url, "streak", "/app")),
            }))
        }

        "/help" => {
            let lines = vec![
                "🤖 <b>AIRDROPTRACKER BOT</b>".to_string(),
                format!("Akun: <b>{}</b>", security::escape_html(&ws.label)),
                String::new(),
                "Pilih tombol di bawah atau ketik <code>/</code>".to_string(),
                "• /garapan : progres &amp; checklist harian".to_string(),
                "• /berita : update terbaru 3 grup sumber".to_string(),
                "• /peluang : peluang airdrop terbaru".to_string(),
                "• /tge : jadwal TGE garapan aktif kamu".to_string(),
                "• /streak : statistik streak &amp; ringkasan".to_string(),
                "• /logoutall : putus semua sesi browser".to_string(),
            ];
            Ok(Some(BotReply {
                text: lines.join("\n"),
                reply_markup: Some(persistent_reply_keyboard()),
            }))
        }

        "/web" => {
            let markup = json!({
                "inline_keyboard": [
                    [
                        { "text": "📰 Berita", "url": format!("{app_url}/app") },
                        { "text": "📡 Peluang", "url": format!("{app_url}/app?tab=oppo") }
                    ],
                    [
                        { "text": "🔥 Garapan Gw", "url": format!("{app_url}/app?tab=today") },
                        { "text": "🏠 Landing Page", "url": format!("{app_url}/") }
                    ]
                ]
            });
            Ok(Some(BotReply {
                text: "🌐 <b>Buka Dashboard AirdropTracker</b>\n\nPilih halaman yang mau langsung dibuka:".to_string(),
                reply_markup: Some(markup),
            }))
        }

        "/garapan" => {
            let views = load_active_project_summaries(state, ws.id)?;
            if views.is_empty() {
                let markup = json!({
                    "inline_keyboard": [
                        [
                            { "text": "📡 Lihat Peluang", "callback_data": "refresh:peluang" },
                            { "text": "🌐 Buka Web", "url": format!("{app_url}/app?tab=oppo") }
                        ]
                    ]
                });
                return Ok(Some(BotReply {
                    text: "🔥 <b>GARAPAN KAMU</b>\n\nBelum ada garapan aktif\nBuka menu <b>📡 Peluang</b> atau tambah lewat web ya".to_string(),
                    reply_markup: Some(markup),
                }));
            }

            let total_done: usize = views.iter().map(|v| v.tasks_done).sum();
            let total_tasks: usize = views.iter().map(|v| v.tasks_total).sum();
            let total_pct = if total_tasks > 0 {
                (total_done * 100) / total_tasks
            } else {
                0
            };
            let header_line = if total_tasks > 0 && total_done >= total_tasks {
                "✅ <b>GARAPAN HARI INI</b> · SELESAI".to_string()
            } else {
                format!("📋 <b>GARAPAN HARI INI</b> · {total_pct}%")
            };
            let mut lines = vec![
                format!(
                    "{header_line}\n<blockquote><code>{}</code> {total_done}/{total_tasks}</blockquote>",
                    progress_bar(total_done, total_tasks, 10)
                ),
                String::new(),
            ];
            let mut shown = 0usize;
            for p in views.iter().take(10) {
                let all_done = p.tasks_total > 0 && p.tasks_done >= p.tasks_total;
                let pct = if p.tasks_total > 0 {
                    (p.tasks_done * 100) / p.tasks_total
                } else {
                    0
                };
                let proj_header = if all_done {
                    format!("✅ <b>{}</b> · SELESAI", security::escape_html(&p.name))
                } else {
                    format!("📋 <b>{}</b> · {pct}%", security::escape_html(&p.name))
                };
                let streak = if p.streak_days > 0 {
                    format!(" · 🔥 {}h", p.streak_days)
                } else {
                    String::new()
                };
                let mut inner = vec![format!(
                    "<code>{}</code> {}/{}{}",
                    progress_bar(p.tasks_done, p.tasks_total, 10),
                    p.tasks_done,
                    p.tasks_total,
                    streak
                )];
                for (done, title) in p.task_lines.iter().take(6) {
                    let esc_title = security::escape_html(title);
                    if *done {
                        inner.push(format!("🟢 <s>{esc_title}</s>"));
                    } else {
                        inner.push(format!("🔴 {esc_title}"));
                    }
                }
                if p.tasks_total > 6 {
                    inner.push(format!("<i>+{} task lain</i>", p.tasks_total - 6));
                }
                let remaining_after = views.len().saturating_sub(shown + 1);
                let suffix_chars = if remaining_after > 0 {
                    format!("\n<i>+{remaining_after} garapan lain (cek di web)</i>")
                        .chars()
                        .count()
                } else {
                    0
                };
                let mut candidate = lines.clone();
                candidate.push(proj_header);
                candidate.push(format!("<blockquote>{}</blockquote>", inner.join("\n")));
                candidate.push(String::new());
                if candidate.join("\n").chars().count() + suffix_chars > 3800 {
                    break;
                }
                lines = candidate;
                shown += 1;
            }

            let mut text = lines.join("\n").trim().to_string();
            if shown < views.len() {
                let remaining = views.len() - shown;
                let suffix = format!("\n<i>+{remaining} garapan lain (cek di web)</i>");
                if text.chars().count() + suffix.chars().count() <= 3800 {
                    text.push_str(&suffix);
                }
            }

            Ok(Some(BotReply {
                text,
                reply_markup: Some(inline_bar(app_url, "garapan", "/app?tab=today")),
            }))
        }

        "/berita" => {
            let reply = build_berita_reply(state, ws.id, false)?;
            Ok(Some(reply))
        }

        "/peluang" | "/saran" => {
            let rows = state.db.with_read(|conn| {
                let mut stmt = conn.prepare(
                    "SELECT name, title, tier, url, link, source
                     FROM opportunities
                     WHERE datetime(created_at) >= datetime('now', '-120 days')
                       AND upper(tier) IN ('S', 'A')
                     ORDER BY CASE upper(tier) WHEN 'S' THEN 0 ELSE 1 END, created_at DESC
                     LIMIT 40",
                )?;
                let out = stmt
                    .query_map([], |r| {
                        Ok((
                            r.get::<_, String>(0).unwrap_or_default(),
                            r.get::<_, String>(1).unwrap_or_default(),
                            r.get::<_, String>(2).unwrap_or_default(),
                            r.get::<_, String>(3).unwrap_or_default(),
                            r.get::<_, String>(4).unwrap_or_default(),
                            r.get::<_, String>(5).unwrap_or_default(),
                        ))
                    })?
                    .collect::<rusqlite::Result<Vec<_>>>();
                out
            })?;

            let filtered: Vec<_> = rows
                .into_iter()
                .filter(|r| {
                    matches!(r.2.trim().to_ascii_uppercase().as_str(), "S" | "A")
                        && is_allowed_tg_source(&r.5)
                })
                .take(6)
                .collect();

            if filtered.is_empty() {
                return Ok(Some(BotReply {
                    text: "📡 Belum ada peluang Tier S/A baru".to_string(),
                    reply_markup: Some(inline_bar(app_url, "peluang", "/app?tab=oppo")),
                }));
            }

            let mut lines = vec!["📡 <b>PELUANG PILIHAN (TIER S/A)</b>".to_string(), String::new()];
            for (name, title, tier, url, link, source) in filtered {
                let label = if !name.trim().is_empty() {
                    name
                } else {
                    title.chars().take(40).collect()
                };
                let grp = canonical_tg_group_label(&source);
                let tier_badge = match tier.trim().to_ascii_uppercase().as_str() {
                    "S" => "🔥 S",
                    "A" => "⭐ A",
                    _ => continue,
                };
                lines.push(format!(
                    "• <b>[{}] {}</b> <i>· {}</i>",
                    tier_badge,
                    security::escape_html(&label),
                    security::escape_html(&grp)
                ));
                let mut links = Vec::new();
                if is_http_url(&url) {
                    links.push(format!(
                        "<a href=\"{}\">situs ↗</a>",
                        security::escape_html(url.trim())
                    ));
                }
                if is_http_url(&link) {
                    links.push(format!(
                        "<a href=\"{}\">pesan tg ↗</a>",
                        security::escape_html(link.trim())
                    ));
                }
                if !links.is_empty() {
                    lines.push(format!("  {}", links.join("  ·  ")));
                }
            }

            Ok(Some(BotReply {
                text: lines.join("\n"),
                reply_markup: Some(inline_bar(app_url, "peluang", "/app?tab=oppo")),
            }))
        }

        "/tge" => {
            // Query uses `t.name AS event_name` (exact live TS schema column!)
            let rows = state.db.with_read(|conn| {
                let mut stmt = conn.prepare(
                    "SELECT t.tge_date, t.name AS event_name, p.name
                     FROM tge_events t
                     JOIN projects p ON p.id = t.project_id
                     WHERE p.workspace_id = ?1 AND p.status = 'active' AND t.status = 'new'
                     ORDER BY CASE WHEN t.tge_date IS NULL THEN 1 ELSE 0 END, t.tge_date ASC
                     LIMIT 8",
                )?;
                let out = stmt
                    .query_map(params![ws.id], |r| {
                        Ok((
                            r.get::<_, Option<String>>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, String>(2)?,
                        ))
                    })?
                    .collect::<rusqlite::Result<Vec<_>>>();
                out
            })?;

            if rows.is_empty() {
                return Ok(Some(BotReply {
                    text: "📅 <b>RADAR TGE KAMU</b>\n\nBelum ada jadwal TGE untuk garapan aktif kamu".to_string(),
                    reply_markup: Some(inline_bar(app_url, "tge", "/app?tab=today")),
                }));
            }

            let mut lines = vec!["📅 <b>RADAR TGE KAMU</b>".to_string(), String::new()];
            for (tge_date, _event_name, proj_name) in rows {
                let date_label = tge_date.unwrap_or_else(|| "TBA".to_string());
                let date_label = if date_label.trim().is_empty() {
                    "TBA".to_string()
                } else {
                    date_label
                };
                lines.push(format!(
                    "• <b>{}</b> · {}",
                    security::escape_html(&proj_name),
                    security::escape_html(&date_label)
                ));
            }

            Ok(Some(BotReply {
                text: lines.join("\n"),
                reply_markup: Some(inline_bar(app_url, "tge", "/app?tab=today")),
            }))
        }

        "/streak" => {
            let views = load_active_project_summaries(state, ws.id)?;
            let total_done: usize = views.iter().map(|v| v.tasks_done).sum();
            let total_tasks: usize = views.iter().map(|v| v.tasks_total).sum();
            let best_streak: usize = views.iter().map(|v| v.streak_days).max().unwrap_or(0);
            let pct = if total_tasks > 0 {
                ((total_done as f64 / total_tasks as f64) * 100.0).round() as usize
            } else {
                0
            };
            let tge_count: i64 = state.db.with_read(|conn| {
                conn.query_row(
                    "SELECT COUNT(*) FROM tge_events t
                     JOIN projects p ON p.id = t.project_id
                     WHERE p.workspace_id = ?1 AND p.status = 'active' AND t.status = 'new'",
                    params![ws.id],
                    |r| r.get(0),
                )
            })?;

            let lines = vec![
                "⚡ <b>STATISTIK KAMU</b>".to_string(),
                format!("Akun: <b>{}</b>", security::escape_html(&ws.label)),
                String::new(),
                format!(
                    "<code>{}</code> <b>{pct}%</b>",
                    progress_bar(total_done, total_tasks, 12)
                ),
                format!("• Task hari ini: <b>{total_done}/{total_tasks}</b>"),
                format!("• Project aktif: <b>{}</b>", views.len()),
                format!("• Streak tertinggi: <b>{best_streak} hari</b>"),
                format!("• Jadwal TGE: <b>{tge_count}</b>"),
            ];

            Ok(Some(BotReply {
                text: lines.join("\n"),
                reply_markup: Some(inline_bar(app_url, "streak", "/app?tab=today")),
            }))
        }

        "/logoutall" => {
            let revoked = state.db.with_write(|conn| {
                conn.execute("DELETE FROM sessions WHERE workspace_id = ?1", params![ws.id])
            })?;
            let markup = json!({
                "inline_keyboard": [
                    [{ "text": "🔐 Login Lagi", "url": format!("{app_url}/login") }]
                ]
            });
            Ok(Some(BotReply {
                text: format!(
                    "🔒 <b>{revoked} sesi browser aktif</b> udah diputus\n\nKapan pun mau masuk lagi, klik <b>Masuk dengan Telegram</b> di website"
                ),
                reply_markup: Some(markup),
            }))
        }

        _ => Ok(None),
    }
}

pub async fn handle_central_webhook(
    state: Arc<AppState>,
    secret: String,
    body: Vec<u8>,
) -> ApiResponse {
    // Fail-closed: reject if webhook secret is unset/empty or mismatches
    let Some(expected) = get_central_webhook_secret(&state.cfg) else {
        return ApiResponse::json(403, json!({ "ok": false }));
    };
    if secret.is_empty() || !security::constant_time_eq(expected.as_bytes(), secret.as_bytes()) {
        return ApiResponse::json(403, json!({ "ok": false }));
    }

    let update: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);

    // 1. Handle inline button callback_query (refresh:*)
    if let Some(cb) = update.get("callback_query") {
        let cb_id = cb.get("id").and_then(Value::as_str).unwrap_or("");
        let cb_data = cb.get("data").and_then(Value::as_str).unwrap_or("");
        let msg_id = cb
            .pointer("/message/message_id")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let chat_id_str = cb
            .pointer("/message/chat/id")
            .and_then(Value::as_i64)
            .map(|n| n.to_string())
            .unwrap_or_default();

        if !cb_id.is_empty() && !chat_id_str.is_empty() && msg_id > 0 {
            if matches!(cb_data, "berita:all" | "berita:mine") {
                let scope_mine = cb_data == "berita:mine";
                if let Ok(Some(ws)) = find_workspace_for_chat(&state, &chat_id_str) {
                    if let Ok(reply) = build_berita_reply(&state, ws.id, scope_mine) {
                        let _ = edit_central_message(
                            &state,
                            &chat_id_str,
                            msg_id,
                            &reply.text,
                            reply.reply_markup,
                        )
                        .await;
                        let toast = if scope_mine {
                            "Berita garapan kamu ✓"
                        } else {
                            "Semua berita ✓"
                        };
                        let _ = answer_central_callback(&state, cb_id, Some(toast)).await;
                        return ApiResponse::json(200, json!({ "ok": true }));
                    }
                }
            } else if let Some(target) = cb_data.strip_prefix("refresh:") {
                if matches!(target, "garapan" | "berita" | "peluang" | "tge" | "streak") {
                    if let Ok(Some(ws)) = find_workspace_for_chat(&state, &chat_id_str) {
                        let cmd = format!("/{target}");
                        if let Ok(Some(reply)) = build_command_reply(&state, &ws, &chat_id_str, &cmd) {
                            let _ = edit_central_message(
                                &state,
                                &chat_id_str,
                                msg_id,
                                &reply.text,
                                reply.reply_markup,
                            )
                            .await;
                            let _ = answer_central_callback(&state, cb_id, Some("Diperbarui ✓")).await;
                            return ApiResponse::json(200, json!({ "ok": true }));
                        }
                    }
                }
            }
            let _ = answer_central_callback(&state, cb_id, None).await;
        }
        return ApiResponse::json(200, json!({ "ok": true }));
    }

    // 2. Handle private text messages
    let Some(msg) = update.get("message") else {
        return ApiResponse::json(200, json!({ "ok": true }));
    };
    let chat_type = msg.pointer("/chat/type").and_then(Value::as_str).unwrap_or("");
    let chat_id = msg
        .pointer("/chat/id")
        .and_then(Value::as_i64)
        .map(|n| n.to_string())
        .unwrap_or_default();
    let text = msg.get("text").and_then(Value::as_str).unwrap_or("").trim();

    if text.is_empty() || chat_id.is_empty() || chat_type != "private" {
        return ApiResponse::json(200, json!({ "ok": true }));
    }

    let username = msg.pointer("/from/username").and_then(Value::as_str).unwrap_or("");
    let first_name = msg.pointer("/from/first_name").and_then(Value::as_str).unwrap_or("");

    // 2a. /start login_<code> verification flow
    if let Some(code) = parse_login_code(text) {
        let pending_nonce = state
            .db
            .with_read(|conn| {
                let mut stmt = conn.prepare(
                    "SELECT nonce, expires_at FROM auth_nonces
                     WHERE code = ?1 AND purpose = 'tg_central_login' AND used = 0
                     ORDER BY created_at DESC LIMIT 5",
                )?;
                let rows = stmt
                    .query_map(params![code], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                    })?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                Ok(rows
                    .into_iter()
                    .find(|(_, exp)| is_nonce_unexpired(exp))
                    .map(|(nonce, _)| nonce))
            })
            .unwrap_or(None);

        let Some(nonce) = pending_nonce else {
            let _ = send_central_message(
                &state,
                &chat_id,
                "⚠️ Kode login tidak ditemukan atau sudah kedaluwarsa, klik <b>Masuk dengan Telegram</b> lagi di web",
                Some(persistent_reply_keyboard()),
            )
            .await;
            return ApiResponse::json(200, json!({ "ok": true }));
        };

        let Ok(ws) = find_or_create_telegram_workspace(&state, &chat_id, username, first_name) else {
            return ApiResponse::json(200, json!({ "ok": true }));
        };

        let updated = state
            .db
            .with_write(|conn| {
                conn.execute(
                    "UPDATE auth_nonces SET verified = 1, workspace_id = ?1
                     WHERE nonce = ?2 AND used = 0 AND datetime(expires_at) > datetime('now')",
                    params![ws.id, nonce],
                )
            })
            .unwrap_or(0);

        if updated == 0 {
            let _ = send_central_message(
                &state,
                &chat_id,
                "⚠️ Kode login tidak ditemukan atau sudah kedaluwarsa, klik <b>Masuk dengan Telegram</b> lagi di web",
                Some(persistent_reply_keyboard()),
            )
            .await;
            return ApiResponse::json(200, json!({ "ok": true }));
        }

        let welcome = format!(
            "✅ <b>Terverifikasi!</b>\nAkun <b>{}</b> langsung masuk di browser kamu\n\nSemua garapan, checklist, berita &amp; peluang bisa langsung dipantau lewat tombol di bawah atau menu <code>/</code>",
            security::escape_html(&ws.label)
        );
        let _ = send_central_message(&state, &chat_id, &welcome, Some(persistent_reply_keyboard())).await;
        return ApiResponse::json(200, json!({ "ok": true }));
    }

    // 2b. Plain /start greeting
    let existing_ws = find_workspace_for_chat(&state, &chat_id).unwrap_or(None);
    if is_plain_start(text) {
        let ws = match existing_ws {
            Some(w) => Ok(w),
            None => find_or_create_telegram_workspace(&state, &chat_id, username, first_name),
        };
        if let Ok(ws) = ws {
            let greet = format!(
                "👋 <b>Halo {}!</b>\nSelamat datang di <b>AirdropTracker Bot</b>\n\nPilih menu cepat lewat tombol di bawah atau ketik <code>/</code> buat lihat semua perintah",
                security::escape_html(&ws.label)
            );
            let _ = send_central_message(&state, &chat_id, &greet, Some(persistent_reply_keyboard())).await;
        }
        return ApiResponse::json(200, json!({ "ok": true }));
    }

    // 2c. Authenticated bot commands & reply keyboard buttons
    let Some(ws) = existing_ws else {
        let _ = send_central_message(
            &state,
            &chat_id,
            "Klik <b>Masuk dengan Telegram</b> di website dulu biar akun kamu terhubung",
            Some(persistent_reply_keyboard()),
        )
        .await;
        return ApiResponse::json(200, json!({ "ok": true }));
    };

    if let Ok(Some(reply)) = build_command_reply(&state, &ws, &chat_id, text) {
        let _ = send_central_message(&state, &chat_id, &reply.text, reply.reply_markup).await;
    }

    ApiResponse::json(200, json!({ "ok": true }))
}
