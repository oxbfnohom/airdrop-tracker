use http::header::{
    HeaderMap, HeaderValue, COOKIE, REFERRER_POLICY, STRICT_TRANSPORT_SECURITY,
    X_CONTENT_TYPE_OPTIONS, X_FRAME_OPTIONS,
};
use serde_json::Value;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const MAX_BODY_BYTES: usize = 262_144;
pub const SESSION_COOKIE: &str = "at_ws";
const MAINTENANCE_FILE: &str = "data/.maintenance";
const RATE_LIMITER_MAX_KEYS: usize = 10_000;
const RATE_LIMITER_PRUNE_INTERVAL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub struct ApiResponse {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
    pub headers: Vec<(String, String)>,
}

impl ApiResponse {
    pub fn json(status: u16, value: Value) -> Self {
        let body = serde_json::to_vec(&value).unwrap_or_else(|_| b"{}".to_vec());
        Self {
            status,
            content_type: "application/json; charset=utf-8",
            body,
            headers: Vec::new(),
        }
    }

    #[allow(dead_code)]
    pub fn json_bytes(status: u16, bytes: Vec<u8>) -> Self {
        Self {
            status,
            content_type: "application/json; charset=utf-8",
            body: bytes,
            headers: Vec::new(),
        }
    }

    pub fn text(status: u16, msg: &str) -> Self {
        Self {
            status,
            content_type: "text/plain; charset=utf-8",
            body: msg.as_bytes().to_vec(),
            headers: Vec::new(),
        }
    }

    pub fn with_header(mut self, k: &str, v: impl Into<String>) -> Self {
        self.headers.push((k.to_string(), v.into()));
        self
    }
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub db_path: String,
    pub static_dir: String,
    pub cookie_secure: bool,
    /// True when `MAINTENANCE_MODE=1` is set in env.
    /// `is_maintenance_active` also checks `data/.maintenance` dynamically on each request.
    pub maintenance_mode: bool,
    pub admin_workspace_id: i64,
    pub admin_chat_id: Option<String>,
    pub central_bot_token: Option<String>,
    pub central_bot_username: String,
    /// Fail-closed: `None` if unset/empty (no hardcoded fallback).
    pub central_webhook_secret: Option<String>,
    pub app_url: String,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let dotenv = load_dotenv_file(".env.local");

        let get = |key: &str| -> Option<String> {
            std::env::var(key)
                .ok()
                .or_else(|| dotenv.get(key).cloned())
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };

        let host = get("HOST").unwrap_or_else(|| "127.0.0.1".to_string());
        let port = get("PORT")
            .and_then(|v| v.parse::<u16>().ok())
            .filter(|&p| p > 0)
            .unwrap_or(3111);
        let db_path = get("AIRDROP_DB").unwrap_or_else(|| "data/airdrop.db".to_string());
        let static_dir = get("STATIC_DIR").unwrap_or_else(|| "ui-build/out".to_string());

        let cookie_secure = match get("COOKIE_SECURE").as_deref() {
            Some("1") | Some("true") | Some("yes") => true,
            Some("0") | Some("false") | Some("no") => false,
            _ => get("NODE_ENV")
                .map(|v| v.eq_ignore_ascii_case("production"))
                .unwrap_or(false),
        };

        let maintenance_mode = get("MAINTENANCE_MODE")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true") || v.eq_ignore_ascii_case("yes"))
            .unwrap_or(false);

        let admin_workspace_id = get("ADMIN_WORKSPACE_ID")
            .and_then(|v| v.parse::<i64>().ok())
            .filter(|&id| id > 0)
            .unwrap_or(1);

        let admin_chat_id = get("TELEGRAM_CHAT_ID");
        let central_bot_token = get("CENTRAL_BOT_TOKEN").or_else(|| get("TELEGRAM_BOT_TOKEN"));
        let central_bot_username = get("CENTRAL_BOT_USERNAME")
            .map(|u| u.trim_start_matches('@').to_string())
            .filter(|u| !u.is_empty())
            .unwrap_or_else(|| "airdroptrackeridbot".to_string());

        // Fail-closed: never fall back to a hardcoded webhook secret.
        let central_webhook_secret =
            get("CENTRAL_WEBHOOK_SECRET").or_else(|| get("CENTRAL_BOT_WEBHOOK_SECRET"));

        let app_url = get("APP_URL")
            .or_else(|| get("NEXT_PUBLIC_APP_URL"))
            .unwrap_or_else(|| "https://airdrop-tracker-id.vercel.app".to_string())
            .trim_end_matches('/')
            .to_string();

        Self {
            host,
            port,
            db_path,
            static_dir,
            cookie_secure,
            maintenance_mode,
            admin_workspace_id,
            admin_chat_id,
            central_bot_token,
            central_bot_username,
            central_webhook_secret,
            app_url,
        }
    }
}

/// Optional `.env.local` fallback parser. Never logs or prints values.
fn load_dotenv_file(path: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok(raw) = std::fs::read_to_string(path) else {
        return map;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let trimmed = trimmed.strip_prefix("export ").unwrap_or(trimmed).trim();
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim();
        if key.is_empty() {
            continue;
        }
        let mut val = v.trim();
        if val.len() >= 2
            && ((val.starts_with('"') && val.ends_with('"'))
                || (val.starts_with('\'') && val.ends_with('\'')))
        {
            val = &val[1..val.len() - 1];
        }
        map.insert(key.to_string(), val.to_string());
    }
    map
}

struct RateEntry {
    count: u32,
    window_start: Instant,
    window: Duration,
}

struct RateState {
    entries: HashMap<String, RateEntry>,
    last_prune: Instant,
}

pub struct RateLimiter {
    inner: Mutex<RateState>,
}

impl Default for RateLimiter {
    fn default() -> Self {
        Self::new()
    }
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(RateState {
                entries: HashMap::new(),
                last_prune: Instant::now(),
            }),
        }
    }

    /// Returns `true` when the request is allowed, `false` when rate limited.
    pub fn check(&self, key: &str, max_requests: u32, window: Duration) -> bool {
        let now = Instant::now();
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());

        if now.duration_since(guard.last_prune) >= RATE_LIMITER_PRUNE_INTERVAL
            || guard.entries.len() > 2_048
        {
            guard
                .entries
                .retain(|_, entry| now.duration_since(entry.window_start) < entry.window);
            guard.last_prune = now;
        }

        if let Some(entry) = guard.entries.get_mut(key) {
            if now.duration_since(entry.window_start) >= window {
                entry.count = 1;
                entry.window_start = now;
                entry.window = window;
                return true;
            }
            if entry.count >= max_requests {
                return false;
            }
            entry.count = entry.count.saturating_add(1);
            return true;
        }

        if guard.entries.len() >= RATE_LIMITER_MAX_KEYS {
            guard
                .entries
                .retain(|_, entry| now.duration_since(entry.window_start) < entry.window);
            if guard.entries.len() >= RATE_LIMITER_MAX_KEYS {
                return false;
            }
        }

        guard.entries.insert(
            key.to_string(),
            RateEntry {
                count: 1,
                window_start: now,
                window,
            },
        );
        true
    }

    pub fn allow(&self, bucket: &str, ip: &str, max_requests: u32, window_secs: u64) -> bool {
        let key = format!("{bucket}:{ip}");
        self.check(&key, max_requests, Duration::from_secs(window_secs.max(1)))
    }
}

pub fn apply_security_headers<B>(resp: &mut http::Response<B>, is_html: bool, cookie_secure: bool) {
    let headers = resp.headers_mut();
    headers.insert(X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(
        REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    if is_html {
        headers.insert(
            http::header::HeaderName::from_static("permissions-policy"),
            HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
        );
    }
    if cookie_secure {
        headers.insert(
            STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000; includeSubDomains"),
        );
    }
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff: usize = a.len() ^ b.len();
    for i in 0..max_len {
        let x = a.get(i).copied().unwrap_or(0) as usize;
        let y = b.get(i).copied().unwrap_or(0) as usize;
        diff |= x ^ y;
    }
    diff == 0
}

pub fn parse_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    for raw_val in headers.get_all(COOKIE) {
        let Ok(raw) = raw_val.to_str() else {
            continue;
        };
        for part in raw.split(';') {
            if let Some((k, v)) = part.trim().split_once('=') {
                if k.trim() == name {
                    let val = v.trim();
                    if !val.is_empty() {
                        return Some(val.to_string());
                    }
                }
            }
        }
    }
    None
}

pub fn make_auth_cookie(token: &str, max_age_secs: i64, secure: bool) -> String {
    make_named_cookie(SESSION_COOKIE, token, max_age_secs, secure)
}

pub fn make_named_cookie(name: &str, token: &str, max_age_secs: i64, secure: bool) -> String {
    let clamped_age = max_age_secs.max(0);
    if secure {
        format!("{name}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={clamped_age}; Secure")
    } else {
        format!("{name}={token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={clamped_age}")
    }
}

pub fn client_ip(headers: &HeaderMap, peer: SocketAddr) -> String {
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = xff.split(',').next().map(|s| s.trim()) {
            let valid = !first.is_empty()
                && first.len() <= 64
                && first
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() || b == b'.' || b == b':');
            if valid {
                return first.to_string();
            }
        }
    }
    peer.ip().to_string()
}

pub fn is_maintenance_active(cfg: &AppConfig) -> bool {
    cfg.maintenance_mode || Path::new(MAINTENANCE_FILE).exists()
}

pub fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}
