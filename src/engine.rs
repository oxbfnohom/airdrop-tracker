use crate::bot::{self, CENTRAL_TOKEN_MARKER};
use crate::security::{self, ApiResponse};
use crate::AppState;
use chrono::{
    DateTime, Datelike, Duration as ChronoDuration, NaiveDate, NaiveDateTime, SecondsFormat, Utc,
};
use http::header::USER_AGENT;
use http::HeaderMap;
use regex::Regex;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, LazyLock, RwLock};
use std::time::{Duration, Instant};

const ALLOWED_GROUPS: [&str; 3] = ["airdropfind", "airdropasc", "bangpateng_airdrop"];
const ALLOWED_TG_SQL_IN: &str = "'airdropfind','airdropasc','bangpateng_airdrop'";
const ALLOWED_STATUSES: [&str; 3] = ["active", "archived", "done"];
const ALLOWED_FREQS: [&str; 3] = ["daily", "weekly", "once"];
const SESSION_TTL_SECS: i64 = 30 * 86_400;
const NEWS_CACHE_TTL: Duration = Duration::from_secs(120);
const OPP_CACHE_FRESH_TTL: Duration = Duration::from_secs(300);
const OPP_CACHE_SWR_TTL: Duration = Duration::from_secs(1200);
const TG_CACHE_TTL: Duration = Duration::from_secs(300);
const MAX_URL_LEN: usize = 2048;
const MAX_TEXT_LEN: usize = 4000;
const MAX_NAME_LEN: usize = 160;

/* ---------------- Compiled Regexes (Zero Panic) ---------------- */

fn compile_re(pat: &str) -> Option<Regex> {
    Regex::new(pat).ok()
}

static URL_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r#"https?://[^\s<>"'`)\]]+"#));
static INFO_KW_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(tge|snapshot|listing|listed|claim|checker|eligib\w*|deadline|mainnet|testnet|waitlist|whitelist|airdrop|reward|tokenomics|funding|raised|seed|vesting|update|resubmit|launch|mint|freemint|live|register|quest|task|point|points|bonus|giveaway|alert|warning|important|pengumuman|info|cek|garap|buka|tutup|selesai|akhir)\b")
});
static MOBILE_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(play\.google\.com/store|apps\.apple\.com|testflight\.apple\.com|\.apk\b|download\s+(?:the\s+)?app\b|download\s+(?:the\s+)?(?:app|apk)\s+(?:on|from)\s+(?:play\s*store|app\s*store|android|ios)|mobile[\s-]+only|android[\s-]+only|ios[\s-]+only|khusus\s+(?:hp|android|ios)|hp\s+doang)\b")
});
static CASUAL_CHAT_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)^(pantau aja|info bang|coba cek|gas bang|kudu konek|nungguin|iya bang|udah bang)\b")
});
static OPPO_GATE_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)airdrop|testnet|quest|galxe|zealy|layer3|points?|faucet|farming|incentive|campaign|early ?access|whitelist|waitlist|free ?mint|mint|eligib|claim|register|reward|badge|nft|giveaway|raffle|snapshot|mainnet|tge|presale|interaction|task|submit|uid|beta|alpha|node|retro")
});
static SPONSOR_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)sponsor(ed)?|promoted|advertis")
});
static RECAP_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?is)daily\s+recap|rekap(\s+harian)?|ringkasan\s+(hari|harian)|recap\s*[-–:]|weekly\s+recap|roundup|mint\s+today\b.{0,400}\bfreemint\b.{0,400}\bfreemint\b")
});
static MULTI_DIGEST_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?im)^\s*➜\s*(?:airdrop|giveaway|waitlist|update\s*&\s*info)\b")
});
static CLOSED_NO_AIRDROP_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(no\s+airdrop|not\s+(?:an\s+)?airdrop|scam\s+alert|rug\s*pull|campaign\s+(?:has\s+)?ended|event\s+(?:has\s+)?ended|airdrop\s+(?:has\s+)?ended|already\s+ended|sudah\s+(?:berakhir|tutup|selesai)|distribution\s+completed)\b")
});
static INSTANT_SPAM_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(dana\s*kaget|shopee|shoope|voucher|slot\s+gacor|judol|togel|pinjol)\b")
});
static INSTANT_MONEY_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)(?:\b(?:instant|instan)\s*(?:reward|rewards|pay|payout|money|cash|usdt|usdc|usd|withdraw|wd|cair|bonus|profit|airdrop|\$\s*\d+|\d+\s*(?:\$|usd|usdt|usdc|rb|ribu|k|rp))|\$\s*\d+(?:[.,]\d+)?\s*(?:instant|instan|langsung\s*cair)|\b\d+(?:[.,]\d+)?\s*(?:usdt|usdc|usd|\$)\s*(?:instant|instan|langsung\s*(?:cair|wd|withdraw))|\b(?:langsung|auto)\s*(?:cair|wd|withdraw|masuk\s*(?:wallet|saldo|rek|binance|bybit|okx))|\b(?:get|earn|reward|bonus|dapat|free)\s+(?:instant|instan)\b)")
});
static FUNDING_AMT_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\$\s*(\d+(?:[.,]\d+)?)\s*(b|bn|billion|m|mn|million|k)\b|\b(\d+(?:[.,]\d+)?)\s*(b|bn|billion|m|mn|million|k)\s*(?:\$|usd|usdc|usdt)\b")
});
static FUNDING_LINE_KW_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(raised|funding|backed\s+by|seed\s+round|series\s+[a-d]|pre-?seed|strategic\s+round|investors?|vc)\b")
});
static FUNDING_SKIP_LINE_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(reward\s*pool|prize\s*pool|giveaway|raffle|pool\s*:|voucher|total\s+raised\s+by|unlike|compared?\s+to)\b")
});
static TIER1_VC_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(a16z|andreessen|paradigm|polychain|binance(\s+labs)?|yzi(\s+labs)?|coinbase(\s+ventures)?|sequoia|multicoin|dragonfly|pantera|framework(\s+ventures)?|jump(\s+crypto)?|animoca(\s+brands)?|okx(\s+ventures)?|bybit|electric\s+capital|variant|galaxy(\s+digital)?|hashed|delphi|hack\s+vc|spartan|bitkraft|founders\s+fund|ribbit|lightspeed|circle\s+ventures|consensys|wintermute|amber\s+group|shima|placeholder|maven\s*11|robot\s+ventures)\b")
});
static X_FOLLOW_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)(\d+(?:[.,]\d+)?\s*[kKmM])\s*\+?\s*(?:followers?|follow(?:ing)?\s+(?:on\s+)?(?:x|twitter))|(?:x|twitter)\s*(?:followers?|folls?)\s*[:=-]?\s*~?(\d+(?:[.,]\d+)?\s*[kKmM])")
});
static X_COUNT_SUFFIX_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)(\d[\d.,]*)\s*(k|m)\b"));
static X_COUNT_PLAIN_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"\b(\d[\d,]{3,})\b"));
static INVALID_SIGNAL_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)^(unknown|not\s+disclosed|undisclosed|none|n/a|tba|belum|tidak\s+ada|-|—|\?)\b")
});
static AIRDROP_INFO_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)\b(reward|points?|token|eligib|claim|register|task|quest|mint|testnet|mainnet|waitlist|whitelist|faucet|badge|airdrop|submit|invite|referral|xp)\b")
});
static NAME_PREFIX_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    compile_re(r"(?i)^(?:\[(?:new\s+airdrops?|new\s+testnet|new\s+whitelist|new\s+waitlist|update|whitelist|waitlist|airdrop|info|reminder|alert|giveaway)\]\s*|(?:new\s+)?(?:guaranteed\s+)?(?:airdrops?|whitelist|waitlist|early\s+access|testnet|mainnet|update|reminder|info|giveaway|claim|listing|snapshot|tge|alert|cek)\s*[:–—-]\s*|update\s+|reminder\s+|apply\s+for\s+)")
});
static NAME_SUFFIX_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)\s*[-–—|]\s*(?:new\s+)?airdrops?\s*$"));
static EVM_ADDR_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"^0x[0-9a-fA-F]{40}$"));
static SOL_ADDR_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$"));
static CHANNEL_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"^[A-Za-z0-9_]{4,64}$"));
static DATE_YMD_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"^\d{4}-\d{2}-\d{2}$"));
static GALXE_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)(?:galxe\.com|galaxy\.eco)/(?:quest/)?([A-Za-z0-9_-]+)"));
static ZEALY_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)(?:zealy\.io|crew3\.xyz)/c/([A-Za-z0-9_-]+)"));
static LAYER3_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)layer3\.xyz/([A-Za-z0-9_-]+)"));
static QUESTN_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| compile_re(r"(?i)questn\.com/([A-Za-z0-9_-]+)"));
static PAREN_RE: LazyLock<Option<Regex>> = LazyLock::new(|| compile_re(r"\(([^()]+)\)"));

fn re_is_match(re: &Option<Regex>, s: &str) -> bool {
    re.as_ref().map(|r| r.is_match(s)).unwrap_or(false)
}

/* ---------------- Crypto, Time & Query Helpers ---------------- */

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0xf) as usize] as char);
    }
    s
}

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex_encode(&hasher.finalize())
}

fn random_hex(nbytes: usize) -> String {
    let mut buf = vec![0u8; nbytes];
    let _ = getrandom::fill(&mut buf);
    hex_encode(&buf)
}

fn random_code6() -> String {
    let mut buf = [0u8; 4];
    let _ = getrandom::fill(&mut buf);
    let n = u32::from_le_bytes(buf) % 900_000 + 100_000;
    n.to_string()
}

fn now_iso_ms() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn wib_now() -> DateTime<Utc> {
    Utc::now() + ChronoDuration::hours(7)
}

fn today_wib() -> String {
    wib_now().format("%Y-%m-%d").to_string()
}

fn today_wib_date() -> NaiveDate {
    wib_now().date_naive()
}

/// Daily check-in/login tasks and generic "Daily task" entries reset every day (00:00 WIB).
/// Other tasks (whitelist, forms, one-off missions) stay done once they have been checked.
pub(crate) fn task_resets_daily(freq: &str, title: &str) -> bool {
    if freq != "daily" {
        return false;
    }
    let t = title.trim().to_lowercase();
    t == "daily task"
        || t == "daily tasks"
        || t.contains("login")
        || t.contains("log in")
        || t.contains("check-in")
        || t.contains("check in")
        || t.contains("checkin")
        || t.contains("sign in")
        || t.contains("signin")
        || t.contains("absen")
}

fn parse_utc_datetime(raw: &str) -> Option<DateTime<Utc>> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(dt.with_timezone(&Utc));
    }
    for fmt in [
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%dT%H:%M:%S",
    ] {
        if let Ok(n) = NaiveDateTime::parse_from_str(s, fmt) {
            return Some(n.and_utc());
        }
    }
    if let Some(prefix) = s.get(..10) {
        if let Ok(d) = NaiveDate::parse_from_str(prefix, "%Y-%m-%d") {
            return d.and_hms_opt(0, 0, 0).map(|n| n.and_utc());
        }
    }
    None
}

fn db_utc_to_wib_day(s: &str) -> String {
    if let Some(dt) = parse_utc_datetime(s) {
        return (dt + ChronoDuration::hours(7)).format("%Y-%m-%d").to_string();
    }
    s.trim().chars().take(10).collect()
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hi = (bytes[i + 1] as char).to_digit(16);
                let lo = (bytes[i + 2] as char).to_digit(16);
                if let (Some(h), Some(l)) = (hi, lo) {
                    out.push(((h << 4) | l) as u8);
                    i += 3;
                } else {
                    out.push(bytes[i]);
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == key {
            return Some(percent_decode(v));
        }
    }
    None
}

fn parse_id(seg: &str) -> Option<i64> {
    let trimmed = seg.trim();
    if trimmed.is_empty() || trimmed.len() > 20 {
        return None;
    }
    trimmed.parse::<i64>().ok().filter(|&n| n > 0)
}

fn parse_json_body(body: &[u8]) -> Value {
    if body.is_empty() {
        return Value::Object(serde_json::Map::new());
    }
    serde_json::from_slice(body).unwrap_or(Value::Null)
}

fn sanitize_text(raw: &str, max_len: usize) -> String {
    let s: String = raw
        .chars()
        .filter(|&c| !c.is_control() || c == '\n' || c == '\t')
        .take(max_len)
        .collect();
    s.trim().to_string()
}

fn is_valid_http_url(raw: &str) -> bool {
    let s = raw.trim();
    if s.is_empty() || s.len() > MAX_URL_LEN {
        return false;
    }
    if s.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return false;
    }
    let lower = s.to_ascii_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        r
    } else if let Some(r) = lower.strip_prefix("http://") {
        r
    } else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host_no_port = host.split(':').next().unwrap_or("");
    !host_no_port.is_empty() && host_no_port.contains('.') && !host_no_port.starts_with('.')
}

fn normalize_input_url(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() || s.len() > MAX_URL_LEN {
        return None;
    }
    let lower = s.to_ascii_lowercase();
    let with_proto = if lower.starts_with("http://") || lower.starts_with("https://") {
        s.to_string()
    } else if lower.contains("://") || lower.starts_with("javascript:") || lower.starts_with("data:") {
        return None;
    } else {
        format!("https://{s}")
    };
    if is_valid_http_url(&with_proto) {
        Some(with_proto)
    } else {
        None
    }
}

fn parse_device_label(headers: &HeaderMap) -> &'static str {
    let ua = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ua.contains("iphone") {
        "iPhone"
    } else if ua.contains("android") {
        "Android"
    } else if ua.contains("ipad") {
        "iPad"
    } else if ua.contains("windows") {
        "Windows PC"
    } else if ua.contains("macintosh") || ua.contains("mac os") {
        "Mac"
    } else if ua.contains("linux") {
        "Linux"
    } else {
        "Browser"
    }
}

fn strip_em_dash(s: &str) -> String {
    s.replace('—', "-")
}

/* ---------------- URL / Source / Brand Hygiene ---------------- */

fn split_url_parts(raw: &str) -> Option<(String, String, String)> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let lower = s.to_ascii_lowercase();
    let rest = if lower.strip_prefix("https://").is_some() {
        &s[8..]
    } else if lower.strip_prefix("http://").is_some() {
        &s[7..]
    } else if lower.contains("://") {
        return None;
    } else {
        s
    };
    if rest.is_empty() {
        return None;
    }
    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => match rest.find('?') {
            Some(idx) => (&rest[..idx], &rest[idx..]),
            None => (rest, ""),
        },
    };
    let host = authority
        .split('@')
        .next_back()
        .unwrap_or("")
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let host = host.trim_start_matches("www.").trim_end_matches('.').to_string();
    if host.is_empty() || !host.contains('.') {
        return None;
    }
    let (path, query) = match path_and_query.split('#').next().unwrap_or("").split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (
            path_and_query.split('#').next().unwrap_or("").to_string(),
            String::new(),
        ),
    };
    Some((host, path, query))
}

fn registrable_domain(host: &str) -> String {
    let h = host.to_ascii_lowercase();
    let h = h.trim_start_matches("www.").trim_end_matches('.');
    let parts: Vec<&str> = h.split('.').filter(|p| !p.is_empty()).collect();
    if parts.len() <= 2 {
        return h.to_string();
    }
    let last2 = format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]);
    let two_part = matches!(
        last2.as_str(),
        "co.uk"
            | "org.uk"
            | "com.au"
            | "co.id"
            | "web.id"
            | "or.id"
            | "com.br"
            | "co.jp"
            | "co.kr"
            | "com.sg"
    );
    if two_part && parts.len() >= 3 {
        format!("{}.{last2}", parts[parts.len() - 3])
    } else {
        last2
    }
}

fn is_paas_suffix(reg: &str) -> bool {
    matches!(
        reg,
        "surge.sh"
            | "vercel.app"
            | "netlify.app"
            | "pages.dev"
            | "github.io"
            | "web.app"
            | "firebaseapp.com"
            | "herokuapp.com"
            | "railway.app"
            | "fly.dev"
            | "onrender.com"
    )
}

fn is_shared_host_root(host: &str, reg: &str) -> bool {
    let check = |s: &str| {
        matches!(
            s,
            "galxe.com"
                | "galaxy.eco"
                | "zealy.io"
                | "crew3.xyz"
                | "layer3.xyz"
                | "questn.com"
                | "taskon.xyz"
                | "intract.io"
                | "carv.io"
                | "superboard.xyz"
                | "rally.fun"
                | "guild.xyz"
                | "opensea.io"
                | "docs.google.com"
                | "forms.gle"
                | "google.com"
                | "gate.com"
                | "bgw.live"
                | "github.com"
                | "gitlab.com"
                | "discord.com"
                | "discord.gg"
                | "x.com"
                | "twitter.com"
                | "t.me"
                | "telegram.me"
                | "telegram.dog"
                | "linktr.ee"
                | "medium.com"
                | "mirror.xyz"
                | "notion.site"
                | "gitbook.io"
                | "bit.ly"
                | "cutt.ly"
                | "t.co"
                | "youtube.com"
                | "youtu.be"
                | "binance.com"
                | "okx.com"
                | "bybit.com"
                | "play.google.com"
                | "apps.apple.com"
                | "coingecko.com"
                | "coinmarketcap.com"
                | "tghub.org"
        )
    };
    check(host) || check(reg) || is_paas_suffix(reg)
}

fn is_shared_host_url(raw: &str) -> bool {
    let Some((host, _, _)) = split_url_parts(raw) else {
        return false;
    };
    let reg = registrable_domain(&host);
    is_shared_host_root(&host, &reg)
}

fn is_tg_post_permalink(raw: &str) -> bool {
    let Some((host, path, _)) = split_url_parts(raw) else {
        return false;
    };
    if !matches!(host.as_str(), "t.me" | "telegram.me" | "telegram.dog") {
        return false;
    }
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segs.len() >= 2 && segs[0].eq_ignore_ascii_case("c") {
        return true;
    }
    if segs.len() >= 3
        && segs[0].eq_ignore_ascii_case("s")
        && segs[2].bytes().all(|b| b.is_ascii_digit())
    {
        return true;
    }
    segs.len() >= 2 && segs[1].bytes().all(|b| b.is_ascii_digit())
}

fn is_tg_bot_url(raw: &str) -> bool {
    let Some((host, path, query)) = split_url_parts(raw) else {
        return false;
    };
    if !matches!(host.as_str(), "t.me" | "telegram.me" | "telegram.dog") {
        return false;
    }
    let first = path
        .split('/')
        .find(|s| !s.is_empty())
        .unwrap_or("")
        .to_ascii_lowercase();
    if first.is_empty()
        || matches!(
            first.as_str(),
            "s" | "c" | "joinchat" | "proxy" | "share" | "addstickers" | "iv" | "addlist"
                | "myairdropfinderbot" | "botfather"
        )
    {
        return false;
    }
    first.ends_with("bot") || query_param(&query, "startapp").is_some()
}

fn is_weak_project_url(raw: &str) -> bool {
    let Some((host, path, _)) = split_url_parts(raw) else {
        return true;
    };
    if matches!(host.as_str(), "t.me" | "telegram.me" | "telegram.dog") {
        return !is_tg_bot_url(raw);
    }
    if matches!(
        host.as_str(),
        "discord.com"
            | "discord.gg"
            | "discordapp.com"
            | "x.com"
            | "twitter.com"
            | "web3.bgw.live"
            | "bgw.live"
            | "t.co"
            | "tghub.org"
            | "youtube.com"
            | "youtu.be"
    ) || host.ends_with(".tghub.org")
    {
        return true;
    }
    if matches!(host.as_str(), "gate.com" | "web3.gate.com")
        && path.to_ascii_lowercase().contains("/share/")
    {
        return true;
    }
    false
}

fn is_generic_host_name(raw: &str) -> bool {
    let mut norm = String::new();
    let mut prev_space = true;
    for c in raw.chars() {
        let lc = c.to_ascii_lowercase();
        if lc.is_ascii_alphanumeric() || lc == '|' {
            norm.push(lc);
            prev_space = false;
        } else if !prev_space {
            norm.push(' ');
            prev_space = true;
        }
    }
    let norm = norm.trim();
    if norm.is_empty() {
        return true;
    }
    matches!(
        norm,
        "github" | "gitlab" | "surge" | "vercel" | "netlify" | "pages" | "superboard" | "rally"
            | "galxe" | "galaxy" | "zealy" | "crew3" | "layer3" | "questn" | "taskon" | "intract"
            | "carv" | "guild" | "opensea" | "docs" | "google" | "forms" | "discord" | "telegram"
            | "twitter" | "x" | "t" | "linktr" | "medium" | "mirror" | "notion" | "gitbook"
            | "youtube" | "youtu" | "bit" | "cutt" | "gate" | "bgw" | "binance" | "okx" | "bybit"
            | "perp" | "airdrop asc" | "airdrop finder" | "bang pateng"
            | "bang pateng | airdrop" | "naxweb3" | "myairdropfinderbot" | "www" | "app" | "beta"
            | "alpha" | "testnet" | "mainnet" | "portal"
    )
}

fn is_utility_subdomain(label: &str) -> bool {
    matches!(
        label,
        "www" | "app" | "testnet" | "dev" | "devnet" | "portal" | "quest" | "quests"
            | "dashboard" | "docs" | "play" | "airdrop" | "earn" | "waitlist" | "whitelist"
            | "join" | "apply" | "train" | "checker" | "point" | "points" | "genesis" | "origin"
            | "interstellar" | "fanpass" | "fanszn" | "claim" | "trade" | "beta" | "alpha"
            | "early" | "web3" | "promo" | "os" | "mint" | "hub"
    )
}

fn is_action_host_label(label: &str) -> bool {
    matches!(
        label,
        "swap" | "exchange" | "farm" | "stake" | "bridge" | "vote" | "mint" | "launch"
    )
}

fn is_shared_platform_campaign_url(raw: &str) -> Option<String> {
    let (host, path, _) = split_url_parts(raw)?;
    let is_shared = ["typeform.com", "lovable.app"]
        .iter()
        .any(|sfx| host == *sfx || host.ends_with(&format!(".{sfx}")));
    if !is_shared {
        return None;
    }
    let p = path.trim_end_matches('/').to_ascii_lowercase();
    if !p.is_empty() && p != "/" {
        Some(format!("host:{host}{p}"))
    } else if host != "typeform.com" && host != "lovable.app" {
        Some(format!("host:{host}"))
    } else {
        Some(String::new())
    }
}

fn canonical_campaign_key(raw: &str) -> String {
    let Some((host, path, query)) = split_url_parts(raw) else {
        return String::new();
    };
    let reg = registrable_domain(&host);
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let lower: Vec<String> = segs.iter().map(|s| s.to_ascii_lowercase()).collect();
    let s0 = lower.first().map(String::as_str).unwrap_or("");
    let s1 = lower.get(1).map(String::as_str).unwrap_or("");
    let s2 = lower.get(2).map(String::as_str).unwrap_or("");

    // Form builders / landing-page hosts: the full path identifies the campaign.
    if matches!(
        reg.as_str(),
        "tally.so"
            | "typeform.com"
            | "lovable.app"
            | "jotform.com"
            | "framer.website"
            | "webflow.io"
            | "wixsite.com"
            | "substack.com"
    ) {
        let p = path.trim_end_matches('/').to_ascii_lowercase();
        if !p.is_empty() && p != "/" {
            return format!("form:{host}{p}");
        }
        return if host != reg {
            format!("host:{host}")
        } else {
            String::new()
        };
    }

    if matches!(host.as_str(), "t.me" | "telegram.me" | "telegram.dog") {
        return if is_tg_bot_url(raw) {
            format!("tgbot:{s0}")
        } else {
            String::new()
        };
    }

    if matches!(
        host.as_str(),
        "x.com" | "twitter.com" | "discord.com" | "discord.gg" | "discordapp.com"
            | "youtube.com" | "youtu.be" | "t.co" | "bgw.live" | "web3.bgw.live"
            | "bit.ly" | "cutt.ly"
    ) {
        return String::new();
    }

    match reg.as_str() {
        "galxe.com" | "galaxy.eco" => {
            if s0 == "quest" && !s2.is_empty() {
                return format!("galxe:{s1}/{s2}");
            }
            if s0 == "quest" && !s1.is_empty() {
                return format!("galxe:{s1}");
            }
            if !s0.is_empty() && !s1.is_empty() && s0 != "spaces" {
                return format!("galxe:{s0}/{s1}");
            }
            String::new()
        }
        "guild.xyz" => {
            if !s1.is_empty() {
                format!("guild:{s0}/{s1}")
            } else if !s0.is_empty() {
                format!("guild:{s0}")
            } else {
                String::new()
            }
        }
        "taskon.xyz" => {
            if s0 == "quest" && !s1.is_empty() {
                format!("taskon:{s1}")
            } else if s0 == "space" && !s1.is_empty() {
                format!("taskon:space/{s1}")
            } else {
                String::new()
            }
        }
        "superboard.xyz" => {
            if (s0 == "quests" || s0 == "quest") && !s1.is_empty() {
                format!("superboard:{s1}")
            } else {
                String::new()
            }
        }
        "zealy.io" | "crew3.xyz" => {
            if (s0 == "c" || s0 == "cw") && !s1.is_empty() {
                format!("zealy:{s1}")
            } else {
                String::new()
            }
        }
        "layer3.xyz" => {
            if !s0.is_empty() && !s1.is_empty() {
                format!("layer3:{s0}/{s1}")
            } else {
                String::new()
            }
        }
        "questn.com" | "intract.io" | "carv.io" | "rally.fun" | "github.com" | "gitlab.com" => {
            if !s0.is_empty() && !s1.is_empty() {
                let prefix = reg.split('.').next().unwrap_or("");
                format!("{prefix}:{s0}/{s1}")
            } else {
                String::new()
            }
        }
        "forms.gle" => {
            if !s0.is_empty() {
                format!("formsgle:{s0}")
            } else {
                String::new()
            }
        }
        "gate.com" => {
            if let Some(pos) = lower.iter().position(|x| x == "activity") {
                if let Some(seg) = lower.get(pos + 1) {
                    let qid = query_param(&query, "id")
                        .or_else(|| query_param(&query, "activity_id"))
                        .or_else(|| query_param(&query, "project_id"))
                        .unwrap_or_default()
                        .to_ascii_lowercase();
                    if matches!(seg.as_str(), "detail" | "details" | "index" | "list") {
                        return if !qid.is_empty() {
                            format!("gate:activity/{qid}")
                        } else {
                            String::new()
                        };
                    }
                    let slice = lower[pos + 1..lower.len().min(pos + 3)].join("/");
                    return if !qid.is_empty() {
                        format!("gate:{slice}/{qid}")
                    } else {
                        format!("gate:{slice}")
                    };
                }
            }
            String::new()
        }
        "opensea.io" => {
            if s0 == "collection" && !s1.is_empty() {
                format!("opensea:{s1}")
            } else {
                String::new()
            }
        }
        _ => {
            if host == "docs.google.com" {
                if let Some(pos) = lower.iter().position(|x| x == "d") {
                    let next = segs.get(pos + 1).copied().unwrap_or("");
                    let id = if next.eq_ignore_ascii_case("e") {
                        segs.get(pos + 2).copied().unwrap_or("")
                    } else {
                        next
                    };
                    if id.len() >= 10 {
                        return format!("gdocs:{}", id.to_ascii_lowercase());
                    }
                }
                return String::new();
            }
            if is_paas_suffix(&reg) {
                return if host != reg {
                    format!("host:{host}")
                } else {
                    String::new()
                };
            }
            if is_shared_host_root(&host, &reg) {
                return String::new();
            }
            format!("domain:{reg}")
        }
    }
}

fn extract_domain_stem(campaign_key: &str) -> String {
    let Some(host) = campaign_key.strip_prefix("domain:") else {
        return String::new();
    };
    if host.ends_with("typeform.com") || host.ends_with("lovable.app") {
        return String::new();
    }
    let stem = host.split('.').next().unwrap_or("");
    if stem.len() >= 4 {
        stem.to_string()
    } else {
        String::new()
    }
}

fn is_brand_stop_word(w: &str) -> bool {
    matches!(
        w,
        "new" | "update" | "updates" | "claim" | "free" | "freemint" | "mint" | "minting"
            | "airdrop" | "airdrops" | "guaranteed" | "whitelist" | "waitlist" | "allowlist"
            | "early" | "access" | "prelaunch" | "pre" | "launch" | "live" | "testnet" | "mainnet"
            | "devnet" | "reminder" | "check" | "checker" | "join" | "apply" | "collab" | "collabs"
            | "another" | "season" | "week" | "phase" | "epoch" | "day" | "daily" | "weekly"
            | "task" | "tasks" | "quest" | "quests" | "campaign" | "campaigns" | "event" | "events"
            | "reward" | "rewards" | "bonus" | "social" | "socials" | "galxe" | "zealy" | "layer3"
            | "taskon" | "superboard" | "guild" | "opensea" | "discord" | "telegram" | "twitter"
            | "the" | "and" | "for" | "get" | "how" | "now" | "all" | "on" | "in" | "of" | "to"
            | "x" | "official" | "chain" | "network" | "protocol" | "finance" | "project" | "game"
            | "token" | "coin" | "nft" | "nfts" | "wl" | "gtd" | "fcfs" | "bot" | "app" | "hub"
            | "portal" | "github" | "surge" | "vercel" | "netlify" | "bgw" | "gate"
    )
}

fn is_generic_word(w: &str) -> bool {
    is_brand_stop_word(w)
        || is_index_stop_token(w)
        || matches!(
            w,
            "airdropfind" | "airdropasc" | "bangpateng" | "pateng" | "naxweb3" | "blockchain"
                | "foundation" | "labs" | "lab" | "dao" | "crypto" | "exchange" | "quantum"
                | "retro" | "node" | "miner" | "mining" | "play" | "earn" | "connect" | "wallet"
                | "address" | "form" | "forms" | "register" | "signup" | "swap" | "bridge"
                | "stake" | "staking" | "trade" | "trading" | "studio" | "world" | "club" | "pad"
                | "group" | "channel" | "channels" | "finder" | "recap" | "summary" | "guide"
                | "detail" | "details" | "info" | "news" | "alert" | "source" | "code" | "invite"
                | "ref" | "referral" | "round" | "tier" | "rank" | "score" | "level" | "badge"
                | "role" | "roles" | "holder" | "holders" | "winner" | "winners" | "list"
                | "snapshot" | "tge" | "listing" | "presale" | "sale" | "launchpad" | "marketplace"
                | "market" | "collection" | "series" | "edition" | "special" | "limited" | "spot"
                | "spots" | "pack" | "packs" | "box" | "crate" | "card" | "cards" | "gift" | "gifts"
                | "story" | "complete" | "completed" | "instant" | "instan" | "submit" | "verify"
                | "verified" | "visit" | "follow" | "retweet" | "like" | "comment" | "reply"
                | "vote" | "share" | "enter" | "participate" | "today" | "tomorrow" | "done"
                | "click" | "copy" | "paste" | "send" | "make" | "take" | "give" | "find" | "start"
                | "stop" | "keep" | "wait" | "read" | "more" | "best" | "easy" | "fast" | "good"
                | "great" | "mini" | "mega" | "super" | "ultra" | "next" | "last" | "final"
                | "chance" | "redeem" | "now" | "btc" | "eth" | "sol" | "sui" | "evm" | "ton"
                | "defi" | "dex" | "web3" | "alpha" | "beta" | "eco" | "ecosystem" | "base"
                | "identity" | "public" | "giveaway" | "account" | "profile" | "human" | "passport"
                | "privacy" | "private" | "global" | "digital" | "agent" | "agents" | "capital"
                | "venture" | "ventures" | "holdings" | "media" | "games" | "gaming" | "arena"
                | "sports" | "music" | "video" | "voice" | "cloud" | "server" | "layer" | "router"
                | "oracle" | "yield" | "lending" | "borrow" | "credit" | "margin" | "perps"
                | "futures" | "options" | "index" | "tribe" | "squad" | "order" | "verse"
                | "realm" | "oasis" | "forge" | "craft" | "build" | "stack" | "block" | "pulse"
                | "spark" | "flash" | "boost" | "power" | "force" | "core" | "edge" | "mesh"
                | "flow" | "wave" | "rise" | "peak" | "apex" | "prime" | "omega" | "delta"
                | "sigma" | "hyper" | "meta" | "omni" | "nova" | "aura" | "echo" | "flux" | "void"
                | "zero" | "hero" | "king" | "lord" | "lords" | "soul" | "mind" | "life" | "time"
                | "zone" | "grid" | "data" | "tech" | "corp" | "fund" | "bank" | "gold" | "loot"
                | "real" | "true" | "pure" | "rare" | "safe" | "sync" | "host" | "port" | "mail"
                | "chat" | "talk" | "feed" | "post" | "user" | "users" | "auto" | "solo" | "dual"
                | "mono" | "poly" | "multi" | "result" | "results"
        )
}

fn is_index_stop_token(tok: &str) -> bool {
    matches!(
        tok,
        "www" | "http" | "https" | "com" | "xyz" | "org" | "net" | "app" | "web" | "airdrop"
            | "new" | "the" | "and" | "for" | "you" | "your" | "with" | "that" | "this" | "from"
            | "are" | "was" | "have" | "all" | "here" | "now" | "more" | "get" | "win" | "end"
            | "day" | "days" | "live" | "open" | "link" | "join" | "free" | "claim" | "task"
            | "tasks" | "quest" | "quests" | "info" | "update" | "updates" | "bot" | "tge"
            | "status" | "done" | "complete" | "completed" | "source" | "check" | "verify"
            | "submit" | "register" | "mainnet" | "testnet" | "waitlist" | "whitelist"
            | "reward" | "rewards" | "token" | "tokens" | "point" | "points" | "wallet"
            | "network" | "protocol" | "finance" | "exchange" | "chain" | "crypto" | "galxe"
            | "guild" | "twitter" | "discord" | "telegram" | "daily" | "beta" | "alpha"
            | "early" | "access" | "portal"
    )
}

fn brand_norm_key(raw: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    for tok in raw.split(|c: char| !c.is_ascii_alphanumeric()) {
        if tok.is_empty() {
            continue;
        }
        let lt = tok.to_ascii_lowercase();
        if lt.len() >= 2 && !is_brand_stop_word(&lt) {
            parts.push(lt);
        }
        if parts.len() >= 3 {
            break;
        }
    }
    parts.join(" ")
}

fn norm_alpha_key(s: &str) -> String {
    s.to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

fn capitalize(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

fn name_from_url(url: &str) -> String {
    let Some((host, path, _)) = split_url_parts(url) else {
        return String::new();
    };
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if matches!(host.as_str(), "galxe.com" | "galaxy.eco") {
        let h = if segs.first().map(|s| s.eq_ignore_ascii_case("quest")).unwrap_or(false) {
            segs.get(1).copied()
        } else {
            segs.first().copied()
        };
        if let Some(v) = h {
            return capitalize(v);
        }
    }
    if matches!(host.as_str(), "zealy.io" | "crew3.xyz") {
        if segs.first().map(|s| s.eq_ignore_ascii_case("c")).unwrap_or(false) {
            if let Some(v) = segs.get(1) {
                return capitalize(v);
            }
        }
    }
    if is_tg_bot_url(url) {
        if let Some(b) = segs.first() {
            return capitalize(b.trim_end_matches("bot").trim_end_matches("Bot"));
        }
    }
    if is_shared_host_url(url) && !is_paas_suffix(&registrable_domain(&host)) {
        return String::new();
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() >= 2 {
        let first = labels[0].to_ascii_lowercase();
        let chosen = if is_utility_subdomain(&first) && labels.len() > 2 {
            labels[1]
        } else {
            labels[0]
        };
        return capitalize(chosen);
    }
    String::new()
}

fn clean_opportunity_name(name: &str, title: &str, url: &str) -> String {
    let try_clean = |raw: &str| -> String {
        let mut s = raw.trim().to_string();
        if let Some(re) = NAME_PREFIX_RE.as_ref() {
            s = re.replace(&s, "").trim().to_string();
        }
        if let Some(re) = NAME_SUFFIX_RE.as_ref() {
            s = re.replace(&s, "").trim().to_string();
        }
        if let Some(re) = URL_RE.as_ref() {
            s = re.replace_all(&s, "").trim().to_string();
        }
        s = s
            .trim_matches(|c: char| "|-–—:•·[]()\"'`".contains(c))
            .trim()
            .to_string();
        s = s.split_whitespace().collect::<Vec<_>>().join(" ");
        if s.chars().count() > 56 {
            s.chars().take(56).collect::<String>().trim().to_string()
        } else {
            s
        }
    };

    let c_name = try_clean(name);
    if !c_name.is_empty() && !is_generic_host_name(&c_name) && c_name.len() >= 2 {
        return c_name;
    }
    if !url.is_empty() {
        let u_name = name_from_url(url);
        if !u_name.is_empty() && !is_generic_host_name(&u_name) {
            return u_name;
        }
    }
    let c_title = try_clean(title);
    if !c_title.is_empty() && !is_generic_host_name(&c_title) {
        return c_title;
    }
    if !c_name.is_empty() {
        c_name
    } else {
        title.chars().take(48).collect()
    }
}

fn extract_urls_from_text(text: &str) -> Vec<String> {
    let Some(re) = URL_RE.as_ref() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for m in re.find_iter(text) {
        let cleaned = m
            .as_str()
            .trim_end_matches(|c: char| "),.;:!?]}>".contains(c))
            .trim();
        if !is_valid_http_url(cleaned) {
            continue;
        }
        if seen.insert(cleaned.to_ascii_lowercase()) {
            out.push(cleaned.to_string());
        }
    }
    out
}

fn resolve_best_opportunity_url(urls: &[&str], bodies: &[&str]) -> String {
    let mut candidates: Vec<String> = Vec::new();
    for &u in urls {
        let s = u.trim();
        if is_valid_http_url(s) {
            candidates.push(s.to_string());
        }
    }
    for &b in bodies {
        candidates.extend(extract_urls_from_text(b));
    }

    let mut best_weak = String::new();
    let mut best_shared = String::new();
    for c in candidates {
        if is_tg_post_permalink(&c) || re_is_match(&MOBILE_RE, &c) {
            continue;
        }
        if !is_weak_project_url(&c) && !is_shared_host_url(&c) {
            return c;
        }
        if !is_weak_project_url(&c) && best_shared.is_empty() {
            best_shared = c;
        } else if best_weak.is_empty() && !is_tg_post_permalink(&c) {
            let lower = c.to_ascii_lowercase();
            if !lower.contains("t.me/") || is_tg_bot_url(&c) {
                best_weak = c;
            }
        }
    }
    if !best_shared.is_empty() {
        best_shared
    } else {
        best_weak
    }
}

fn normalize_tg_username(raw: &str) -> String {
    let mut s = raw.trim().to_ascii_lowercase();
    if let Some(r) = s.strip_prefix("tg:") {
        s = r.trim().to_string();
    }
    for prefix in [
        "https://t.me/s/",
        "http://t.me/s/",
        "https://t.me/",
        "http://t.me/",
        "https://telegram.me/s/",
        "https://telegram.me/",
    ] {
        if let Some(r) = s.strip_prefix(prefix) {
            s = r.to_string();
            break;
        }
    }
    s = s.trim_start_matches('@').to_string();
    s.split(['/', '?', '#']).next().unwrap_or("").trim().to_string()
}

fn normalize_fancy_text(s: &str) -> String {
    let mut out = String::new();
    let mut prev_sp = true;
    for c in s.chars() {
        // Map common mathematical bold/sans-serif Unicode letters used in TG titles
        let mapped = match c as u32 {
            0x1D5D4..=0x1D5ED => char::from_u32(c as u32 - 0x1D5D4 + 'a' as u32).unwrap_or(' '),
            0x1D5EE..=0x1D607 => char::from_u32(c as u32 - 0x1D5EE + 'a' as u32).unwrap_or(' '),
            0x1D400..=0x1D419 => char::from_u32(c as u32 - 0x1D400 + 'a' as u32).unwrap_or(' '),
            0x1D41A..=0x1D433 => char::from_u32(c as u32 - 0x1D41A + 'a' as u32).unwrap_or(' '),
            _ => c.to_ascii_lowercase(),
        };
        if mapped.is_ascii_alphanumeric() || mapped == '|' || mapped == '_' || mapped == '-' {
            out.push(mapped);
            prev_sp = false;
        } else if !prev_sp {
            out.push(' ');
            prev_sp = true;
        }
    }
    out.trim().to_string()
}

fn is_allowed_chat(chat: &str) -> bool {
    let u = normalize_tg_username(chat);
    ALLOWED_GROUPS.contains(&u.as_str())
}

fn is_allowed_tg_source(source: &str) -> bool {
    let s = source.trim();
    if s.is_empty() {
        return false;
    }
    if is_allowed_chat(s) {
        return true;
    }
    let stripped = s
        .strip_prefix("tg:")
        .or_else(|| s.strip_prefix("TG:"))
        .unwrap_or(s)
        .trim();
    if is_allowed_chat(stripped) {
        return true;
    }
    let norm = normalize_fancy_text(stripped);
    matches!(
        norm.as_str(),
        "airdrop finder" | "bang pateng | airdrop" | "bang pateng airdrop" | "airdrop asc"
    )
}

fn group_label(chat_or_source: &str) -> String {
    match normalize_tg_username(chat_or_source).as_str() {
        "airdropfind" => return "Airdrop Finder".to_string(),
        "airdropasc" => return "AIRDROP ASC".to_string(),
        "bangpateng_airdrop" => return "BANG PATENG | AIRDROP".to_string(),
        _ => {}
    }
    let stripped = chat_or_source
        .trim()
        .strip_prefix("tg:")
        .or_else(|| chat_or_source.trim().strip_prefix("TG:"))
        .unwrap_or(chat_or_source)
        .trim();
    let norm = normalize_fancy_text(stripped);
    match norm.as_str() {
        "airdrop finder" => "Airdrop Finder".to_string(),
        "bang pateng | airdrop" | "bang pateng airdrop" => "BANG PATENG | AIRDROP".to_string(),
        "airdrop asc" => "AIRDROP ASC".to_string(),
        _ => {
            if stripped.is_empty() {
                "Telegram".to_string()
            } else {
                stripped.to_string()
            }
        }
    }
}

fn is_recap_or_digest(text: &str) -> bool {
    let s = text.trim();
    if s.is_empty() {
        return false;
    }
    re_is_match(&RECAP_RE, s) || re_is_match(&MULTI_DIGEST_RE, s)
}

fn is_closed_or_no_airdrop(text: &str) -> bool {
    re_is_match(&CLOSED_NO_AIRDROP_RE, text)
}

fn detect_instant_money(text: &str) -> bool {
    let s = text.trim();
    if s.is_empty() || re_is_match(&INSTANT_SPAM_RE, s) {
        return false;
    }
    re_is_match(&INSTANT_MONEY_RE, s)
}

fn classify_url_hint(url: &str) -> &'static str {
    let s = url.to_ascii_lowercase();
    if s.contains("t.me/") && is_tg_bot_url(url) {
        "bot"
    } else if s.contains("galxe.com")
        || s.contains("galaxy.eco")
        || s.contains("zealy.io")
        || s.contains("layer3.xyz")
        || s.contains("questn.com")
        || s.contains("taskon.xyz")
        || s.contains("intract.io")
        || s.contains("superboard.xyz")
    {
        "quest"
    } else if s.contains("opensea.io") || s.contains("/mint") || s.contains("freemint") {
        "nft"
    } else if s.contains("waitlist") || s.contains("whitelist") || s.contains("forms.gle") || s.contains("docs.google.com/forms") {
        "waitlist"
    } else if s.contains("testnet") || s.contains("sepolia") || s.contains("faucet") || s.contains("devnet") {
        "testnet"
    } else if s.contains("mainnet") || s.contains("swap.") || s.contains("bridge.") || s.contains("stake.") {
        "mainnet"
    } else {
        "testnet"
    }
}

fn classify_opportunity(url: &str, text: &str, llm_type: Option<&str>) -> String {
    let s = text.to_ascii_lowercase();
    if is_tg_bot_url(url) || s.contains("mini app") || s.contains("mini-app") || s.contains("tap to earn") {
        return "bot".to_string();
    }
    if s.contains("node") || s.contains("validator") || s.contains("depin") {
        return "node".to_string();
    }
    if s.contains("freemint") || s.contains("free mint") || s.contains("nft mint") || s.contains("opensea.io") {
        return "nft".to_string();
    }
    if s.contains("waitlist") || s.contains("whitelist") || s.contains("early access") || s.contains("allowlist") {
        return "waitlist".to_string();
    }
    if s.contains("galxe") || s.contains("zealy") || s.contains("layer3") || s.contains("taskon") || s.contains("intract") || s.contains("superboard") {
        return "quest".to_string();
    }
    if s.contains("retroactive") || s.contains("retro ") {
        return "retro".to_string();
    }
    if s.contains("testnet") || s.contains("faucet") || s.contains("sepolia") {
        return "testnet".to_string();
    }
    if s.contains("mainnet") {
        return "mainnet".to_string();
    }
    if let Some(lt) = llm_type {
        let lt = lt.trim().to_ascii_lowercase();
        if matches!(
            lt.as_str(),
            "testnet" | "mainnet" | "retro" | "quest" | "nft" | "waitlist" | "node" | "social" | "bot" | "other"
        ) && lt != "other"
        {
            return lt;
        }
    }
    if s.contains("follow") && (s.contains("retweet") || s.contains("like")) {
        return "social".to_string();
    }
    if !url.is_empty() {
        return classify_url_hint(url).to_string();
    }
    "other".to_string()
}

struct ParsedLink {
    url: String,
    platform: &'static str,
    name: String,
    category: &'static str,
}

fn parse_link(raw_url: &str) -> ParsedLink {
    let url = normalize_input_url(raw_url).unwrap_or_else(|| raw_url.trim().to_string());
    let patterns: [(&Option<Regex>, &'static str); 4] = [
        (&GALXE_RE, "galxe"),
        (&ZEALY_RE, "zealy"),
        (&LAYER3_RE, "layer3"),
        (&QUESTN_RE, "questn"),
    ];
    for (re_opt, plat) in patterns {
        if let Some(re) = re_opt.as_ref() {
            if let Some(caps) = re.captures(&url) {
                let handle = caps
                    .get(1)
                    .map(|m| m.as_str().to_string())
                    .unwrap_or_else(|| "Unnamed quest".to_string());
                return ParsedLink {
                    url,
                    platform: plat,
                    name: handle,
                    category: "quest",
                };
            }
        }
    }
    let Some((host, _, _)) = split_url_parts(&url) else {
        return ParsedLink {
            url: url.clone(),
            platform: "direct",
            name: url.chars().take(60).collect(),
            category: "other",
        };
    };
    let labels: Vec<&str> = host.split('.').collect();
    let root = labels.first().copied().unwrap_or("Project");
    let clean_root = if is_utility_subdomain(&root.to_ascii_lowercase()) && labels.len() > 2 {
        labels[1]
    } else {
        root
    };
    let category = classify_url_hint(&url);
    ParsedLink {
        url,
        platform: if category == "testnet" { "testnet" } else { "direct" },
        name: capitalize(clean_root),
        category,
    }
}

fn eco_name_from_url(raw_url: &str, parent_name: &str) -> String {
    let parsed = parse_link(raw_url);
    if parsed.platform != "direct" && parsed.platform != "testnet" {
        return parsed.name;
    }
    let Some((host, _, _)) = split_url_parts(&parsed.url) else {
        return parsed.name;
    };
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return parsed.name;
    }
    let tokens: Vec<String> = parent_name
        .to_ascii_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    let full = tokens.join("");
    let strip_parent = |label: &str| -> Option<String> {
        let segs: Vec<&str> = label
            .split(['-', '_', ' '])
            .filter(|s| !s.is_empty())
            .collect();
        let kept: Vec<&str> = segs
            .iter()
            .copied()
            .filter(|s| {
                let l: String = s
                    .to_ascii_lowercase()
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect();
                !tokens.contains(&l) && l != full
            })
            .collect();
        if kept.is_empty() {
            None
        } else {
            Some(kept.join("-"))
        }
    };
    let mut fallback: Option<String> = None;
    for label in &labels[..labels.len() - 1] {
        let ll = label.to_ascii_lowercase();
        if is_utility_subdomain(&ll) {
            continue;
        }
        let Some(stripped) = strip_parent(&ll) else {
            continue;
        };
        if fallback.is_none() && !is_action_host_label(&stripped) {
            fallback = Some(stripped.clone());
        }
        if is_action_host_label(&stripped) {
            continue;
        }
        return capitalize(&stripped);
    }
    if let Some(fb) = fallback {
        return capitalize(&fb);
    }
    if let Some(cleaned) = strip_parent(&parsed.name.to_ascii_lowercase()) {
        return capitalize(&cleaned);
    }
    parsed.name
}

fn classify_news(text: &str) -> (&'static str, i32) {
    let s = text.to_ascii_lowercase();
    if s.contains("tge") || s.contains("token generation") {
        ("tge", 1)
    } else if s.contains("snapshot") {
        ("snapshot", 1)
    } else if s.contains("listing")
        || s.contains("listed on")
        || s.contains("binance alpha")
        || s.contains("bybit")
        || s.contains("okx")
        || s.contains("kucoin")
        || s.contains("gate.io")
        || s.contains("bitget")
    {
        ("listing", 1)
    } else if s.contains("claim")
        || s.contains("checker")
        || s.contains("eligib")
        || s.contains("allocation")
        || s.contains("alokasi")
    {
        ("claim", 1)
    } else if s.contains("deadline")
        || s.contains("last day")
        || s.contains("ends today")
        || s.contains("ends tomorrow")
        || s.contains("hari terakhir")
        || s.contains("tutup")
    {
        ("deadline", 1)
    } else if s.contains("mainnet") {
        ("mainnet", 1)
    } else if s.contains("raised")
        || s.contains("funding")
        || s.contains("seed round")
        || s.contains("series a")
        || s.contains("series b")
        || s.contains("backed by")
    {
        ("funding", 0)
    } else if s.contains("tokenomics") || s.contains("vesting") || s.contains("total supply") {
        ("tokenomics", 0)
    } else if s.contains("waitlist") || s.contains("whitelist") || s.contains("early access") {
        ("waitlist", 0)
    } else if s.contains("testnet") || s.contains("faucet") || s.contains("devnet") {
        ("testnet", 0)
    } else {
        ("other", 0)
    }
}

fn extract_headline(text: &str) -> String {
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let first_meaningful = lines
        .iter()
        .copied()
        .find(|l| {
            let no_url = match URL_RE.as_ref() {
                Some(re) => re.replace_all(l, "").to_string(),
                None => (*l).to_string(),
            };
            no_url.chars().filter(|c| c.is_alphanumeric()).count() >= 3
        })
        .or_else(|| lines.first().copied())
        .unwrap_or("Info Telegram");
    let cleaned = match URL_RE.as_ref() {
        Some(re) => re
            .replace_all(first_meaningful, "")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
        None => first_meaningful.to_string(),
    };
    let base = if cleaned.is_empty() {
        first_meaningful
    } else {
        cleaned.as_str()
    };
    if base.chars().count() > 140 {
        let mut s: String = base.chars().take(137).collect();
        if let Some(pos) = s.rfind(' ') {
            if pos > 100 {
                s.truncate(pos);
            }
        }
        s.push('…');
        s
    } else {
        base.to_string()
    }
}

fn extract_topic_name(headline: &str, action_url: &str) -> Option<String> {
    let mut stripped = headline.trim().to_string();
    if let Some(re) = NAME_PREFIX_RE.as_ref() {
        stripped = re.replace(&stripped, "").trim().to_string();
    }
    if let Some(re) = NAME_SUFFIX_RE.as_ref() {
        stripped = re.replace(&stripped, "").trim().to_string();
    }
    let cand = clean_opportunity_name(&stripped, headline, action_url);
    if cand.len() >= 2
        && cand.len() <= 36
        && !is_generic_host_name(&cand)
        && cand.split_whitespace().count() <= 4
    {
        return Some(cand);
    }
    if !action_url.is_empty() {
        let from_url = name_from_url(action_url);
        if from_url.len() >= 2 && from_url.len() <= 28 && !is_generic_host_name(&from_url) {
            return Some(from_url);
        }
    }
    None
}

/* ---------------- Signal Parsers & Composite Tier Engine ---------------- */

fn clean_signal_text(raw: &str) -> String {
    let s = raw.trim();
    if s.is_empty() || re_is_match(&INVALID_SIGNAL_RE, s) {
        return String::new();
    }
    s.to_string()
}

fn parse_funding_m(raw: &str) -> f64 {
    let s = clean_signal_text(raw);
    if s.is_empty() {
        return 0.0;
    }
    let Some(re) = FUNDING_AMT_RE.as_ref() else {
        return 0.0;
    };
    let Some(caps) = re.captures(&s) else {
        return 0.0;
    };
    let (num_s, unit_s) = match (caps.get(1), caps.get(2)) {
        (Some(n), Some(u)) => (n.as_str(), u.as_str()),
        _ => match (caps.get(3), caps.get(4)) {
            (Some(n), Some(u)) => (n.as_str(), u.as_str()),
            _ => return 0.0,
        },
    };
    let num: f64 = num_s.replace(',', "").parse().unwrap_or(0.0);
    if num <= 0.0 || !num.is_finite() {
        return 0.0;
    }
    let u = unit_s.to_ascii_lowercase();
    if u.starts_with('b') {
        num * 1000.0
    } else if u.starts_with('m') {
        num
    } else if u == "k" {
        num / 1000.0
    } else {
        0.0
    }
}

fn has_tier1_backer(raw: &str) -> bool {
    let s = clean_signal_text(raw);
    !s.is_empty() && re_is_match(&TIER1_VC_RE, &s)
}

fn parse_x_followers(raw: &str) -> i64 {
    let s = clean_signal_text(raw);
    if s.is_empty() {
        return 0;
    }
    if let Some(re) = X_COUNT_SUFFIX_RE.as_ref() {
        if let Some(c) = re.captures(&s) {
            let n: f64 = c
                .get(1)
                .map(|m| m.as_str().replace(',', ""))
                .unwrap_or_default()
                .parse()
                .unwrap_or(0.0);
            let unit = c
                .get(2)
                .map(|m| m.as_str().to_ascii_lowercase())
                .unwrap_or_default();
            if n > 0.0 && n.is_finite() {
                return if unit == "m" {
                    (n * 1_000_000.0).round() as i64
                } else {
                    (n * 1000.0).round() as i64
                };
            }
        }
    }
    if let Some(re) = X_COUNT_PLAIN_RE.as_ref() {
        if let Some(c) = re.captures(&s) {
            if let Some(m) = c.get(1) {
                if let Ok(n) = m.as_str().replace(',', "").parse::<i64>() {
                    return n;
                }
            }
        }
    }
    0
}

fn extract_funding_from_texts(texts: &[&str]) -> String {
    let mut best_label = String::new();
    let mut best_amt = 0.0f64;
    for &raw in texts {
        if raw.is_empty() || is_recap_or_digest(raw) {
            continue;
        }
        for line in raw.lines() {
            if re_is_match(&FUNDING_SKIP_LINE_RE, line) || !re_is_match(&FUNDING_LINE_KW_RE, line) {
                continue;
            }
            let vcs: Vec<String> = match TIER1_VC_RE.as_ref() {
                Some(re) => {
                    let mut uniq = Vec::new();
                    for m in re.find_iter(line) {
                        let v = m.as_str().trim().to_string();
                        if !uniq.iter().any(|x: &String| x.eq_ignore_ascii_case(&v)) {
                            uniq.push(v);
                        }
                        if uniq.len() >= 2 {
                            break;
                        }
                    }
                    uniq
                }
                None => Vec::new(),
            };
            if let Some(re) = FUNDING_AMT_RE.as_ref() {
                if let Some(m) = re.find(line) {
                    let clean_amt = m.as_str().trim().trim_start_matches('~').trim();
                    let amt_m = parse_funding_m(clean_amt);
                    let label = if !vcs.is_empty() {
                        format!("{clean_amt} ({})", vcs.join(", "))
                    } else {
                        clean_amt.to_string()
                    };
                    if amt_m > best_amt || (best_label.is_empty() && !label.is_empty()) {
                        best_amt = amt_m;
                        best_label = label;
                    }
                    continue;
                }
            }
            if !vcs.is_empty() && best_label.is_empty() {
                best_label = format!("Backed by {}", vcs.join(", "));
            }
        }
    }
    best_label
}

fn extract_x_from_texts(texts: &[&str]) -> String {
    let Some(re) = X_FOLLOW_RE.as_ref() else {
        return String::new();
    };
    let mut best_count = 0i64;
    let mut best_label = String::new();
    for &raw in texts {
        if raw.is_empty() {
            continue;
        }
        if let Some(caps) = re.captures(raw) {
            let label = caps
                .get(1)
                .or_else(|| caps.get(2))
                .map(|m| m.as_str().replace(' ', ""))
                .unwrap_or_default();
            let count = parse_x_followers(&label);
            if count > best_count {
                best_count = count;
                best_label = label;
            }
        }
    }
    best_label
}

fn format_compact(n: i64) -> String {
    if n >= 1_000_000 {
        let v = format!("{:.1}", n as f64 / 1_000_000.0);
        format!("{}M", v.trim_end_matches(".0"))
    } else if n >= 1_000 {
        let v = format!("{:.1}", n as f64 / 1_000.0);
        format!("{}k", v.trim_end_matches(".0"))
    } else {
        n.to_string()
    }
}

#[derive(Clone, Default)]
struct TgGroupHit {
    group: String,
    link: String,
    msgs: i64,
    replies: i64,
    reactions: i64,
    first_date: String,
}

#[derive(Clone, Default)]
struct Tg3GroupStats {
    groups: Vec<TgGroupHit>,
    groups_count: usize,
    total_msgs: i64,
    total_replies: i64,
    total_reactions: i64,
    detected_funding: String,
    detected_x: String,
}

struct CompositeTierResult {
    tier: &'static str,
    reason: String,
    funding: String,
    x_followers: String,
}

fn compute_composite_tier(
    funding_in: &str,
    tokenomics_in: &str,
    x_in: &str,
    has_clear_airdrop: bool,
    has_instant_money: bool,
    tg: &Tg3GroupStats,
    category: &str,
    llm_tier: &str,
) -> CompositeTierResult {
    let funding = {
        let c = clean_signal_text(funding_in);
        if c.is_empty() {
            tg.detected_funding.clone()
        } else {
            c
        }
    };
    let tokenomics = clean_signal_text(tokenomics_in);
    let x_followers = {
        let c = clean_signal_text(x_in);
        if c.is_empty() {
            tg.detected_x.clone()
        } else {
            c
        }
    };
    let is_nft = category.eq_ignore_ascii_case("nft");

    let funding_m = parse_funding_m(&funding);
    let tier1_vc = has_tier1_backer(&funding);
    let f_lower = funding.to_ascii_lowercase();
    let has_clear_funding = !funding.is_empty()
        && (funding_m >= 0.5
            || tier1_vc
            || f_lower.contains('$')
            || f_lower.contains("backed")
            || f_lower.contains("labs")
            || f_lower.contains("ventures")
            || f_lower.contains("capital")
            || f_lower.contains("seed")
            || f_lower.contains("series"));

    let funding_score = if funding_m >= 15.0 || (funding_m >= 5.0 && tier1_vc) {
        40
    } else if funding_m >= 3.0 || tier1_vc {
        32
    } else if has_clear_funding {
        24
    } else if !tokenomics.is_empty() {
        10
    } else {
        0
    };

    let x_count = parse_x_followers(&x_followers);
    let is_x_rame = x_count >= 40_000;
    let x_score = if x_count >= 100_000 {
        30
    } else if x_count >= 40_000 {
        24
    } else if x_count >= 15_000 {
        16
    } else if x_count >= 5_000 {
        8
    } else {
        0
    };

    let groups_count = tg.groups_count;
    let total_replies = tg.total_replies;
    let total_reactions = tg.total_reactions;
    let total_msgs = tg.total_msgs;
    let is_komentar_banyak = total_replies >= 120 || (groups_count >= 2 && total_replies >= 60);

    let tg_score = if total_replies >= 400
        || (groups_count >= 3 && total_replies >= 180)
        || (groups_count >= 2 && total_replies >= 220)
    {
        40
    } else if total_replies >= 180 || (groups_count >= 2 && total_replies >= 90) {
        32
    } else if total_replies >= 70 || (groups_count >= 2 && total_replies >= 35) {
        24
    } else if total_replies >= 25 || total_msgs >= 3 || groups_count >= 2 {
        16
    } else if total_msgs >= 1 && (total_replies >= 8 || total_reactions >= 20) {
        9
    } else if total_msgs >= 1 {
        4
    } else {
        0
    };

    let score = (funding_score + x_score + tg_score + if has_clear_airdrop { 8 } else { 0 }).min(100);

    let all_three = has_clear_funding && is_x_rame && is_komentar_banyak;
    let strong_fund_buzz =
        has_clear_funding && (funding_m >= 5.0 || tier1_vc) && (total_replies >= 60 || groups_count >= 2);
    let fund_high_buzz = has_clear_funding && groups_count >= 2 && total_replies >= 120;
    let fund_big_x =
        has_clear_funding && x_count >= 50_000 && (total_replies >= 25 || total_msgs >= 2);
    let viral_clear = has_clear_airdrop
        && ((groups_count >= 2 && total_replies >= 150)
            || total_replies >= 300
            || (groups_count >= 3 && total_replies >= 90));
    let viral_3g = (groups_count >= 3 && total_replies >= 600)
        || (total_replies >= 1200 && total_reactions >= 600);

    let mut tier: &'static str = if has_instant_money
        || all_three
        || strong_fund_buzz
        || fund_high_buzz
        || fund_big_x
        || viral_clear
        || viral_3g
        || score >= 70
    {
        "S"
    } else if score >= 34
        || (has_clear_funding && (total_replies >= 15 || groups_count >= 2))
        || (has_clear_airdrop && (total_replies >= 60 || (groups_count >= 2 && total_replies >= 30)))
        || total_replies >= 150
        || (x_count >= 50_000 && total_msgs >= 1)
    {
        "A"
    } else if score >= 14
        || total_msgs >= 2
        || total_replies >= 20
        || has_clear_funding
        || x_count >= 10_000
    {
        "B"
    } else {
        "C"
    };

    if is_nft && !has_instant_money && !has_clear_funding && !is_x_rame && total_replies < 300 {
        if tier == "S" {
            tier = "A";
        }
        if tier == "A" && total_replies < 120 && x_count < 20_000 {
            tier = "B";
        }
    }
    if llm_tier == "S" && tier == "B" && (has_clear_funding || is_x_rame || total_replies >= 60) {
        tier = "A";
    }

    let mut parts: Vec<String> = Vec::new();
    if has_instant_money {
        parts.push("⚡ Instant money".to_string());
    }
    if !funding.is_empty() {
        let sf = if funding.chars().count() > 28 {
            let t: String = funding.chars().take(26).collect();
            format!("{}…", t.trim())
        } else {
            strip_em_dash(&funding)
        };
        parts.push(format!("Funding {sf}"));
    }
    if !x_followers.is_empty() {
        parts.push(format!("X {x_followers}"));
    }
    if groups_count > 0 {
        let rep_part = if total_replies > 0 {
            format!("{} komentar", format_compact(total_replies))
        } else {
            format!("{total_msgs} post")
        };
        let rea_part = if total_reactions >= 50 {
            format!(", {} reaksi", format_compact(total_reactions))
        } else {
            String::new()
        };
        parts.push(format!("{groups_count} grup ({rep_part}{rea_part})"));
    }
    if has_clear_airdrop {
        parts.push("Airdrop jelas".to_string());
    }
    let reason = if parts.is_empty() {
        "Belum terdeteksi di 3 grup Telegram · sinyal awal".to_string()
    } else {
        parts.join(" · ")
    };

    CompositeTierResult {
        tier,
        reason,
        funding,
        x_followers,
    }
}

/* ---------------- Strict Project Matching Hints ---------------- */

struct StrictHints {
    name: String,
    domain: String,
    domain_stem: String,
    brand_phrase: String,
    url_keys: Vec<String>,
    strong_tokens: Vec<String>,
}

fn build_strict_hints(name: &str, url: &str) -> StrictHints {
    let mut domain = String::new();
    let mut domain_stem = String::new();
    let mut url_keys = Vec::new();
    if !url.is_empty() && !is_weak_project_url(url) {
        let ckey = canonical_campaign_key(url);
        if let Some(d) = ckey.strip_prefix("domain:") {
            domain = d.to_string();
            domain_stem = extract_domain_stem(&ckey);
        } else if let Some(h) = ckey.strip_prefix("host:") {
            domain = h.to_string();
            let s = h.split('.').next().unwrap_or("");
            if s.len() >= 4 {
                domain_stem = s.to_string();
            }
        } else if !ckey.is_empty() {
            url_keys.push(ckey.to_ascii_lowercase());
            if let Some((_, rest)) = ckey.split_once(':') {
                for seg in rest.split('/') {
                    if seg.len() >= 4 && !is_index_stop_token(seg) {
                        url_keys.push(seg.to_ascii_lowercase());
                    }
                }
            }
        }
    }
    let brand_phrase = brand_norm_key(name);
    let mut strong_tokens: Vec<String> = Vec::new();
    if let Some(re) = PAREN_RE.as_ref() {
        for caps in re.captures_iter(name) {
            if let Some(m) = caps.get(1) {
                for w in m.as_str().split(|c: char| !c.is_ascii_alphanumeric()) {
                    let lw = w.to_ascii_lowercase();
                    if lw.len() >= 2
                        && lw.bytes().any(|b| b.is_ascii_alphabetic())
                        && !is_generic_word(&lw)
                        && !strong_tokens.contains(&lw)
                    {
                        strong_tokens.push(lw);
                    }
                }
            }
        }
    }
    let stripped = match PAREN_RE.as_ref() {
        Some(re) => re.replace_all(name, " ").to_string(),
        None => name.to_string(),
    };
    for w in stripped.split(|c: char| !c.is_ascii_alphanumeric()) {
        if w.is_empty() {
            continue;
        }
        let lw = w.to_ascii_lowercase();
        if is_generic_word(&lw) || !lw.bytes().any(|b| b.is_ascii_alphabetic()) {
            continue;
        }
        let is_ticker = w.len() >= 2 && w.len() <= 6 && w.bytes().all(|b| b.is_ascii_uppercase());
        if (is_ticker || lw.len() >= 4) && !strong_tokens.contains(&lw) {
            strong_tokens.push(lw);
        }
    }

    StrictHints {
        name: name.trim().to_string(),
        domain,
        domain_stem,
        brand_phrase,
        url_keys,
        strong_tokens,
    }
}

fn contains_word_boundary(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() || haystack.len() < needle.len() {
        return false;
    }
    let hb = haystack.as_bytes();
    let nb = needle.as_bytes();
    let mut start = 0;
    while let Some(pos) = haystack[start..].find(needle) {
        let abs = start + pos;
        let left_ok = abs == 0 || !hb[abs - 1].is_ascii_alphanumeric();
        let end = abs + nb.len();
        let right_ok = end >= hb.len() || !hb[end].is_ascii_alphanumeric();
        if left_ok && right_ok {
            return true;
        }
        start = abs
            + haystack[abs..]
                .chars()
                .next()
                .map(char::len_utf8)
                .unwrap_or(1);
    }
    false
}

fn strict_matches(lower_text: &str, h: &StrictHints) -> bool {
    if !h.domain.is_empty() && lower_text.contains(&h.domain) {
        return true;
    }
    for k in &h.url_keys {
        if k.len() >= 5 && lower_text.contains(k) {
            return true;
        }
    }
    let p_lower = h.name.to_ascii_lowercase();
    if p_lower == "titan exchange" && lower_text.contains("titanx") && !lower_text.contains("titan.exchange") {
        return false;
    }
    if !h.brand_phrase.is_empty() && h.brand_phrase.len() >= 4 && contains_word_boundary(lower_text, &h.brand_phrase) {
        return true;
    }
    if !h.domain_stem.is_empty() && h.domain_stem.len() >= 5 && contains_word_boundary(lower_text, &h.domain_stem) {
        return true;
    }
    if h.strong_tokens.len() == 1 {
        let t = &h.strong_tokens[0];
        if t.len() >= 4 && contains_word_boundary(lower_text, t) {
            return true;
        }
    } else if h.strong_tokens.len() >= 2 {
        let matched = h
            .strong_tokens
            .iter()
            .filter(|t| contains_word_boundary(lower_text, t))
            .count();
        if matched >= 2 {
            return true;
        }
        if h.strong_tokens.iter().any(|t| t.len() >= 7 && contains_word_boundary(lower_text, t)) {
            return true;
        }
    }
    false
}

/* ---------------- Shared In-Memory Caches ---------------- */

#[derive(Clone)]
struct TgCachedRow {
    chat: String,
    link: String,
    date: String,
    reactions: i64,
    replies: i64,
    full_raw: String,
    full_lower: String,
}

struct TgIntelCache {
    sig: String,
    built_at: Instant,
    rows: Vec<TgCachedRow>,
    token_index: HashMap<String, Vec<u32>>,
}

#[derive(Serialize, Clone)]
struct NewsSourceRef {
    group: String,
    username: String,
    link: String,
    date: String,
}

#[derive(Serialize, Clone)]
struct MergedNewsItem {
    id: i64,
    project_id: Option<i64>,
    project_name: Option<String>,
    source: String,
    sources: Vec<NewsSourceRef>,
    title: String,
    url: String,
    action_url: String,
    body: String,
    category: String,
    important: i32,
    reactions: i64,
    replies: i64,
    day: String,
    created_at: String,
}

struct CachedNews {
    sig: String,
    built_at: Instant,
    items: Vec<MergedNewsItem>,
}

#[derive(Serialize, Clone)]
struct OppSource {
    group: String,
    link: String,
    date: String,
}

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct OppCard {
    ids: Vec<i64>,
    name: String,
    title: String,
    body: &'static str,
    url: String,
    tier: &'static str,
    tierReason: String,
    tgReplies: i64,
    effort: String,
    reasons: String,
    questType: String,
    funding: String,
    tokenomics: String,
    x_followers: String,
    sources: Vec<OppSource>,
    firstShare: Option<OppSource>,
    mentions: usize,
    created_at: String,
    adopted_name: Option<String>,
    #[serde(skip_serializing)]
    has_new: bool,
    #[serde(skip_serializing)]
    has_active: bool,
    #[serde(skip_serializing)]
    project_id: Option<i64>,
}

struct CachedOpps {
    sig: String,
    built_at: Instant,
    cards: Vec<OppCard>,
    per_day: HashMap<String, i64>,
}

static TG_INTEL_CACHE: LazyLock<RwLock<Option<TgIntelCache>>> = LazyLock::new(|| RwLock::new(None));
static NEWS_CACHE: LazyLock<RwLock<Option<CachedNews>>> = LazyLock::new(|| RwLock::new(None));
static OPPS_CACHE: LazyLock<RwLock<Option<CachedOpps>>> = LazyLock::new(|| RwLock::new(None));

fn invalidate_caches() {
    *TG_INTEL_CACHE.write().unwrap_or_else(|e| e.into_inner()) = None;
    *NEWS_CACHE.write().unwrap_or_else(|e| e.into_inner()) = None;
    invalidate_opps_cache();
}

fn invalidate_opps_cache() {
    *OPPS_CACHE.write().unwrap_or_else(|e| e.into_inner()) = None;
}

fn tg_db_sig(state: &AppState) -> String {
    let sql = format!(
        "SELECT COUNT(*), COALESCE(MAX(id), 0) FROM tg_messages WHERE lower(chat) IN ({ALLOWED_TG_SQL_IN})"
    );
    state
        .db
        .with_read(|conn| {
            conn.query_row(&sql, [], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
        })
        .map(|(c, m)| format!("{c}:{m}"))
        .unwrap_or_else(|_| "0:0".to_string())
}

fn ensure_tg_cache(state: &AppState) -> Result<(), String> {
    let sig = tg_db_sig(state);
    {
        let g = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
        if let Some(hit) = g.as_ref() {
            if hit.sig == sig && hit.built_at.elapsed() < TG_CACHE_TTL {
                return Ok(());
            }
        }
    }
    let sql = format!(
        "SELECT lower(chat), COALESCE(text,''), COALESCE(ocr_text,''), COALESCE(link,''),
                COALESCE(date, created_at, ''), COALESCE(reactions, 0), COALESCE(replies, 0)
         FROM tg_messages
         WHERE lower(chat) IN ({ALLOWED_TG_SQL_IN})
           AND COALESCE(date, created_at) >= datetime('now', '-365 days')
         ORDER BY COALESCE(date, created_at) ASC"
    );
    let raw = state.db.with_read(|conn| {
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)?,
                r.get::<_, i64>(6)?,
            ))
        })?;
        Ok(rows.filter_map(|r| r.ok()).collect::<Vec<_>>())
    })?;

    let mut rows = Vec::with_capacity(raw.len());
    let mut token_index: HashMap<String, Vec<u32>> = HashMap::with_capacity(16_384);
    let mut seen: HashSet<String> = HashSet::with_capacity(64);
    for (chat, text, ocr, link, date, reactions, replies) in raw {
        let full_raw = if ocr.trim().is_empty() {
            text.trim().to_string()
        } else {
            format!("{} {}", text.trim(), ocr.trim()).trim().to_string()
        };
        if full_raw.is_empty() || is_recap_or_digest(&full_raw) {
            continue;
        }
        let full_lower = full_raw.to_ascii_lowercase();
        let idx = rows.len() as u32;
        seen.clear();
        for tok in full_lower.split(|c: char| !c.is_ascii_alphanumeric()) {
            if tok.len() >= 3 && tok.len() <= 40 && !is_index_stop_token(tok) {
                if seen.insert(tok.to_string()) {
                    token_index.entry(tok.to_string()).or_default().push(idx);
                }
            }
        }
        rows.push(TgCachedRow {
            chat,
            link,
            date,
            reactions,
            replies,
            full_raw,
            full_lower,
        });
    }
    *TG_INTEL_CACHE.write().unwrap_or_else(|e| e.into_inner()) = Some(TgIntelCache {
        sig,
        built_at: Instant::now(),
        rows,
        token_index,
    });
    Ok(())
}

fn scan_tg_3group_intel_cached(cache: &TgIntelCache, name: &str, url: &str) -> Tg3GroupStats {
    let hints = build_strict_hints(name, url);
    let mut lookup_tokens: HashSet<String> = HashSet::new();
    let add_toks = |out: &mut HashSet<String>, raw: &str, min_len: usize| {
        for part in raw.to_ascii_lowercase().split(|c: char| !c.is_ascii_alphanumeric()) {
            if part.len() >= min_len && part.len() <= 40 && !is_index_stop_token(part) {
                out.insert(part.to_string());
            }
        }
    };
    add_toks(&mut lookup_tokens, &hints.domain, 3);
    add_toks(&mut lookup_tokens, &hints.domain_stem, 4);
    add_toks(&mut lookup_tokens, &hints.brand_phrase, 3);
    for k in &hints.url_keys {
        add_toks(&mut lookup_tokens, k, 4);
    }
    for tok in &hints.strong_tokens {
        add_toks(&mut lookup_tokens, tok, 3);
    }
    if lookup_tokens.is_empty() && hints.name.len() >= 3 {
        add_toks(&mut lookup_tokens, &hints.name, 3);
    }
    if lookup_tokens.is_empty() {
        return Tg3GroupStats::default();
    }

    let mut buckets: Vec<&Vec<u32>> = Vec::new();
    for tok in &lookup_tokens {
        if let Some(b) = cache.token_index.get(tok) {
            if !b.is_empty() {
                buckets.push(b);
            }
        }
    }
    if buckets.is_empty() {
        return Tg3GroupStats::default();
    }
    let selective: Vec<&Vec<u32>> = buckets.iter().copied().filter(|b| b.len() <= 800).collect();
    let chosen: Vec<&Vec<u32>> = if !selective.is_empty() {
        selective
    } else {
        buckets.sort_by_key(|b| b.len());
        vec![buckets[0]]
    };

    let mut idx_set: HashSet<u32> = HashSet::new();
    for b in chosen {
        for &i in b {
            idx_set.insert(i);
        }
    }
    let mut indices: Vec<u32> = idx_set.into_iter().collect();
    indices.sort_unstable();

    let mut by_chat: HashMap<String, TgGroupHit> = HashMap::new();
    let mut matched_texts: Vec<&str> = Vec::new();
    let mut total_msgs = 0i64;
    let mut total_replies = 0i64;
    let mut total_reactions = 0i64;

    for idx in indices {
        let Some(r) = cache.rows.get(idx as usize) else {
            continue;
        };
        if !strict_matches(&r.full_lower, &hints) {
            continue;
        }
        total_msgs += 1;
        total_replies += r.replies;
        total_reactions += r.reactions;
        matched_texts.push(&r.full_raw);
        by_chat
            .entry(r.chat.clone())
            .and_modify(|h| {
                h.msgs += 1;
                h.replies += r.replies;
                h.reactions += r.reactions;
            })
            .or_insert_with(|| TgGroupHit {
                group: group_label(&r.chat),
                link: r.link.clone(),
                msgs: 1,
                replies: r.replies,
                reactions: r.reactions,
                first_date: r.date.clone(),
            });
    }

    let mut groups: Vec<TgGroupHit> = by_chat.into_values().collect();
    groups.sort_by(|a, b| a.first_date.cmp(&b.first_date));
    let detected_funding = extract_funding_from_texts(&matched_texts);
    let detected_x = extract_x_from_texts(&matched_texts);

    Tg3GroupStats {
        groups_count: groups.len(),
        groups,
        total_msgs,
        total_replies,
        total_reactions,
        detected_funding,
        detected_x,
    }
}

/* ---------------- Auth & Workspace Helpers ---------------- */

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct PublicWorkspace {
    id: i64,
    label: String,
    walletAddress: Option<String>,
    botUsername: Option<String>,
    botConnected: bool,
    botSimulated: bool,
    isAdmin: bool,
    createdAt: String,
}

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct SessionInfo {
    tokenHash: String,
    deviceLabel: String,
    authMethod: String,
    createdAt: String,
    lastSeenAt: String,
    expiresAt: String,
    current: bool,
}

struct AuthSession {
    ws_id: i64,
    token_hash: String,
    workspace: PublicWorkspace,
}

fn build_public_workspace(
    id: i64,
    label: String,
    wallet_address: Option<String>,
    bot_token_enc: String,
    bot_username: String,
    bot_chat_id: String,
    is_admin: i64,
    created_at: String,
) -> PublicWorkspace {
    let is_sim = bot_chat_id.starts_with("local_");
    let display_label = if !label.trim().is_empty() {
        label
    } else if let Some(ref w) = wallet_address {
        let chars: Vec<char> = w.chars().collect();
        if chars.len() > 12 {
            let head: String = chars.iter().take(6).collect();
            let tail: String = chars.iter().skip(chars.len() - 4).collect();
            format!("{head}…{tail}")
        } else {
            w.clone()
        }
    } else if !bot_username.trim().is_empty() {
        format!("@{bot_username}")
    } else {
        format!("User #{id}")
    };
    PublicWorkspace {
        id,
        label: display_label,
        walletAddress: wallet_address,
        botUsername: if bot_username.trim().is_empty() {
            None
        } else {
            Some(bot_username)
        },
        botConnected: !bot_token_enc.is_empty() && !bot_chat_id.is_empty() && !is_sim,
        botSimulated: is_sim,
        isAdmin: is_admin != 0,
        createdAt: created_at,
    }
}

fn resolve_session(state: &AppState, headers: &HeaderMap) -> Option<AuthSession> {
    let raw = security::parse_cookie(headers, security::SESSION_COOKIE)?;
    let trimmed = raw.trim();
    if trimmed.len() < 16 {
        return None;
    }
    let token_hash = sha256_hex(trimmed);
    let row = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT s.expires_at, w.id, COALESCE(w.label,''), w.wallet_address,
                        COALESCE(w.bot_token_enc,''), COALESCE(w.bot_username,''),
                        COALESCE(w.bot_chat_id,''), COALESCE(w.is_admin,0),
                        COALESCE(w.created_at,'')
                 FROM sessions s
                 JOIN workspaces w ON w.id = s.workspace_id
                 WHERE s.token_hash = ?1",
                params![token_hash],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, String>(8)?,
                    ))
                },
            )
            .optional()
        })
        .ok()??;

    let (expires_at, id, label, wallet_addr, bot_enc, bot_user, bot_chat, is_admin, created_at) = row;
    let valid = parse_utc_datetime(&expires_at)
        .map(|exp| exp > Utc::now())
        .unwrap_or(false);
    if !valid {
        let _ = state.db.with_write(|conn| {
            conn.execute("DELETE FROM sessions WHERE token_hash = ?1", params![token_hash])
        });
        return None;
    }

    let _ = state.db.with_write(|conn| {
        conn.execute(
            "UPDATE sessions SET last_seen_at = datetime('now') WHERE token_hash = ?1",
            params![token_hash],
        )
    });

    Some(AuthSession {
        ws_id: id,
        token_hash,
        workspace: build_public_workspace(
            id,
            label,
            wallet_addr,
            bot_enc,
            bot_user,
            bot_chat,
            is_admin,
            created_at,
        ),
    })
}

fn create_session(
    state: &AppState,
    ws_id: i64,
    auth_method: &str,
    headers: &HeaderMap,
) -> Result<(String, String), String> {
    let raw_token = random_hex(32);
    let token_hash = sha256_hex(&raw_token);
    let expires_at = (Utc::now() + ChronoDuration::seconds(SESSION_TTL_SECS))
        .to_rfc3339_opts(SecondsFormat::Millis, true);
    let device = parse_device_label(headers);
    state.db.with_write(|conn| {
        conn.execute(
            "INSERT INTO sessions (token_hash, workspace_id, device_label, auth_method, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![token_hash, ws_id, device, auth_method, expires_at],
        )
    })?;
    Ok((raw_token, expires_at))
}

fn fetch_public_workspace(state: &AppState, ws_id: i64) -> Option<PublicWorkspace> {
    let row = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT id, COALESCE(label,''), wallet_address, COALESCE(bot_token_enc,''),
                        COALESCE(bot_username,''), COALESCE(bot_chat_id,''),
                        COALESCE(is_admin,0), COALESCE(created_at,'')
                 FROM workspaces WHERE id = ?1",
                params![ws_id],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, i64>(6)?,
                        r.get::<_, String>(7)?,
                    ))
                },
            )
            .optional()
        })
        .ok()??;
    Some(build_public_workspace(
        row.0, row.1, row.2, row.3, row.4, row.5, row.6, row.7,
    ))
}

fn list_workspace_sessions(state: &AppState, ws_id: i64, cur_hash: &str) -> Vec<SessionInfo> {
    let rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT token_hash, COALESCE(device_label,'Browser'), COALESCE(auth_method,''),
                        COALESCE(created_at,''), COALESCE(last_seen_at,''), COALESCE(expires_at,'')
                 FROM sessions
                 WHERE workspace_id = ?1 AND datetime(expires_at) > datetime('now')
                 ORDER BY last_seen_at DESC LIMIT 20",
            )?;
            let rs = stmt.query_map(params![ws_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                ))
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    rows.into_iter()
        .map(|(th, dev, am, ca, ls, ex)| SessionInfo {
            current: th == cur_hash,
            tokenHash: th.chars().take(12).collect(),
            deviceLabel: dev,
            authMethod: am,
            createdAt: ca,
            lastSeenAt: ls,
            expiresAt: ex,
        })
        .collect()
}

fn get_ws_setting(conn: &Connection, admin_ws_id: i64, ws_id: i64, key: &str) -> Option<String> {
    let scoped = if ws_id == admin_ws_id {
        key.to_string()
    } else {
        format!("ws:{ws_id}:{key}")
    };
    conn.query_row(
        "SELECT value FROM settings WHERE key = ?1",
        params![scoped],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
}

fn set_ws_setting(
    conn: &Connection,
    admin_ws_id: i64,
    ws_id: i64,
    key: &str,
    val: Option<&str>,
) -> rusqlite::Result<()> {
    let scoped = if ws_id == admin_ws_id {
        key.to_string()
    } else {
        format!("ws:{ws_id}:{key}")
    };
    match val {
        None | Some("") => {
            conn.execute("DELETE FROM settings WHERE key = ?1", params![scoped])?;
        }
        Some(v) => {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                params![scoped, v],
            )?;
        }
    }
    Ok(())
}

fn unauth_json(msg: &str) -> ApiResponse {
    ApiResponse::json(401, json!({ "error": msg, "authRequired": true }))
}

fn not_found_json() -> ApiResponse {
    ApiResponse::json(404, json!({ "error": "Not found" }))
}

fn is_admin_session(sess: &Option<AuthSession>) -> bool {
    sess.as_ref().map(|s| s.workspace.isAdmin).unwrap_or(false)
}

fn has_valid_cron_token(headers: &HeaderMap) -> bool {
    let Ok(token) = std::env::var("CRON_TOKEN") else {
        return false;
    };
    let token = token.trim();
    if token.is_empty() {
        return false;
    }
    let auth = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let expected = format!("Bearer {token}");
    security::constant_time_eq(auth.as_bytes(), expected.as_bytes())
}

/* ---------------- Project & Calendar Builders ---------------- */

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct TaskView {
    id: i64,
    project_id: i64,
    title: String,
    freq: String,
    onchain: i64,
    chain: String,
    link: String,
    source: String,
    created_at: String,
    doneToday: bool,
    auto: bool,
    streak: i64,
}

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct ProjectOppSource {
    group: String,
    link: String,
    replies: i64,
    msgs: i64,
}

#[derive(Serialize, Clone)]
#[allow(non_snake_case)]
struct ProjectView {
    id: i64,
    name: String,
    url: String,
    platform: String,
    category: String,
    chains: String,
    status: String,
    tge_date: Option<String>,
    notes: String,
    rss_url: String,
    enrichment: Option<String>,
    referral: String,
    parent_id: Option<i64>,
    created_at: String,
    tasks: Vec<TaskView>,
    doneRatio: String,
    streakDays: i64,
    tgChannel: Option<String>,
    activeDays: Vec<String>,
    tier: Option<String>,
    tierReason: String,
    tgReplies: i64,
    oppFunding: Option<String>,
    oppSources: Vec<ProjectOppSource>,
}

fn calc_streak(days: &HashSet<String>) -> i64 {
    let mut d = today_wib_date();
    let today_s = d.format("%Y-%m-%d").to_string();
    if !days.contains(&today_s) {
        let Some(prev) = d.pred_opt() else {
            return 0;
        };
        d = prev;
    }
    let mut streak = 0i64;
    loop {
        let key = d.format("%Y-%m-%d").to_string();
        if !days.contains(&key) {
            break;
        }
        streak += 1;
        let Some(prev) = d.pred_opt() else {
            break;
        };
        d = prev;
    }
    streak
}

fn build_project_views(state: &AppState, ws_id: i64, status: &str) -> Vec<ProjectView> {
    let safe_status = if ALLOWED_STATUSES.contains(&status) {
        status
    } else {
        "active"
    };
    let _ = ensure_tg_cache(state);
    let today = today_wib();

    let rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, COALESCE(name,''), COALESCE(url,''), COALESCE(platform,'direct'),
                        COALESCE(category,'testnet'), COALESCE(chains,''), COALESCE(status,'active'),
                        tge_date, COALESCE(notes,''), COALESCE(rss_url,''), enrichment,
                        COALESCE(referral,''), parent_id, COALESCE(created_at,'')
                 FROM projects
                 WHERE status = ?1 AND workspace_id = ?2
                 ORDER BY created_at DESC, id DESC",
            )?;
            let rs = stmt.query_map(params![safe_status, ws_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, Option<String>>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, Option<String>>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, Option<i64>>(12)?,
                    r.get::<_, String>(13)?,
                ))
            })?;
            let mut out = Vec::new();
            for item in rs.flatten() {
                let (
                    id,
                    name,
                    url,
                    platform,
                    category,
                    chains,
                    p_status,
                    tge_date,
                    notes,
                    rss_url,
                    enrichment,
                    referral,
                    parent_id,
                    created_at,
                ) = item;
                let tg_channel = get_ws_setting(
                    conn,
                    state.cfg.admin_workspace_id,
                    ws_id,
                    &format!("tg_channel:{id}"),
                );
                let mut tasks_raw = Vec::new();
                if let Ok(mut ts) = conn.prepare(
                    "SELECT id, COALESCE(title,''), COALESCE(freq,'daily'), COALESCE(onchain,0),
                            COALESCE(chain,''), COALESCE(link,''), COALESCE(source,''),
                            COALESCE(created_at,'')
                     FROM tasks WHERE project_id = ?1 ORDER BY created_at ASC, id ASC",
                ) {
                    if let Ok(trs) = ts.query_map(params![id], |tr| {
                        Ok((
                            tr.get::<_, i64>(0)?,
                            tr.get::<_, String>(1)?,
                            tr.get::<_, String>(2)?,
                            tr.get::<_, i64>(3)?,
                            tr.get::<_, String>(4)?,
                            tr.get::<_, String>(5)?,
                            tr.get::<_, String>(6)?,
                            tr.get::<_, String>(7)?,
                        ))
                    }) {
                        tasks_raw = trs.flatten().collect();
                    }
                }
                let mut p_days: HashSet<String> = HashSet::new();
                let mut task_views = Vec::with_capacity(tasks_raw.len());
                for (tid, title, freq, onchain, chain, link, source, t_created) in tasks_raw {
                    let mut t_days: HashSet<String> = HashSet::new();
                    let mut today_auto = false;
                    let mut today_logged = false;
                    if let Ok(mut ls) = conn.prepare(
                        "SELECT day, COALESCE(auto, 0) FROM task_logs WHERE task_id = ?1",
                    ) {
                        if let Ok(lrs) = ls.query_map(params![tid], |lr| {
                            Ok((lr.get::<_, String>(0)?, lr.get::<_, i64>(1)?))
                        }) {
                            for (d, a) in lrs.flatten() {
                                if d == today {
                                    today_logged = true;
                                    today_auto = a != 0;
                                }
                                p_days.insert(d.clone());
                                t_days.insert(d);
                            }
                        }
                    }
                    // Only daily login/check-in and generic "Daily task" entries reset after midnight (00:00 WIB); all other tasks stay done.
                    let resets_daily = task_resets_daily(&freq, &title);
                    let done_today = if resets_daily {
                        today_logged
                    } else {
                        !t_days.is_empty()
                    };
                    let t_streak = if resets_daily {
                        calc_streak(&t_days)
                    } else {
                        0
                    };
                    task_views.push(TaskView {
                        id: tid,
                        project_id: id,
                        title,
                        freq,
                        onchain,
                        chain,
                        link,
                        source,
                        created_at: t_created,
                        doneToday: done_today,
                        auto: today_auto,
                        streak: t_streak,
                    });
                }
                let mut active_days: Vec<String> = p_days.iter().cloned().collect();
                active_days.sort();
                let done_cnt = task_views.iter().filter(|t| t.doneToday).count();
                let done_ratio = if task_views.is_empty() {
                    "-".to_string()
                } else {
                    format!("{done_cnt}/{}", task_views.len())
                };
                out.push(ProjectView {
                    id,
                    name,
                    url,
                    platform,
                    category,
                    chains,
                    status: p_status,
                    tge_date,
                    notes,
                    rss_url,
                    enrichment,
                    referral,
                    parent_id,
                    created_at,
                    tasks: task_views,
                    doneRatio: done_ratio,
                    streakDays: calc_streak(&p_days),
                    tgChannel: tg_channel,
                    activeDays: active_days,
                    tier: None,
                    tierReason: String::new(),
                    tgReplies: 0,
                    oppFunding: None,
                    oppSources: Vec::new(),
                });
            }
            Ok(out)
        })
        .unwrap_or_default();

    let tg_guard = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
    rows.into_iter()
        .map(|mut p| {
            if let Some(cache) = tg_guard.as_ref() {
                let stats = scan_tg_3group_intel_cached(cache, &p.name, &p.url);
                if stats.groups_count > 0 {
                    let scored = compute_composite_tier(
                        &stats.detected_funding,
                        "",
                        &stats.detected_x,
                        is_valid_http_url(&p.url) && !is_weak_project_url(&p.url),
                        false,
                        &stats,
                        &p.category,
                        "",
                    );
                    p.tier = Some(scored.tier.to_string());
                    p.tierReason = scored.reason;
                    p.tgReplies = stats.total_replies;
                    if !scored.funding.is_empty() {
                        p.oppFunding = Some(scored.funding);
                    }
                    p.oppSources = stats
                        .groups
                        .into_iter()
                        .map(|g| ProjectOppSource {
                            group: g.group,
                            link: g.link,
                            replies: g.replies,
                            msgs: g.msgs,
                        })
                        .collect();
                }
            }
            p
        })
        .collect()
}

fn id_date_wib() -> String {
    let wib = wib_now();
    let days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
    let months = [
        "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
    ];
    let wd = wib.weekday().num_days_from_monday() as usize;
    let mo = (wib.month() as usize).saturating_sub(1);
    format!(
        "{}, {} {}",
        days.get(wd).copied().unwrap_or(""),
        wib.day(),
        months.get(mo).copied().unwrap_or("")
    )
}

pub(crate) fn build_daily_digest_text(state: &AppState, ws_id: i64) -> String {
    let views = build_project_views(state, ws_id, "active");
    let mut pending = 0usize;
    let mut has_tasks = false;
    for p in &views {
        if !p.tasks.is_empty() {
            has_tasks = true;
        }
        pending += p.tasks.iter().filter(|t| !t.doneToday).count();
    }

    let mut blocks: Vec<String> = Vec::new();
    let mut used = 0usize;
    let mut truncated = false;
    for p in &views {
        let due: Vec<&TaskView> = p
            .tasks
            .iter()
            .filter(|t| t.freq != "once" || !t.doneToday)
            .collect();
        if due.is_empty() {
            continue;
        }
        let undone: Vec<&TaskView> = due.iter().copied().filter(|t| !t.doneToday).collect();
        let done = due.len() - undone.len();
        let streak = if p.streakDays > 0 {
            format!(" · \u{1F525} {} hari", p.streakDays)
        } else {
            String::new()
        };
        let marker = if p.parent_id.is_some() {
            "↳"
        } else {
            "\u{1F4CC}"
        };
        let mut block = vec![
            format!("{marker} <b>{}</b>", security::escape_html(&p.name)),
            format!(
                "<blockquote><code>{}</code> {}/{}{streak}",
                format_tg_progress_bar(done, due.len(), 10),
                done,
                due.len()
            ),
        ];
        for t in undone.iter().take(8) {
            let suffix = if t.freq == "weekly" {
                " (mingguan)"
            } else {
                ""
            };
            block.push(format!(
                "\u{1F534} {}{suffix}",
                security::escape_html(&t.title)
            ));
        }
        if undone.len() > 8 {
            block.push(format!("<i>+{} task lain</i>", undone.len() - 8));
        }
        block.push("</blockquote>".to_string());
        let block_text = block.join("\n");
        let cost = block_text.chars().count() + 2;
        if used + cost > 3400 {
            truncated = true;
            break;
        }
        used += cost;
        blocks.push(block_text);
    }

    let mut lines = vec![
        "\u{2600}\u{FE0F} <b>GARAPAN HARI INI</b>".to_string(),
        format!("\u{1F4C5} {}", id_date_wib()),
        String::new(),
    ];
    if blocks.is_empty() {
        if has_tasks && pending == 0 {
            lines.push("Semua beres, santai bos \u{1F60E}".to_string());
        } else {
            lines.push("Belum ada garapan aktif.".to_string());
        }
    } else {
        lines.extend(blocks);
        if pending == 0 {
            lines.push(String::new());
            lines.push("Semua beres, santai bos \u{1F60E}".to_string());
        }
    }
    if truncated {
        lines.push(String::new());
        lines.push("<i>…buka web buat lihat semua garapan</i>".to_string());
    }
    lines.join("\n").trim().to_string()
}

pub(crate) fn build_checkin_reminder_text(state: &AppState, ws_id: i64) -> Option<String> {
    let views = build_project_views(state, ws_id, "active");
    let mut pending = 0usize;
    for p in &views {
        pending += p
            .tasks
            .iter()
            .filter(|t| t.freq == "daily" && !t.doneToday)
            .count();
    }
    if pending == 0 {
        return None;
    }

    let mut sections: Vec<String> = Vec::new();
    let mut used = 0usize;
    let mut truncated = false;
    for p in &views {
        let undone: Vec<&TaskView> = p
            .tasks
            .iter()
            .filter(|t| t.freq == "daily" && !t.doneToday)
            .collect();
        if undone.is_empty() {
            continue;
        }
        let warn = if p.streakDays > 0 {
            format!(
                " — \u{1F525} streak {} hari nyawa-nyawa ikan!",
                p.streakDays
            )
        } else {
            String::new()
        };
        let mut block = vec![format!(
            "\u{1F4CC} <b>{}</b>{warn}",
            security::escape_html(&p.name)
        )];
        let mut inner: Vec<String> = undone
            .iter()
            .take(10)
            .map(|t| format!("\u{1F534} {}", security::escape_html(&t.title)))
            .collect();
        if undone.len() > 10 {
            inner.push(format!("<i>+{} task lain</i>", undone.len() - 10));
        }
        block.push(format!("<blockquote>{}</blockquote>", inner.join("\n")));
        let block_text = block.join("\n");
        let cost = block_text.chars().count() + 2;
        if used + cost > 3300 {
            truncated = true;
            break;
        }
        used += cost;
        sections.push(block_text);
    }

    let footer = if pending > 3 {
        "Buruan gas, jangan nunda-nunda \u{1F624}"
    } else {
        "Dikit lagi beres, semangat \u{1F4AA}"
    };
    let mut out = vec![
        "\u{1F319} <b>PENGINGAT CHECK-IN</b>".to_string(),
        format!("\u{23F0} {} · 4 jam lagi ganti hari", id_date_wib()),
        String::new(),
    ];
    out.extend(sections);
    if truncated {
        out.push("<i>…masih ada daily lain, buka web buat lihat semua</i>".to_string());
    }
    out.push(String::new());
    out.push(footer.to_string());
    Some(out.join("\n").trim().to_string())
}

pub(crate) fn build_progress_card_text(state: &AppState, ws_id: i64) -> Option<String> {
    let views = build_project_views(state, ws_id, "active");
    let mut total_due = 0usize;
    let mut total_done = 0usize;
    for p in &views {
        total_due += p.tasks.len();
        total_done += p.tasks.iter().filter(|t| t.doneToday).count();
    }
    if total_due == 0 {
        return None;
    }

    let mut lines = vec![
        "\u{1F4CA} <b>PROGRES HARI INI</b>".to_string(),
        format!("\u{1F4C5} {}", id_date_wib()),
        String::new(),
    ];
    let mut used = 0usize;
    let mut truncated = false;
    for p in &views {
        if p.tasks.is_empty() {
            continue;
        }
        let done = p.tasks.iter().filter(|t| t.doneToday).count();
        let streak = if p.streakDays > 0 {
            format!(" · \u{1F525} {} hari", p.streakDays)
        } else {
            String::new()
        };
        let mut block = vec![
            format!("\u{1F4CC} <b>{}</b>", security::escape_html(&p.name)),
            format!(
                "<blockquote><code>{}</code> {}/{}{streak}",
                format_tg_progress_bar(done, p.tasks.len(), 10),
                done,
                p.tasks.len()
            ),
        ];
        for t in p.tasks.iter().take(12) {
            let mark = if t.doneToday {
                "\u{1F7E2}"
            } else {
                "\u{1F534}"
            };
            let suffix = if t.freq == "weekly" {
                " (mingguan)"
            } else {
                ""
            };
            block.push(format!(
                "{mark} {}{suffix}",
                security::escape_html(&t.title)
            ));
        }
        if p.tasks.len() > 12 {
            block.push(format!("<i>…dan {} misi lainnya</i>", p.tasks.len() - 12));
        }
        block.push("</blockquote>".to_string());
        let block_text = block.join("\n");
        let cost = block_text.chars().count() + 1;
        if used + cost > 3300 {
            truncated = true;
            break;
        }
        used += cost;
        lines.push(block_text);
    }
    lines.push(String::new());
    if total_done == total_due {
        lines.push(
            "\u{1F389} <b>Semua beres!</b> Sisa nunggu digest besok \u{1F60E}".to_string(),
        );
    } else {
        lines.push(format!(
            "<code>{}</code> {}/{} semua garapan",
            format_tg_progress_bar(total_done, total_due, 10),
            total_done,
            total_due
        ));
    }
    if truncated {
        lines.push("<i>…buka web buat lihat semua garapan</i>".to_string());
    }
    Some(lines.join("\n").trim().to_string())
}

pub(crate) async fn update_progress_card(state: &AppState, ws_id: i64) {
    if crate::tg_scraper::telegram_disabled() || !bot::central_bot_configured(&state.cfg) {
        return;
    }
    let Some(text) = build_progress_card_text(state, ws_id) else {
        return;
    };
    let is_admin = ws_id == state.cfg.admin_workspace_id;
    let admin_chat = state
        .cfg
        .admin_chat_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    // Prefer the workspace's own bound chat. The env admin chat is only a fallback for the
    // admin workspace when no workspace currently claims that chat, so one workspace's data
    // can never be pushed into another user's chat.
    let mut cid = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT COALESCE(bot_chat_id,'') FROM workspaces
                 WHERE id = ?1 AND bot_token_enc = 'central'",
                params![ws_id],
                |r| r.get::<_, String>(0),
            )
            .optional()
        })
        .ok()
        .flatten()
        .unwrap_or_default()
        .trim()
        .to_string();
    if cid.is_empty() && is_admin {
        if let Some(adm) = admin_chat.as_deref() {
            let claimed = state
                .db
                .with_read(|conn| {
                    Ok(conn
                        .query_row(
                            "SELECT id FROM workspaces
                             WHERE bot_chat_id = ?1 AND bot_token_enc = 'central'
                             ORDER BY id ASC LIMIT 1",
                            params![adm],
                            |r| r.get::<_, i64>(0),
                        )
                        .optional()?)
                })
                .ok()
                .flatten();
            if claimed.is_none() {
                cid = adm.to_string();
            }
        }
    }
    if cid.is_empty() || cid.starts_with("local_") {
        return;
    }
    let today = today_wib();
    let key = if admin_chat.as_deref() == Some(cid.as_str()) {
        format!("progress_msg:{today}")
    } else {
        format!("ws:{ws_id}:progress_msg:{today}")
    };
    let stored = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT value FROM settings WHERE key = ?1",
                params![key],
                |r| r.get::<_, String>(0),
            )
            .optional()
        })
        .ok()
        .flatten();
    if let Some(id) = stored
        .as_deref()
        .and_then(|v| v.trim().parse::<i64>().ok())
    {
        if bot::edit_central_message(state, &cid, id, &text, None)
            .await
            .is_ok()
        {
            return;
        }
    }
    if let Ok(Some(msg_id)) = bot::send_central_message_get_id(state, &cid, &text, None).await {
        let _ = state.db.with_write(|conn| {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                params![key, msg_id.to_string()],
            )
        });
    }
}

fn spawn_progress_card_update(state: &Arc<AppState>, ws_id: i64) {
    let st = Arc::clone(state);
    tokio::spawn(async move {
        update_progress_card(&st, ws_id).await;
    });
}

fn get_project_view(state: &AppState, ws_id: i64, pid: i64) -> Option<ProjectView> {
    for st in ALLOWED_STATUSES {
        if let Some(v) = build_project_views(state, ws_id, st)
            .into_iter()
            .find(|p| p.id == pid)
        {
            return Some(v);
        }
    }
    None
}

fn get_workspace_calendar(state: &AppState, ws_id: i64) -> Value {
    let rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT tl.day, p.name, COUNT(*)
                 FROM task_logs tl
                 JOIN tasks t ON t.id = tl.task_id
                 JOIN projects p ON p.id = t.project_id
                 WHERE p.workspace_id = ?1
                 GROUP BY tl.day, p.id
                 ORDER BY tl.day ASC, COUNT(*) DESC",
            )?;
            let rs = stmt.query_map(params![ws_id], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    let mut days_map: serde_json::Map<String, Value> = serde_json::Map::new();
    let mut day_set: HashSet<String> = HashSet::new();
    let mut temp: HashMap<String, (i64, i64, Vec<String>)> = HashMap::new();
    for (day, pname, cnt) in rows {
        day_set.insert(day.clone());
        let entry = temp.entry(day).or_insert((0, 0, Vec::new()));
        entry.0 += cnt;
        entry.1 += 1;
        if entry.2.len() < 4 && !pname.is_empty() && !entry.2.contains(&pname) {
            entry.2.push(pname);
        }
    }
    let mut sorted_days: Vec<String> = day_set.iter().cloned().collect();
    sorted_days.sort();
    for d in &sorted_days {
        if let Some((tasks, projects, names)) = temp.get(d) {
            days_map.insert(
                d.clone(),
                json!({ "tasks": tasks, "projects": projects, "names": names }),
            );
        }
    }

    let mut best = 0i64;
    let mut run = 0i64;
    let mut prev: Option<NaiveDate> = None;
    for ds in &sorted_days {
        if let Ok(cur) = NaiveDate::parse_from_str(ds, "%Y-%m-%d") {
            if prev.map(|p| (cur - p).num_days() == 1).unwrap_or(false) {
                run += 1;
            } else {
                run = 1;
            }
            if run > best {
                best = run;
            }
            prev = Some(cur);
        }
    }
    let active_streak = calc_streak(&day_set);

    json!({
        "days": days_map,
        "activeStreak": active_streak,
        "bestActiveStreak": best,
        "totalActiveDays": sorted_days.len()
    })
}

fn global_streak_alive(state: &AppState, ws_id: i64) -> i64 {
    let raw = state
        .db
        .with_read(|conn| {
            Ok(get_ws_setting(
                conn,
                state.cfg.admin_workspace_id,
                ws_id,
                "streak_global",
            ))
        })
        .ok()
        .flatten();
    let Some(s) = raw else {
        return 0;
    };
    let Ok(v) = serde_json::from_str::<Value>(&s) else {
        return 0;
    };
    let n = v.get("n").and_then(Value::as_i64).unwrap_or(0);
    let day = v.get("day").and_then(Value::as_str).unwrap_or("");
    let today = today_wib();
    let yesterday = (wib_now() - ChronoDuration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    if day == today || day == yesterday {
        n
    } else {
        0
    }
}

fn bump_global_streak(state: &AppState, ws_id: i64) {
    let today = today_wib();
    let yesterday = (wib_now() - ChronoDuration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let views = build_project_views(state, ws_id, "active");
    let mut total_due = 0usize;
    for p in &views {
        for t in &p.tasks {
            if t.freq != "daily" {
                if !t.doneToday {
                    return;
                }
            } else {
                total_due += 1;
                if !t.doneToday {
                    return;
                }
            }
        }
    }
    if total_due == 0 && views.iter().all(|p| p.tasks.is_empty()) {
        return;
    }
    let _ = state.db.with_write(|conn| {
        let cur = get_ws_setting(conn, state.cfg.admin_workspace_id, ws_id, "streak_global")
            .and_then(|s| serde_json::from_str::<Value>(&s).ok());
        let cur_day = cur
            .as_ref()
            .and_then(|v| v.get("day").and_then(Value::as_str))
            .unwrap_or("");
        let cur_n = cur
            .as_ref()
            .and_then(|v| v.get("n").and_then(Value::as_i64))
            .unwrap_or(0);
        if cur_day == today {
            return Ok(());
        }
        let next_n = if cur_day == yesterday { cur_n + 1 } else { 1 };
        let val = json!({ "n": next_n, "day": today }).to_string();
        set_ws_setting(
            conn,
            state.cfg.admin_workspace_id,
            ws_id,
            "streak_global",
            Some(&val),
        )
    });
}

/* ---------------- Local Archive Sync (No Teleproto Flood) ---------------- */

struct ArchiveSyncResult {
    news_added: usize,
    tasks_added: Vec<String>,
}

fn sync_project_from_archive(state: &AppState, ws_id: i64, pid: i64) -> ArchiveSyncResult {
    let proj = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT name, url FROM projects WHERE id = ?1 AND workspace_id = ?2",
                params![pid, ws_id],
                |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
            )
            .optional()
        })
        .ok()
        .flatten();
    let Some((name, url)) = proj else {
        return ArchiveSyncResult {
            news_added: 0,
            tasks_added: Vec::new(),
        };
    };
    let hints = build_strict_hints(&name, &url);
    if ensure_tg_cache(state).is_err() {
        return ArchiveSyncResult {
            news_added: 0,
            tasks_added: Vec::new(),
        };
    }

    let matched: Vec<(String, String, String, String)> = {
        let guard = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
        let Some(cache) = guard.as_ref() else {
            return ArchiveSyncResult {
                news_added: 0,
                tasks_added: Vec::new(),
            };
        };
        let mut out = Vec::new();
        for r in cache.rows.iter().rev() {
            if strict_matches(&r.full_lower, &hints) {
                out.push((
                    r.chat.clone(),
                    r.link.clone(),
                    r.date.clone(),
                    r.full_raw.clone(),
                ));
                if out.len() >= 15 {
                    break;
                }
            }
        }
        out
    };

    let mut news_added = 0usize;
    let mut tasks_added: Vec<String> = Vec::new();
    let _ = state.db.with_write(|conn| {
        for (chat, link, date, text) in matched {
            if link.is_empty() || !is_allowed_chat(&chat) {
                continue;
            }
            let title = extract_headline(&text);
            let (cat, imp) = classify_news(&text);
            let day = db_utc_to_wib_day(&date);
            let source = format!("tg:{}", group_label(&chat));
            let changed = conn
                .execute(
                    "INSERT OR IGNORE INTO news_items (project_id, source, title, url, body, category, important, day)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![pid, source, title, link, text, cat, imp, day],
                )
                .unwrap_or(0);
            if changed > 0 {
                news_added += 1;
            }
        }
        let existing_tasks: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tasks WHERE project_id = ?1",
                params![pid],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if existing_tasks == 0 {
            let task_title = "Daily task";
            let _ = conn.execute(
                "INSERT INTO tasks (project_id, title, freq, onchain, chain, link, source)
                 VALUES (?1, ?2, 'daily', 0, '', '', '')",
                params![pid, task_title],
            );
            tasks_added.push(task_title.to_string());
        }
        Ok(())
    });

    ArchiveSyncResult {
        news_added,
        tasks_added,
    }
}

/* ---------------- News Feed Handler ---------------- */

fn build_public_news(state: &AppState) -> Vec<MergedNewsItem> {
    let sig = tg_db_sig(state);
    {
        let g = NEWS_CACHE.read().unwrap_or_else(|e| e.into_inner());
        if let Some(hit) = g.as_ref() {
            if hit.sig == sig && hit.built_at.elapsed() < NEWS_CACHE_TTL {
                return hit.items.clone();
            }
        }
    }

    let sql = format!(
        "SELECT id, chat, COALESCE(text,''), COALESCE(link,''), COALESCE(date, created_at, ''),
                COALESCE(created_at, ''), COALESCE(reactions,0), COALESCE(replies,0)
         FROM tg_messages
         WHERE lower(chat) IN ({ALLOWED_TG_SQL_IN})
           AND COALESCE(date, created_at) >= datetime('now', '-90 days')
           AND trim(COALESCE(text,'')) != ''
         ORDER BY COALESCE(date, created_at) DESC, id DESC
         LIMIT 1200"
    );
    let rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(&sql)?;
            let rs = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    let mut merged: Vec<MergedNewsItem> = Vec::with_capacity(350);
    let mut key_to_idx: HashMap<String, usize> = HashMap::new();

    for (id, chat, text, link, date_str, created_at, reactions, replies) in rows {
        let username = normalize_tg_username(&chat);
        if !ALLOWED_GROUPS.contains(&username.as_str()) {
            continue;
        }
        let raw = text.trim();
        if raw.is_empty() || is_recap_or_digest(raw) || re_is_match(&MOBILE_RE, raw) {
            continue;
        }
        let has_url = re_is_match(&URL_RE, raw);
        let has_kw = re_is_match(&INFO_KW_RE, raw);
        if !has_url && raw.len() < 75 && !has_kw {
            continue;
        }
        if !has_url && raw.len() < 55 {
            continue;
        }
        if raw.len() < 110 && re_is_match(&CASUAL_CHAT_RE, raw) {
            continue;
        }

        let group = group_label(&username);
        let action_url = resolve_best_opportunity_url(&[], &[raw]);
        let title = extract_headline(raw);
        let topic_name = extract_topic_name(&title, &action_url);
        let (category, important) = classify_news(raw);
        let tg_link = if link.trim().is_empty() {
            format!("https://t.me/{username}")
        } else {
            link.trim().to_string()
        };
        let day_str = date_str.trim().to_string();
        let day_bucket: String = db_utc_to_wib_day(&day_str);

        let campaign_key = if !action_url.is_empty() {
            canonical_campaign_key(&action_url)
        } else {
            String::new()
        };
        let title_norm: String = title
            .to_ascii_lowercase()
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|s| !s.is_empty())
            .take(5)
            .collect::<Vec<_>>()
            .join(" ");
        let dedupe_key = if !campaign_key.is_empty() && !day_bucket.is_empty() {
            format!("u:{campaign_key}:{day_bucket}")
        } else if title_norm.len() >= 22 && !day_bucket.is_empty() {
            format!("t:{title_norm}:{day_bucket}")
        } else {
            String::new()
        };

        if !dedupe_key.is_empty() {
            if let Some(&idx) = key_to_idx.get(&dedupe_key) {
                let target = &mut merged[idx];
                let a_name = target.project_name.as_deref().unwrap_or("").to_ascii_lowercase();
                let b_name = topic_name.as_deref().unwrap_or("").to_ascii_lowercase();
                if a_name.is_empty() || b_name.is_empty() || a_name == b_name {
                    if !target.sources.iter().any(|s| s.username == username) {
                        target.sources.push(NewsSourceRef {
                            group,
                            username,
                            link: tg_link,
                            date: day_str,
                        });
                    }
                    target.reactions = target.reactions.max(reactions);
                    target.replies = target.replies.max(replies);
                    if important != 0 && target.important == 0 {
                        target.important = 1;
                    }
                    if target.action_url.is_empty() && !action_url.is_empty() {
                        target.action_url = action_url;
                    }
                    if target.project_name.is_none() && topic_name.is_some() {
                        target.project_name = topic_name;
                    }
                    if raw.len() > target.body.len() {
                        target.body = raw.to_string();
                    }
                    if target.sources.len() > 1 {
                        target.source = format!(
                            "tg:{} (+{} grup)",
                            target.sources[0].group,
                            target.sources.len() - 1
                        );
                    }
                    continue;
                }
            }
        }

        if !dedupe_key.is_empty() {
            key_to_idx.insert(dedupe_key, merged.len());
        }
        merged.push(MergedNewsItem {
            id,
            project_id: None,
            project_name: topic_name,
            source: format!("tg:{group}"),
            sources: vec![NewsSourceRef {
                group,
                username,
                link: tg_link.clone(),
                date: day_str.clone(),
            }],
            title,
            url: tg_link,
            action_url,
            body: raw.to_string(),
            category: category.to_string(),
            important,
            reactions,
            replies,
            day: day_str.clone(),
            created_at: if created_at.is_empty() {
                day_str
            } else {
                created_at
            },
        });
        if merged.len() >= 350 {
            break;
        }
    }

    *NEWS_CACHE.write().unwrap_or_else(|e| e.into_inner()) = Some(CachedNews {
        sig,
        built_at: Instant::now(),
        items: merged.clone(),
    });
    merged
}

fn filter_news_items(mut items: Vec<MergedNewsItem>, query: &str) -> Vec<MergedNewsItem> {
    let window = query_param(query, "window")
        .or_else(|| query_param(query, "range"))
        .unwrap_or_default()
        .to_ascii_lowercase();
    let cutoff = match window.as_str() {
        "24h" | "1d" => Some(Utc::now() - ChronoDuration::hours(24)),
        "1w" | "7d" => Some(Utc::now() - ChronoDuration::days(7)),
        "1m" | "30d" => Some(Utc::now() - ChronoDuration::days(30)),
        "3m" | "90d" => Some(Utc::now() - ChronoDuration::days(90)),
        _ => None,
    };
    let only_important = query_param(query, "important")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let exact_day = query_param(query, "day")
        .map(|s| s.trim().to_string())
        .filter(|s| re_is_match(&DATE_YMD_RE, s));
    let q_lower = query_param(query, "q")
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());

    items.retain(|it| {
        if only_important && it.important == 0 {
            return false;
        }
        if let Some(ref d) = exact_day {
            if db_utc_to_wib_day(&it.day) != *d && !it.day.starts_with(d) {
                return false;
            }
        }
        if let Some(cut) = cutoff {
            if let Some(dt) = parse_utc_datetime(&it.day) {
                if dt < cut {
                    return false;
                }
            }
        }
        if let Some(ref q) = q_lower {
            let hit = it.title.to_ascii_lowercase().contains(q)
                || it.body.to_ascii_lowercase().contains(q)
                || it
                    .project_name
                    .as_deref()
                    .unwrap_or("")
                    .to_ascii_lowercase()
                    .contains(q);
            if !hit {
                return false;
            }
        }
        true
    });
    items
}

fn handle_get_news(state: &AppState, sess: &Option<AuthSession>, query: &str) -> ApiResponse {
    let project_id = query_param(query, "project_id")
        .and_then(|s| parse_id(&s))
        .unwrap_or(0);
    let scope = if query_param(query, "scope").as_deref() == Some("mine") || project_id > 0 {
        "mine"
    } else {
        "public"
    };

    if scope == "public" {
        let items = filter_news_items(build_public_news(state), query);
        return ApiResponse::json(200, json!({ "items": items, "scope": "public" }))
            .with_header("cache-control", "private, max-age=30, stale-while-revalidate=120");
    }

    let Some(auth) = sess else {
        return ApiResponse::json(200, json!({ "items": [], "scope": "mine", "guest": true }));
    };

    let raw = state
        .db
        .with_read(|conn| {
            let (sql, p_opt) = if project_id > 0 {
                (
                    "SELECT n.id, n.project_id, p.name, COALESCE(n.source,''), COALESCE(n.title,''),
                            COALESCE(n.url,''), COALESCE(n.body,''), COALESCE(n.category,'other'),
                            COALESCE(n.important,0), COALESCE(n.day,''), COALESCE(n.created_at,'')
                     FROM news_items n
                     JOIN projects p ON p.id = n.project_id AND p.workspace_id = ?1
                     WHERE n.project_id = ?2 AND n.day >= date('now', '-90 days')
                     ORDER BY n.day DESC, n.id DESC LIMIT 200",
                    Some(project_id),
                )
            } else {
                (
                    "SELECT n.id, n.project_id, p.name, COALESCE(n.source,''), COALESCE(n.title,''),
                            COALESCE(n.url,''), COALESCE(n.body,''), COALESCE(n.category,'other'),
                            COALESCE(n.important,0), COALESCE(n.day,''), COALESCE(n.created_at,'')
                     FROM news_items n
                     JOIN projects p ON p.id = n.project_id AND p.status = 'active' AND p.workspace_id = ?1
                     WHERE n.day >= date('now', '-90 days')
                     ORDER BY n.day DESC, n.id DESC LIMIT 200",
                    None,
                )
            };
            let mut stmt = conn.prepare(sql)?;
            let map_row = |r: &rusqlite::Row<'_>| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, Option<i64>>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, i32>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, String>(10)?,
                ))
            };
            let collected = match p_opt {
                Some(pid) => stmt
                    .query_map(params![auth.ws_id, pid], map_row)?
                    .filter_map(|r| r.ok())
                    .collect::<Vec<_>>(),
                None => stmt
                    .query_map(params![auth.ws_id], map_row)?
                    .filter_map(|r| r.ok())
                    .collect::<Vec<_>>(),
            };
            Ok(collected)
        })
        .unwrap_or_default();

    let mut merged: Vec<MergedNewsItem> = Vec::new();
    let mut seen_keys: HashMap<String, usize> = HashMap::new();
    for (id, pid, pname, source, title, url, body, category, important, day, created_at) in raw {
        if !is_allowed_tg_source(&source) {
            continue;
        }
        let username = normalize_tg_username(if !url.is_empty() { &url } else { &source });
        let group = group_label(if !source.is_empty() { &source } else { &url });
        let dkey = format!(
            "{}:{}:{}",
            pid.unwrap_or(0),
            norm_alpha_key(&title).chars().take(40).collect::<String>(),
            day
        );
        if let Some(&idx) = seen_keys.get(&dkey) {
            let ex = &mut merged[idx];
            if !ex
                .sources
                .iter()
                .any(|s| s.group.eq_ignore_ascii_case(&group))
            {
                ex.sources.push(NewsSourceRef {
                    group,
                    username,
                    link: url,
                    date: day,
                });
            }
            if important != 0 && ex.important == 0 {
                ex.important = 1;
            }
            if body.len() > ex.body.len() {
                ex.body = body;
            }
            if ex.sources.len() > 1 {
                ex.source = format!("tg:{} (+{} grup)", ex.sources[0].group, ex.sources.len() - 1);
            }
            continue;
        }
        let action_url = resolve_best_opportunity_url(&[], &[&body, &title]);
        seen_keys.insert(dkey, merged.len());
        merged.push(MergedNewsItem {
            id,
            project_id: pid,
            project_name: pname,
            source: format!("tg:{group}"),
            sources: vec![NewsSourceRef {
                group,
                username,
                link: url.clone(),
                date: day.clone(),
            }],
            title,
            url,
            action_url,
            body,
            category,
            important,
            reactions: 0,
            replies: 0,
            day,
            created_at,
        });
    }
    let items = filter_news_items(merged, query);
    ApiResponse::json(
        200,
        json!({ "items": items.into_iter().take(100).collect::<Vec<_>>(), "scope": "mine" }),
    )
}

/* ---------------- Opportunities Master Cache & Handlers ---------------- */

fn opp_global_sig(state: &AppState) -> String {
    state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT COUNT(*), COALESCE(MAX(id),0),
                        COALESCE(SUM(CASE WHEN status='new' THEN 1 ELSE 0 END), 0),
                        COALESCE(SUM(CASE WHEN status='dismissed' THEN 1 ELSE 0 END), 0)
                 FROM opportunities",
                [],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                    ))
                },
            )
        })
        .map(|(c, m, n, d)| format!("{c}:{m}:{n}:{d}"))
        .unwrap_or_else(|_| "0:0:0:0".to_string())
}

fn compute_opps_master(state: &AppState, sig: String) -> (Vec<OppCard>, HashMap<String, i64>) {
    let _ = ensure_tg_cache(state);

    let per_day_rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT COALESCE(created_at,'') FROM opportunities WHERE created_at >= datetime('now', '-8 days')",
            )?;
            let rs = stmt.query_map([], |r| r.get::<_, String>(0))?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();
    let cutoff_day = (wib_now() - ChronoDuration::days(7))
        .format("%Y-%m-%d")
        .to_string();
    let mut per_day: HashMap<String, i64> = HashMap::new();
    for ts in per_day_rows {
        let day = db_utc_to_wib_day(&ts);
        if day >= cutoff_day {
            *per_day.entry(day).or_insert(0) += 1;
        }
    }

    let raw_rows = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, COALESCE(source,''), COALESCE(title,''), COALESCE(name,''),
                        COALESCE(url,''), COALESCE(body,''), COALESCE(tier,'C'),
                        COALESCE(reasons,''), COALESCE(effort,''), COALESCE(link,''),
                        COALESCE(created_at,''), COALESCE(funding,''), COALESCE(tokenomics,''),
                        COALESCE(x_followers,''), COALESCE(quest_type,''), COALESCE(status,'new'),
                        project_id
                 FROM opportunities
                 WHERE created_at >= datetime('now', '-120 days')
                 ORDER BY created_at DESC,
                          CASE tier WHEN 'S' THEN 0 WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END
                 LIMIT 1500",
            )?;
            let rs = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, String>(10)?,
                    r.get::<_, String>(11)?,
                    r.get::<_, String>(12)?,
                    r.get::<_, String>(13)?,
                    r.get::<_, String>(14)?,
                    r.get::<_, String>(15)?,
                    r.get::<_, Option<i64>>(16)?,
                ))
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    struct EnrichedOpp {
        id: i64,
        source: String,
        title: String,
        body: String,
        tier: String,
        reasons: String,
        effort: String,
        link: String,
        created_at: String,
        funding: String,
        tokenomics: String,
        x_followers: String,
        quest_type: String,
        status: String,
        project_id: Option<i64>,
        clean_name: String,
        resolved_url: String,
        campaign_key: String,
        brand_key: String,
        domain_stem: String,
    }

    let mut enriched: Vec<EnrichedOpp> = Vec::with_capacity(raw_rows.len());
    for (
        id,
        source,
        title,
        name,
        url,
        body,
        tier,
        reasons,
        effort,
        link,
        created_at,
        funding,
        tokenomics,
        x_followers,
        quest_type,
        status,
        project_id,
    ) in raw_rows
    {
        if !is_allowed_tg_source(&source) {
            continue;
        }
        if is_recap_or_digest(&title) || is_recap_or_digest(&body) {
            continue;
        }
        if is_closed_or_no_airdrop(&title) || is_closed_or_no_airdrop(&body) {
            continue;
        }
        if re_is_match(&MOBILE_RE, &url)
            || re_is_match(&MOBILE_RE, &title)
            || re_is_match(&MOBILE_RE, &body)
        {
            continue;
        }
        if is_generic_host_name(&name) && (url.is_empty() || is_tg_post_permalink(&url)) {
            continue;
        }
        let resolved_url = resolve_best_opportunity_url(&[&url], &[&title, &body]);
        let clean_name = clean_opportunity_name(
            &name,
            &title,
            if !resolved_url.is_empty() {
                &resolved_url
            } else {
                &url
            },
        );
        let campaign_key = is_shared_platform_campaign_url(&resolved_url)
            .unwrap_or_else(|| canonical_campaign_key(&resolved_url));
        let brand_key = brand_norm_key(&clean_name);
        let domain_stem = extract_domain_stem(&campaign_key);
        enriched.push(EnrichedOpp {
            id,
            source,
            title,
            body,
            tier,
            reasons,
            effort,
            link,
            created_at,
            funding,
            tokenomics,
            x_followers,
            quest_type,
            status,
            project_id,
            clean_name,
            resolved_url,
            campaign_key,
            brand_key,
            domain_stem,
        });
    }

    // Items with canonical campaignKey first so weak/missing-URL rows join the right URL group.
    enriched.sort_by_key(|i| if i.campaign_key.is_empty() { 1 } else { 0 });

    let mut groups: HashMap<String, Vec<usize>> = HashMap::new();
    let mut group_order: Vec<String> = Vec::new();
    let mut brand_to_gkey: HashMap<String, String> = HashMap::new();
    let mut stem_to_gkey: HashMap<String, String> = HashMap::new();

    for (idx, item) in enriched.iter().enumerate() {
        let gkey = if !item.campaign_key.is_empty() {
            let mut k = format!("url:{}", item.campaign_key);
            if !groups.contains_key(&k) && !item.brand_key.is_empty() {
                if let Some(existing_key) = brand_to_gkey.get(&item.brand_key) {
                    if existing_key.starts_with("url:") {
                        let existing_ck = groups
                            .get(existing_key)
                            .and_then(|v| v.first())
                            .map(|&ei| enriched[ei].campaign_key.as_str())
                            .unwrap_or("");
                        let both_dedicated = (item.campaign_key.starts_with("domain:")
                            || item.campaign_key.starts_with("host:"))
                            && (existing_ck.starts_with("domain:")
                                || existing_ck.starts_with("host:"));
                        if !both_dedicated {
                            k = existing_key.clone();
                        }
                    }
                }
            }
            if !item.brand_key.is_empty() {
                brand_to_gkey
                    .entry(item.brand_key.clone())
                    .or_insert_with(|| k.clone());
            }
            if !item.domain_stem.is_empty() {
                stem_to_gkey
                    .entry(item.domain_stem.clone())
                    .or_insert_with(|| k.clone());
            }
            k
        } else if !item.brand_key.is_empty() {
            let first_tok = item.brand_key.split(' ').next().unwrap_or("");
            let k = brand_to_gkey
                .get(&item.brand_key)
                .cloned()
                .or_else(|| {
                    if first_tok.len() >= 4 {
                        stem_to_gkey.get(first_tok).cloned()
                    } else {
                        None
                    }
                })
                .unwrap_or_else(|| format!("brand:{}", item.brand_key));
            brand_to_gkey
                .entry(item.brand_key.clone())
                .or_insert_with(|| k.clone());
            k
        } else {
            format!("row:{}", item.id)
        };

        if !groups.contains_key(&gkey) {
            group_order.push(gkey.clone());
        }
        groups.entry(gkey).or_default().push(idx);
    }

    // Merge groups that clearly refer to the same project (same URL/domain keys or
    // similar brand/name), so cross-group reposts become one Peluang card.
    let item_url_keys: Vec<Vec<String>> = enriched
        .iter()
        .map(|it| opp_url_keys(&it.resolved_url))
        .collect();
    let item_bucket_keys: Vec<Vec<String>> = enriched
        .iter()
        .enumerate()
        .map(|(i, it)| {
            let nm = if !it.clean_name.is_empty() {
                it.clean_name.as_str()
            } else {
                it.title.as_str()
            };
            opp_bucket_keys(nm, &item_url_keys[i])
        })
        .collect();
    let mut merged_groups: Vec<Vec<usize>> = Vec::with_capacity(group_order.len());
    let mut bucket_to_groups: HashMap<String, Vec<usize>> = HashMap::new();
    for gkey in &group_order {
        let Some(idxs) = groups.remove(gkey) else {
            continue;
        };
        let mut candidates: Vec<usize> = Vec::new();
        let mut seen_c: HashSet<usize> = HashSet::new();
        for &i in &idxs {
            for k in &item_bucket_keys[i] {
                if let Some(v) = bucket_to_groups.get(k) {
                    for &gi in v {
                        if seen_c.insert(gi) {
                            candidates.push(gi);
                        }
                    }
                }
            }
        }
        candidates.sort_unstable();
        let mut target: Option<usize> = None;
        for gi in candidates {
            let group = &merged_groups[gi];
            let matched = idxs.iter().any(|&i| {
                let ni = if !enriched[i].clean_name.is_empty() {
                    enriched[i].clean_name.as_str()
                } else {
                    enriched[i].title.as_str()
                };
                group.iter().any(|&j| {
                    let nj = if !enriched[j].clean_name.is_empty() {
                        enriched[j].clean_name.as_str()
                    } else {
                        enriched[j].title.as_str()
                    };
                    opp_names_similar(ni, nj)
                        || item_url_keys[i]
                            .iter()
                            .any(|k| item_url_keys[j].contains(k))
                })
            });
            if matched {
                target = Some(gi);
                break;
            }
        }
        let gi = match target {
            Some(t) => {
                merged_groups[t].extend(idxs.iter().copied());
                t
            }
            None => {
                merged_groups.push(idxs.clone());
                merged_groups.len() - 1
            }
        };
        for &i in &idxs {
            for k in &item_bucket_keys[i] {
                let entry = bucket_to_groups.entry(k.clone()).or_default();
                if !entry.contains(&gi) {
                    entry.push(gi);
                }
            }
        }
    }

    let tier_rank = |t: &str| match t {
        "S" => 0,
        "A" => 1,
        "B" => 2,
        "C" => 3,
        _ => 9,
    };

    let tg_guard = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
    let mut cards: Vec<OppCard> = Vec::with_capacity(merged_groups.len());

    for mut idxs in merged_groups {
        idxs.sort_by(|&a, &b| {
            let ia = &enriched[a];
            let ib = &enriched[b];
            let qa = (if !ia.resolved_url.is_empty() && !is_weak_project_url(&ia.resolved_url) {
                4
            } else {
                0
            }) + (if !clean_signal_text(&ia.funding).is_empty() {
                2
            } else {
                0
            }) + (if !ia.reasons.trim().is_empty() { 1 } else { 0 });
            let qb = (if !ib.resolved_url.is_empty() && !is_weak_project_url(&ib.resolved_url) {
                4
            } else {
                0
            }) + (if !clean_signal_text(&ib.funding).is_empty() {
                2
            } else {
                0
            }) + (if !ib.reasons.trim().is_empty() { 1 } else { 0 });
            tier_rank(&ia.tier)
                .cmp(&tier_rank(&ib.tier))
                .then_with(|| qb.cmp(&qa))
                .then_with(|| ib.created_at.cmp(&ia.created_at))
        });

        let best = &enriched[idxs[0]];
        let display_name = idxs
            .iter()
            .find_map(|&i| {
                let cn = &enriched[i].clean_name;
                if !cn.is_empty() && !is_generic_host_name(cn) {
                    Some(cn.clone())
                } else {
                    None
                }
            })
            .unwrap_or_else(|| {
                if !best.clean_name.is_empty() {
                    best.clean_name.clone()
                } else {
                    best.title.chars().take(60).collect()
                }
            });

        let mut url_refs: Vec<&str> = Vec::with_capacity(idxs.len());
        let mut body_refs: Vec<&str> = Vec::with_capacity(idxs.len() * 2);
        for &i in &idxs {
            let it = &enriched[i];
            if !it.resolved_url.is_empty() {
                url_refs.push(&it.resolved_url);
            }
            body_refs.push(&it.title);
            body_refs.push(&it.body);
        }
        let best_url = resolve_best_opportunity_url(&url_refs, &body_refs);

        let mut direct_by_chat: HashMap<String, OppSource> = HashMap::new();
        let mut chron = idxs.clone();
        chron.sort_by(|&a, &b| enriched[a].created_at.cmp(&enriched[b].created_at));
        for &i in &chron {
            let it = &enriched[i];
            let chat = normalize_tg_username(&it.source);
            direct_by_chat.entry(chat).or_insert_with(|| OppSource {
                group: group_label(&it.source),
                link: it.link.clone(),
                date: it.created_at.clone(),
            });
        }

        let strong_id = !is_weak_project_url(&best_url)
            || (!is_generic_host_name(&display_name) && brand_norm_key(&display_name).len() >= 4);
        let tg_stats = if strong_id {
            tg_guard
                .as_ref()
                .map(|c| scan_tg_3group_intel_cached(c, &display_name, &best_url))
                .unwrap_or_default()
        } else {
            Tg3GroupStats::default()
        };

        let mut direct_sources: Vec<OppSource> = direct_by_chat.into_values().collect();
        direct_sources.sort_by(|a, b| a.date.cmp(&b.date));
        let mut extra_sources: Vec<OppSource> = Vec::new();
        for g in &tg_stats.groups {
            if !direct_sources.iter().any(|d| d.group == g.group) {
                extra_sources.push(OppSource {
                    group: g.group.clone(),
                    link: g.link.clone(),
                    date: if g.first_date.is_empty() {
                        best.created_at.clone()
                    } else {
                        g.first_date.clone()
                    },
                });
            }
        }
        extra_sources.sort_by(|a, b| a.date.cmp(&b.date));
        let mut sources = direct_sources;
        sources.extend(extra_sources);

        let raw_funding = idxs
            .iter()
            .find_map(|&i| {
                let s = clean_signal_text(&enriched[i].funding);
                if s.is_empty() { None } else { Some(s) }
            })
            .unwrap_or_else(|| {
                if strong_id {
                    tg_stats.detected_funding.clone()
                } else {
                    String::new()
                }
            });
        let raw_tokenomics = idxs
            .iter()
            .find_map(|&i| {
                let s = clean_signal_text(&enriched[i].tokenomics);
                if s.is_empty() { None } else { Some(s) }
            })
            .unwrap_or_default();
        let raw_x = idxs
            .iter()
            .find_map(|&i| {
                let s = clean_signal_text(&enriched[i].x_followers);
                if s.is_empty() { None } else { Some(s) }
            })
            .unwrap_or_else(|| {
                if strong_id {
                    tg_stats.detected_x.clone()
                } else {
                    String::new()
                }
            });
        let best_reasons = idxs
            .iter()
            .find_map(|&i| {
                let s = enriched[i].reasons.trim();
                if s.is_empty() {
                    None
                } else {
                    Some(strip_em_dash(s))
                }
            })
            .unwrap_or_default();

        let combined_body = idxs
            .iter()
            .map(|&i| format!("{}\n{}", enriched[i].title, enriched[i].body))
            .collect::<Vec<_>>()
            .join("\n");
        let llm_type = idxs.iter().find_map(|&i| {
            let qt = enriched[i].quest_type.trim();
            if !qt.is_empty() && qt != "other" {
                Some(qt)
            } else {
                None
            }
        });
        let q_type = classify_opportunity(&best_url, &combined_body, llm_type);

        let has_action_url = is_valid_http_url(&best_url) && !is_tg_post_permalink(&best_url);
        let has_clear_airdrop = has_action_url
            && (re_is_match(&AIRDROP_INFO_RE, &combined_body)
                || !raw_funding.is_empty()
                || !raw_tokenomics.is_empty());
        let has_instant = detect_instant_money(&format!("{display_name}\n{combined_body}"));

        let scored = compute_composite_tier(
            &raw_funding,
            &raw_tokenomics,
            &raw_x,
            has_clear_airdrop,
            has_instant,
            &tg_stats,
            &q_type,
            &best.tier,
        );

        let display_reasons = if best_reasons.is_empty()
            || best_reasons.contains("Saran otomatis dari keyword")
            || best_reasons.contains("Sinyal otomatis dari 3 grup")
        {
            scored.reason.clone()
        } else {
            best_reasons
        };

        let ids: Vec<i64> = idxs.iter().map(|&i| enriched[i].id).collect();
        let has_new = idxs.iter().any(|&i| enriched[i].status == "new");
        let has_active = idxs
            .iter()
            .any(|&i| enriched[i].status == "new" || enriched[i].status == "adopted");
        let mentions = idxs.len().max(tg_stats.total_msgs.max(0) as usize);

        cards.push(OppCard {
            ids,
            name: display_name,
            title: strip_em_dash(&best.title),
            body: "",
            url: best_url,
            tier: scored.tier,
            tierReason: scored.reason,
            tgReplies: tg_stats.total_replies,
            effort: best.effort.clone(),
            reasons: display_reasons,
            questType: q_type,
            funding: strip_em_dash(&scored.funding),
            tokenomics: strip_em_dash(&raw_tokenomics),
            x_followers: scored.x_followers,
            firstShare: sources.first().cloned(),
            sources,
            mentions,
            created_at: best.created_at.clone(),
            adopted_name: None,
            has_new,
            has_active,
            project_id: best.project_id,
        });
    }

    cards.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then_with(|| tier_rank(a.tier).cmp(&tier_rank(b.tier)))
            .then_with(|| b.tgReplies.cmp(&a.tgReplies))
    });

    *OPPS_CACHE.write().unwrap_or_else(|e| e.into_inner()) = Some(CachedOpps {
        sig,
        built_at: Instant::now(),
        cards: cards.clone(),
        per_day: per_day.clone(),
    });
    (cards, per_day)
}

/* ---------------- Telegram -> Opportunities Ingestion (Heuristic, No LLM) ---------------- */

fn opp_host_is_shared(host: &str, reg: &str) -> bool {
    if is_shared_host_root(host, reg) {
        return true;
    }
    matches!(
        reg,
        "typeform.com"
            | "tally.so"
            | "lovable.app"
            | "jotform.com"
            | "framer.website"
            | "webflow.io"
            | "wixsite.com"
            | "substack.com"
    )
}

fn opp_url_keys(raw: &str) -> Vec<String> {
    let mut out = Vec::new();
    let s = raw.trim();
    if s.is_empty() || !is_valid_http_url(s) {
        return out;
    }
    let Some((host, path, _)) = split_url_parts(s) else {
        return out;
    };
    let h = host.strip_prefix("www.").unwrap_or(&host).to_ascii_lowercase();
    let p = path.trim_end_matches('/').to_ascii_lowercase();
    let full = format!("{h}{p}");
    if full.contains('.') {
        out.push(format!("u:{full}"));
    }
    let ck = canonical_campaign_key(s);
    // Generic "domain:..." keys collide on shared form/landing-page hosts; the d: key below handles real project domains.
    if !ck.is_empty() && !ck.starts_with("domain:") {
        out.push(format!("c:{ck}"));
    }
    let reg = registrable_domain(&h);
    if !reg.is_empty() && !opp_host_is_shared(&h, &reg) && !is_paas_suffix(&reg) {
        out.push(format!("d:{reg}"));
    }
    out
}

fn opp_brand_compact(name: &str) -> String {
    norm_alpha_key(&brand_norm_key(name))
}

fn opp_names_similar(a: &str, b: &str) -> bool {
    let x = norm_alpha_key(a);
    let y = norm_alpha_key(b);
    if x.is_empty() || y.is_empty() {
        return false;
    }
    if x == y {
        return x.len() >= 3;
    }
    let bx = opp_brand_compact(a);
    let by = opp_brand_compact(b);
    if bx.len() >= 4 && bx == by {
        return true;
    }
    let (shorter, longer) = if x.len() <= y.len() { (x, y) } else { (y, x) };
    if shorter.len() >= 8 && (longer.starts_with(&shorter) || longer.ends_with(&shorter)) {
        return true;
    }
    false
}

fn same_project_name(a: &str, b: &str) -> bool {
    let x = norm_alpha_key(a);
    let y = norm_alpha_key(b);
    x.len() >= 4 && y.len() >= 4 && (x.contains(&y) || y.contains(&x))
}

fn project_opp_matches(
    proj_name: &str,
    proj_keys: &[String],
    opp_name: &str,
    opp_keys: &[String],
) -> bool {
    opp_names_similar(proj_name, opp_name)
        || same_project_name(proj_name, opp_name)
        || proj_keys.iter().any(|k| opp_keys.contains(k))
}

struct OppMatchIdent {
    name: String,
    url_keys: Vec<String>,
}

fn build_opp_match_ident(name: &str, url: &str) -> OppMatchIdent {
    OppMatchIdent {
        name: name.to_string(),
        url_keys: opp_url_keys(url),
    }
}

fn opp_match_ident_hit(name: &str, url_keys: &[String], list: &[OppMatchIdent]) -> bool {
    list.iter().any(|it| {
        opp_names_similar(name, &it.name)
            || url_keys.iter().any(|k| it.url_keys.contains(k))
    })
}

fn opp_bucket_keys(name: &str, url_keys: &[String]) -> Vec<String> {
    let mut keys: Vec<String> = url_keys.iter().map(|k| format!("url|{k}")).collect();
    let a = norm_alpha_key(name);
    if a.len() >= 3 {
        keys.push(format!("alpha|{a}"));
        if a.len() >= 8 {
            keys.push(format!("p8|{}", &a[..8]));
            keys.push(format!("s8|{}", &a[a.len() - 8..]));
        }
    }
    let b = opp_brand_compact(name);
    if b.len() >= 4 {
        keys.push(format!("brand|{b}"));
    }
    let brand = brand_norm_key(name);
    let first = brand.split(' ').next().unwrap_or("");
    if first.len() >= 5 {
        keys.push(format!("bfirst|{first}"));
    }
    keys
}

fn hide_matching_opportunities_for_project(
    conn: &Connection,
    ws_id: i64,
    is_admin: bool,
    project_id: i64,
    project_name: &str,
    project_url: &str,
) -> rusqlite::Result<usize> {
    let pkeys = opp_url_keys(project_url);
    let rows: Vec<(i64, String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT id, COALESCE(name,''), COALESCE(url,'') FROM opportunities",
        )?;
        let rs = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        rs.filter_map(|r| r.ok()).collect()
    };
    let mut hidden = 0usize;
    for (oid, oname, ourl) in rows {
        let okeys = opp_url_keys(&ourl);
        let same = project_opp_matches(project_name, &pkeys, &oname, &okeys);
        if !same {
            continue;
        }
        conn.execute(
            "INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
             VALUES (?1, ?2, 'adopted', ?3)",
            params![ws_id, oid, project_id],
        )?;
        if is_admin {
            conn.execute(
                "UPDATE opportunities SET status = 'adopted', project_id = ?1 WHERE id = ?2",
                params![project_id, oid],
            )?;
        }
        hidden += 1;
    }
    Ok(hidden)
}

fn dismiss_matching_opportunities(
    conn: &Connection,
    ws_id: i64,
    is_admin: bool,
    opp_id: i64,
    name: &str,
    url: &str,
) -> rusqlite::Result<usize> {
    let keys = opp_url_keys(url);
    let rows: Vec<(i64, String, String)> = {
        let mut stmt = conn.prepare(
            "SELECT id, COALESCE(name,''), COALESCE(url,'') FROM opportunities",
        )?;
        let rs = stmt.query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        rs.filter_map(|r| r.ok()).collect()
    };
    let mut n = 0usize;
    for (oid, oname, ourl) in rows {
        let okeys = opp_url_keys(&ourl);
        let same = oid == opp_id
            || opp_names_similar(&oname, name)
            || keys.iter().any(|k| okeys.contains(k));
        if !same {
            continue;
        }
        conn.execute(
            "INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
             VALUES (?1, ?2, 'dismissed', NULL)",
            params![ws_id, oid],
        )?;
        if is_admin {
            if oid == opp_id {
                conn.execute(
                    "UPDATE opportunities SET status = 'dismissed' WHERE id = ?1",
                    params![oid],
                )?;
            } else {
                conn.execute(
                    "UPDATE opportunities SET status = 'dismissed' WHERE id = ?1 AND status = 'new'",
                    params![oid],
                )?;
            }
        }
        n += 1;
    }
    Ok(n)
}

fn derive_heuristic_opp_name(link: &str, text: &str) -> String {
    let headline = extract_headline(text);
    let url_name = name_from_url(link);
    let topic = extract_topic_name(&headline, link).unwrap_or_default();
    let raw = if !url_name.is_empty() && !is_generic_host_name(&url_name) {
        url_name
    } else {
        topic
    };
    let mut name = clean_opportunity_name(&raw, &headline, link);
    loop {
        let lower = name.to_ascii_lowercase();
        let mut next: Option<String> = None;
        for p in [
            "update ",
            "new ",
            "early ",
            "instant ",
            "instan ",
            "last chance for ",
            "now you can redeem ",
        ] {
            if lower.starts_with(p) {
                next = Some(name[p.len()..].trim().to_string());
                break;
            }
        }
        match next {
            Some(v) if !v.is_empty() => name = v,
            _ => break,
        }
    }
    if name.to_ascii_lowercase().ends_with(" x") {
        let cut = name.len().saturating_sub(2);
        if name.is_char_boundary(cut) {
            name.truncate(cut);
            name = name.trim_end().to_string();
        }
    }
    name.chars().take(80).collect::<String>().trim().to_string()
}

fn valid_opp_name(name: &str) -> bool {
    let n = name.trim();
    if n.chars().count() < 3 {
        return false;
    }
    let lower = n.to_ascii_lowercase();
    if let Some(rest) = lower.strip_prefix("0x") {
        if rest.len() >= 10 && rest.chars().all(|c| c.is_ascii_hexdigit()) {
            return false;
        }
    }
    let mut any_meaningful = false;
    for word in n.split_whitespace() {
        let clean: String = word
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_lowercase())
            .collect();
        if clean.is_empty() || !clean.chars().any(|c| c.is_ascii_alphabetic()) {
            continue;
        }
        if !is_generic_word(&clean) {
            any_meaningful = true;
            break;
        }
    }
    any_meaningful
}

fn is_bad_opp_link(link: &str) -> bool {
    if link.is_empty()
        || !is_valid_http_url(link)
        || is_tg_post_permalink(link)
        || is_weak_project_url(link)
        || re_is_match(&MOBILE_RE, link)
    {
        return true;
    }
    let lower = link.to_ascii_lowercase();
    lower.contains("t.me/")
        || lower.contains("telegram.me/")
        || lower.contains("telegram.dog/")
        || lower.contains("shopee.")
        || lower.contains("youtu")
        || lower.contains("discord.")
}

struct PendingTgRow {
    id: i64,
    chat: String,
    text: String,
    link: String,
}

pub(crate) fn process_pending_opportunities(state: &AppState, limit: usize) -> usize {
    if std::env::var("DISABLE_TELEGRAM").ok().as_deref() == Some("1") {
        return 0;
    }
    let _ = ensure_tg_cache(state);

    let cutoff: String = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT COALESCE(MAX(created_at), datetime('now', '-3 days')) FROM opportunities",
                [],
                |r| r.get::<_, String>(0),
            )
        })
        .unwrap_or_else(|_| "1970-01-01 00:00:00".to_string());

    let _ = state.db.with_write(|conn| {
        conn.execute(
            "UPDATE tg_messages SET processed = 1
             WHERE processed = 0
               AND lower(chat) IN ('airdropfind','airdropasc','bangpateng_airdrop')
               AND (date IS NULL OR datetime(date) < datetime(?1, '-1 hour'))",
            params![cutoff],
        )?;
        Ok(())
    });

    let msgs: Vec<PendingTgRow> = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, lower(chat), COALESCE(text,''), COALESCE(link,'')
                 FROM tg_messages
                 WHERE processed = 0
                   AND lower(chat) IN ('airdropfind','airdropasc','bangpateng_airdrop')
                   AND date IS NOT NULL
                   AND datetime(date) >= datetime(?1, '-1 hour')
                 ORDER BY datetime(date) ASC, id ASC
                 LIMIT ?2",
            )?;
            let rs = stmt.query_map(params![cutoff, limit as i64], |r| {
                Ok(PendingTgRow {
                    id: r.get(0)?,
                    chat: r.get(1)?,
                    text: r.get(2)?,
                    link: r.get(3)?,
                })
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    if msgs.is_empty() {
        return 0;
    }

    // Peluang catalog is global; "already in Garapan" is checked per workspace when serving the list.
    let existing: Vec<(String, String, String)> = state
        .db
        .with_read(|conn| {
            let mut stmt = conn.prepare(
                "SELECT COALESCE(name,''), COALESCE(url,''), COALESCE(status,'new') FROM opportunities",
            )?;
            let rs = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?;
            Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
        })
        .unwrap_or_default();

    let mut seen_links: HashSet<String> = HashSet::new();
    let mut known_opps: Vec<OppMatchIdent> = existing
        .iter()
        .filter(|(n, u, _)| !n.trim().is_empty() || !u.trim().is_empty())
        .map(|(n, u, _)| build_opp_match_ident(n, u))
        .collect();

    let mut added = 0usize;
    let mut handled_ids: Vec<i64> = Vec::new();
    {
        let tg_guard = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
        for m in &msgs {
            handled_ids.push(m.id);
            let text = m.text.trim();
            if text.is_empty()
                || m.link.is_empty()
                || is_recap_or_digest(text)
                || is_closed_or_no_airdrop(text)
                || re_is_match(&MOBILE_RE, text)
            {
                continue;
            }
            if seen_links.contains(&m.link) {
                continue;
            }
            if !re_is_match(&OPPO_GATE_RE, text) {
                continue;
            }
            let head100: String = text.chars().take(100).collect();
            if re_is_match(&SPONSOR_RE, &head100) {
                continue;
            }
            let link = resolve_best_opportunity_url(&[], &[text]);
            if is_bad_opp_link(&link) {
                continue;
            }
            let clean_name = derive_heuristic_opp_name(&link, text);
            if !valid_opp_name(&clean_name) {
                continue;
            }

            let link_keys = opp_url_keys(&link);
            if opp_match_ident_hit(&clean_name, &link_keys, &known_opps) {
                continue;
            }

            let strong_id = !is_weak_project_url(&link)
                || (!is_generic_host_name(&clean_name) && brand_norm_key(&clean_name).len() >= 4);
            let tg_stats = if strong_id {
                tg_guard
                    .as_ref()
                    .map(|c| scan_tg_3group_intel_cached(c, &clean_name, &link))
                    .unwrap_or_default()
            } else {
                Tg3GroupStats::default()
            };
            let has_clear = is_valid_http_url(&link)
                && !is_tg_post_permalink(&link)
                && re_is_match(&AIRDROP_INFO_RE, text);
            let has_instant = detect_instant_money(&format!("{clean_name}\n{text}"));
            let q_type = classify_opportunity(&link, text, None);
            let scored = compute_composite_tier(
                "",
                "",
                "",
                has_clear,
                has_instant,
                &tg_stats,
                &q_type,
                "B",
            );

            let title: String = text.chars().take(120).collect();
            let body: String = text.chars().take(700).collect();
            let source = format!("tg:{}", m.chat);
            let reasons = "Sinyal otomatis dari 3 grup Telegram - skor tier menyesuaikan komentar & kejelasan airdrop.";
            let insert_ok = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "INSERT INTO opportunities
                           (source, title, name, url, body, tier, reasons, effort, link,
                            funding, tokenomics, x_followers, quest_type, status)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, '', ?8, ?9, '', ?10, ?11, 'new')",
                        params![
                            source,
                            title,
                            clean_name,
                            link,
                            body,
                            scored.tier,
                            reasons,
                            m.link,
                            scored.funding,
                            scored.x_followers,
                            q_type,
                        ],
                    )?;
                    Ok(())
                })
                .is_ok();
            if insert_ok {
                added += 1;
                seen_links.insert(m.link.clone());
                known_opps.push(OppMatchIdent {
                    name: clean_name.clone(),
                    url_keys: link_keys,
                });
            }
        }
    }

    let _ = state.db.with_write(|conn| {
        let tx = conn.unchecked_transaction()?;
        {
            let mut st = tx.prepare("UPDATE tg_messages SET processed = 1 WHERE id = ?1")?;
            for id in &handled_ids {
                let _ = st.execute(params![id]);
            }
        }
        tx.commit()?;
        Ok(())
    });

    if added > 0 {
        invalidate_caches();
    }
    added
}

fn handle_get_opportunities(state: &AppState, sess: &Option<AuthSession>, query: &str) -> ApiResponse {
    let all = query_param(query, "all").as_deref() == Some("1");
    let sig = opp_global_sig(state);

    let (cards, per_day) = {
        let g = OPPS_CACHE.read().unwrap_or_else(|e| e.into_inner());
        if let Some(hit) = g.as_ref() {
            if hit.sig == sig && hit.built_at.elapsed() < OPP_CACHE_FRESH_TTL {
                (hit.cards.clone(), hit.per_day.clone())
            } else if hit.built_at.elapsed() < OPP_CACHE_SWR_TTL {
                // Return warm stale snapshot immediately while keeping latency tiny
                (hit.cards.clone(), hit.per_day.clone())
            } else {
                drop(g);
                compute_opps_master(state, sig)
            }
        } else {
            drop(g);
            compute_opps_master(state, sig)
        }
    };

    let mut dismissed: HashSet<i64> = HashSet::new();
    let mut proj_names: HashMap<i64, String> = HashMap::new();
    let mut ws_adopted_by_opp: HashMap<i64, i64> = HashMap::new();
    let mut ws_project_idents: Vec<OppMatchIdent> = Vec::new();

    if let Some(auth) = sess {
        let _ = state.db.with_read(|conn| {
            if let Ok(mut st) = conn.prepare(
                "SELECT opp_id, COALESCE(status,''), project_id FROM workspace_opps WHERE workspace_id = ?1",
            ) {
                if let Ok(rs) = st.query_map(params![auth.ws_id], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                    ))
                }) {
                    for (oid, st_s, pid_opt) in rs.flatten() {
                        if !all {
                            dismissed.insert(oid);
                        }
                        if st_s == "adopted" {
                            if let Some(pid) = pid_opt {
                                ws_adopted_by_opp.insert(oid, pid);
                            }
                        }
                    }
                }
            }
            if let Ok(mut st) = conn.prepare(
                "SELECT id, name, COALESCE(url,'') FROM projects WHERE workspace_id = ?1",
            ) {
                if let Ok(rs) = st.query_map(params![auth.ws_id], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                    ))
                }) {
                    for (id, n, u) in rs.flatten() {
                        if !n.trim().is_empty() || !u.trim().is_empty() {
                            ws_project_idents.push(build_opp_match_ident(&n, &u));
                        }
                        proj_names.insert(id, n);
                    }
                }
            }
            Ok(())
        });
    }

    let is_admin = sess
        .as_ref()
        .map(|s| s.ws_id == state.cfg.admin_workspace_id)
        .unwrap_or(false);

    let mut out: Vec<OppCard> = Vec::with_capacity(cards.len());
    for mut c in cards {
        if !all {
            match sess {
                None => {
                    if !c.has_active {
                        continue;
                    }
                }
                Some(_) if is_admin => {
                    if !c.has_new || (!dismissed.is_empty() && c.ids.iter().all(|id| dismissed.contains(id))) {
                        continue;
                    }
                }
                Some(_) => {
                    if !dismissed.is_empty() && c.ids.iter().all(|id| dismissed.contains(id)) {
                        continue;
                    }
                }
            }
        }
        if !all && sess.is_some() && !ws_project_idents.is_empty() {
            let c_keys = opp_url_keys(&c.url);
            if ws_project_idents.iter().any(|p| {
                project_opp_matches(&p.name, &p.url_keys, &c.name, &c_keys)
            }) {
                continue;
            }
        }
        // Strictly resolve adopted_name from THIS workspace's own projects only
        let adopted_pid = c
            .ids
            .iter()
            .find_map(|oid| ws_adopted_by_opp.get(oid).copied())
            .or(c.project_id);
        c.adopted_name = adopted_pid.and_then(|pid| proj_names.get(&pid).cloned());
        out.push(c);
    }

    ApiResponse::json(200, json!({ "opportunities": out, "perDay": per_day }))
        .with_header("cache-control", "private, max-age=30, stale-while-revalidate=120")
}

fn handle_act_opportunity(
    state: &AppState,
    auth: &AuthSession,
    opp_id: i64,
    action: &str,
    custom_name: Option<&str>,
) -> ApiResponse {
    if action != "adopt" && action != "dismiss" {
        return ApiResponse::json(400, json!({ "error": "action harus adopt atau dismiss" }));
    }

    let opp = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT COALESCE(name,''), COALESCE(title,''), COALESCE(url,''), COALESCE(body,''), COALESCE(quest_type,'')
                 FROM opportunities WHERE id = ?1",
                params![opp_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                    ))
                },
            )
            .optional()
        })
        .ok()
        .flatten();
    let Some((name, title, raw_url, body, quest_type)) = opp else {
        return ApiResponse::json(404, json!({ "error": "Peluang tidak ditemukan" }));
    };

    let resolved_url = resolve_best_opportunity_url(&[&raw_url], &[&title, &body]);
    let safe_url = if is_valid_http_url(&resolved_url) {
        resolved_url
    } else if is_valid_http_url(&raw_url) {
        raw_url.clone()
    } else {
        String::new()
    };
    let base_clean_name = clean_opportunity_name(
        &name,
        &title,
        if !safe_url.is_empty() { &safe_url } else { &raw_url },
    );

    if action == "dismiss" {
        let is_admin = auth.ws_id == state.cfg.admin_workspace_id;
        let res = state.db.with_write(|conn| {
            dismiss_matching_opportunities(
                conn,
                auth.ws_id,
                is_admin,
                opp_id,
                &base_clean_name,
                &safe_url,
            )?;
            Ok(())
        });
        if res.is_err() {
            return ApiResponse::json(500, json!({ "error": "Gagal memproses" }));
        }
        if is_admin {
            invalidate_opps_cache();
        }
        return ApiResponse::json(200, json!({ "ok": true }));
    }

    let clean_name = custom_name
        .map(|s| sanitize_text(s, MAX_NAME_LEN))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| clean_opportunity_name(&name, &title, &safe_url));
    let cat = classify_opportunity(
        &safe_url,
        &format!("{title}\n{body}"),
        if quest_type.is_empty() {
            None
        } else {
            Some(&quest_type)
        },
    );
    let parsed = parse_link(&safe_url);
    let ckey = canonical_campaign_key(&safe_url);

    let outcome = state.db.with_write(|conn| {
        let tx = conn.unchecked_transaction()?;
        // Check duplicate within THIS workspace only
        let existing_pid: Option<i64> = {
            let mut stmt = tx.prepare("SELECT id, COALESCE(url,''), COALESCE(name,'') FROM projects WHERE workspace_id = ?1")?;
            let rows = stmt.query_map(params![auth.ws_id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
            })?;
            let norm_u = safe_url.trim().trim_end_matches('/').to_ascii_lowercase();
            let norm_n = norm_alpha_key(&clean_name);
            let mut found = None;
            for (pid, pu, pn) in rows.flatten() {
                if !norm_u.is_empty() && pu.trim().trim_end_matches('/').to_ascii_lowercase() == norm_u {
                    found = Some(pid);
                    break;
                }
                if !ckey.is_empty() && canonical_campaign_key(&pu) == ckey {
                    found = Some(pid);
                    break;
                }
                if norm_n.len() >= 4 && norm_alpha_key(&pn) == norm_n {
                    found = Some(pid);
                    break;
                }
            }
            found
        };

        if let Some(pid) = existing_pid {
            tx.execute(
                "INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
                 VALUES (?1, ?2, 'adopted', ?3)",
                params![auth.ws_id, opp_id, pid],
            )?;
            hide_matching_opportunities_for_project(
                &tx,
                auth.ws_id,
                auth.ws_id == state.cfg.admin_workspace_id,
                pid,
                &clean_name,
                &safe_url,
            )?;
            tx.commit()?;
            return Ok((pid, true));
        }

        tx.execute(
            "INSERT INTO projects (workspace_id, name, url, platform, category, chains, status, notes, referral)
             VALUES (?1, ?2, ?3, ?4, ?5, '', 'active', '', '')",
            params![auth.ws_id, clean_name, safe_url, parsed.platform, cat],
        )?;
        let pid = tx.last_insert_rowid();
        tx.execute(
            "INSERT INTO tasks (project_id, title, freq, onchain, chain, link, source)
             VALUES (?1, 'Daily task', 'daily', 0, '', '', '')",
            params![pid],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO workspace_opps (workspace_id, opp_id, status, project_id)
             VALUES (?1, ?2, 'adopted', ?3)",
            params![auth.ws_id, opp_id, pid],
        )?;
        if auth.ws_id == state.cfg.admin_workspace_id {
            let _ = tx.execute(
                "UPDATE opportunities SET status = 'adopted', project_id = ?1 WHERE id = ?2",
                params![pid, opp_id],
            );
        }
        hide_matching_opportunities_for_project(
            &tx,
            auth.ws_id,
            auth.ws_id == state.cfg.admin_workspace_id,
            pid,
            &clean_name,
            &safe_url,
        )?;
        tx.commit()?;
        Ok((pid, false))
    });

    match outcome {
        Ok((pid, dup)) => {
            if auth.ws_id == state.cfg.admin_workspace_id {
                invalidate_opps_cache();
            }
            if !dup {
                let _ = sync_project_from_archive(state, auth.ws_id, pid);
            }
            if dup {
                ApiResponse::json(200, json!({ "ok": true, "project_id": pid, "category": cat, "duplicate": true }))
            } else {
                ApiResponse::json(200, json!({ "ok": true, "project_id": pid, "category": cat }))
            }
        }
        Err(_) => ApiResponse::json(500, json!({ "error": "Gagal menambahkan garapan" })),
    }
}

/* ---------------- Optional Non-Blocking Central Bot Notification ---------------- */

fn format_tg_progress_bar(done: usize, total: usize, size: usize) -> String {
    if total == 0 {
        return "▱".repeat(size);
    }
    let ratio = (done as f64 / total as f64).clamp(0.0, 1.0);
    let filled = ((ratio * size as f64).round() as usize).min(size);
    format!("{}{}", "▰".repeat(filled), "▱".repeat(size - filled))
}

fn maybe_spawn_project_notify(state: &AppState, ws_id: i64, pid: i64) {
    if std::env::var("DISABLE_TELEGRAM").ok().as_deref() == Some("1") {
        return;
    }
    if !bot::central_bot_configured(&state.cfg) {
        return;
    }
    let Some(token) = state.cfg.central_bot_token.clone() else {
        return;
    };
    let today = today_wib();
    let payload = state
        .db
        .with_read(|conn| {
            let hdr: Option<(String, String, String)> = conn
                .query_row(
                    "SELECT w.bot_token_enc, w.bot_chat_id, p.name
                     FROM workspaces w
                     JOIN projects p ON p.workspace_id = w.id
                     WHERE w.id = ?1 AND p.id = ?2",
                    params![ws_id, pid],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
            let Some((marker, chat_id, proj_name)) = hdr else {
                return Ok(None);
            };
            let mut stmt = conn.prepare(
                "SELECT t.title,
                        COALESCE(t.freq, 'daily'),
                        EXISTS(SELECT 1 FROM task_logs l WHERE l.task_id = t.id),
                        EXISTS(SELECT 1 FROM task_logs l WHERE l.task_id = t.id AND l.day = ?2)
                 FROM tasks t
                 WHERE t.project_id = ?1
                 ORDER BY t.id ASC",
            )?;
            let tasks: Vec<(String, bool)> = stmt
                .query_map(params![pid, today], |r| {
                    let title: String = r.get(0)?;
                    let freq: String = r.get(1)?;
                    let ever_done: i64 = r.get(2)?;
                    let done_today: i64 = r.get(3)?;
                    let is_done = if task_resets_daily(&freq, &title) {
                        done_today > 0
                    } else {
                        ever_done > 0
                    };
                    Ok((title, is_done))
                })?
                .filter_map(|r| r.ok())
                .collect();
            let mut days_stmt = conn.prepare(
                "SELECT DISTINCT l.day FROM task_logs l
                 JOIN tasks t ON t.id = l.task_id
                 WHERE t.project_id = ?1",
            )?;
            let days: HashSet<String> = days_stmt
                .query_map(params![pid], |r| r.get::<_, String>(0))?
                .filter_map(|r| r.ok())
                .collect();
            Ok(Some((marker, chat_id, proj_name, tasks, calc_streak(&days))))
        })
        .ok()
        .flatten();
    let Some((marker, chat_id, proj_name, tasks, streak_days)) = payload else {
        return;
    };
    if marker != CENTRAL_TOKEN_MARKER || chat_id.is_empty() || chat_id.starts_with("local_") {
        return;
    }
    let total = tasks.len();
    let done_count = tasks.iter().filter(|(_, d)| *d).count();
    let all_done = total > 0 && done_count >= total;
    let pct = if total > 0 {
        (done_count * 100) / total
    } else {
        0
    };
    let header = if all_done {
        format!("✅ <b>{}</b> · SELESAI", security::escape_html(&proj_name))
    } else {
        format!("📋 <b>{}</b> · {pct}%", security::escape_html(&proj_name))
    };
    let streak_txt = if streak_days > 0 {
        format!(" · 🔥 {streak_days}h")
    } else {
        String::new()
    };
    const TG_TEXT_LIMIT: usize = 3800;
    const SUFFIX_RESERVE: usize = 48;
    let bar = format_tg_progress_bar(done_count, total, 10);
    let mut inner = vec![format!("<code>{bar}</code> {done_count}/{total}{streak_txt}")];
    let mut shown = 0usize;
    for (title, is_done) in tasks.iter() {
        let esc_title = security::escape_html(title);
        let mut candidate_inner = inner.clone();
        if *is_done {
            candidate_inner.push(format!("🟢 <s>{esc_title}</s>"));
        } else {
            candidate_inner.push(format!("🔴 {esc_title}"));
        }
        let remaining_after = total.saturating_sub(shown + 1);
        let candidate_text = format!(
            "{header}\n<blockquote>{}</blockquote>",
            candidate_inner.join("\n")
        );
        let budget = if remaining_after > 0 {
            TG_TEXT_LIMIT.saturating_sub(SUFFIX_RESERVE)
        } else {
            TG_TEXT_LIMIT
        };
        if candidate_text.chars().count() > budget {
            break;
        }
        inner = candidate_inner;
        shown += 1;
    }
    if shown < total {
        inner.push(format!("<i>+{} task lain</i>", total - shown));
    }
    let text = format!("{header}\n<blockquote>{}</blockquote>", inner.join("\n"));
    let client = state.http_client.clone();
    tokio::spawn(async move {
        let url = format!("https://api.telegram.org/bot{token}/sendMessage");
        match client
            .post(url)
            .timeout(Duration::from_secs(5))
            .json(&json!({
                "chat_id": chat_id,
                "text": text,
                "parse_mode": "HTML",
                "disable_web_page_preview": true,
                "reply_markup": bot::persistent_reply_keyboard()
            }))
            .send()
            .await
        {
            Ok(resp) if !resp.status().is_success() => {
                eprintln!(
                    "[tg-notify] sendMessage failed: HTTP {}",
                    resp.status().as_u16()
                );
            }
            Ok(_) => {}
            Err(err) => {
                eprintln!(
                    "[tg-notify] sendMessage request failed: {}",
                    err.without_url()
                );
            }
        }
    });
}

fn maybe_spawn_task_notify(state: &AppState, ws_id: i64, tid: i64, _done: bool) {
    let pid = state
        .db
        .with_read(|conn| {
            conn.query_row(
                "SELECT t.project_id
                 FROM tasks t
                 JOIN projects p ON p.id = t.project_id
                 WHERE t.id = ?1 AND p.workspace_id = ?2",
                params![tid, ws_id],
                |r| r.get::<_, i64>(0),
            )
            .optional()
        })
        .ok()
        .flatten();
    if let Some(pid) = pid {
        maybe_spawn_project_notify(state, ws_id, pid);
    }
}

/* ---------------- Main API Dispatcher ---------------- */

#[derive(Deserialize)]
struct CreateProjectInput {
    url: Option<String>,
    name: Option<String>,
    category: Option<String>,
    notes: Option<String>,
    parent_id: Option<i64>,
    chains: Option<Value>,
}

pub async fn dispatch_api(
    state: Arc<AppState>,
    method: &str,
    path: &str,
    query: &str,
    headers: &HeaderMap,
    body: &[u8],
) -> Option<ApiResponse> {
    let state_arc = Arc::clone(&state);
    let state: &AppState = state.as_ref();
    if !path.starts_with("/api/") {
        return None;
    }

    if method == "OPTIONS" {
        return Some(
            ApiResponse {
                status: 204,
                content_type: "text/plain; charset=utf-8",
                body: Vec::new(),
                headers: Vec::new(),
            }
            .with_header("allow", "GET, POST, PATCH, PUT, DELETE, OPTIONS, HEAD"),
        );
    }

    let segs: Vec<&str> = path
        .trim_matches('/')
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    let sess = resolve_session(state, headers);

    let resp = match (method, segs.as_slice()) {
        /* -------- Auth -------- */
        ("GET", ["api", "auth", "me"]) | ("GET", ["api", "auth", "session"]) => {
            let Some(auth) = sess else {
                return Some(ApiResponse::json(
                    200,
                    json!({
                        "authenticated": false,
                        "workspace": null,
                        "stats": null,
                        "sessions": [],
                        "localMode": false
                    }),
                ));
            };
            let (projects, tasks, wallets) = state
                .db
                .with_read(|conn| {
                    let p: i64 = conn
                        .query_row(
                            "SELECT COUNT(*) FROM projects WHERE workspace_id = ?1",
                            params![auth.ws_id],
                            |r| r.get(0),
                        )
                        .unwrap_or(0);
                    let t: i64 = conn
                        .query_row(
                            "SELECT COUNT(*) FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.workspace_id = ?1",
                            params![auth.ws_id],
                            |r| r.get(0),
                        )
                        .unwrap_or(0);
                    let w: i64 = conn
                        .query_row(
                            "SELECT COUNT(*) FROM wallets WHERE workspace_id = ?1",
                            params![auth.ws_id],
                            |r| r.get(0),
                        )
                        .unwrap_or(0);
                    Ok((p, t, w))
                })
                .unwrap_or((0, 0, 0));
            let sessions = list_workspace_sessions(state, auth.ws_id, &auth.token_hash);
            ApiResponse::json(
                200,
                json!({
                    "authenticated": true,
                    "workspace": auth.workspace,
                    "stats": { "projects": projects, "tasks": tasks, "wallets": wallets },
                    "sessions": sessions,
                    "localMode": false
                }),
            )
        }
        ("GET", ["api", "auth", "devices"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let sessions = list_workspace_sessions(state, auth.ws_id, &auth.token_hash);
            ApiResponse::json(200, json!({ "sessions": sessions }))
        }
        ("POST", ["api", "auth", "tg", "start"]) => {
            let bot_username = state.cfg.central_bot_username.trim().trim_start_matches('@');
            if bot_username.is_empty() {
                return Some(ApiResponse::json(
                    503,
                    json!({ "error": "Bot pusat belum dikonfigurasi di server" }),
                ));
            }
            let nonce = random_hex(24);
            let code = random_code6();
            let expires_at = (Utc::now() + ChronoDuration::minutes(10))
                .to_rfc3339_opts(SecondsFormat::Millis, true);
            let ins = state.db.with_write(|conn| {
                let _ = conn.execute(
                    "DELETE FROM auth_nonces WHERE datetime(expires_at) < datetime('now')",
                    [],
                );
                conn.execute(
                    "INSERT INTO auth_nonces (nonce, purpose, bot_username, code, verified, used, expires_at)
                     VALUES (?1, 'tg_central_login', ?2, ?3, 0, 0, ?4)",
                    params![nonce, bot_username.to_ascii_lowercase(), code, expires_at],
                )
            });
            if ins.is_err() {
                return Some(ApiResponse::json(
                    500,
                    json!({ "error": "Gagal membuat sesi login" }),
                ));
            }
            let deep_link = format!("https://t.me/{bot_username}?start=login_{code}");
            ApiResponse::json(
                200,
                json!({
                    "ok": true,
                    "nonce": nonce,
                    "code": code,
                    "botUsername": bot_username,
                    "deepLink": deep_link,
                    "devSimulatedAvailable": false,
                    "expiresAt": expires_at
                }),
            )
        }
        ("POST", ["api", "auth", "tg", "poll"]) | ("GET", ["api", "auth", "tg", "poll"]) => {
            let val = if method == "POST" {
                parse_json_body(body)
            } else {
                Value::Null
            };
            let nonce = val
                .get("nonce")
                .and_then(Value::as_str)
                .map(str::to_string)
                .or_else(|| query_param(query, "nonce"))
                .unwrap_or_default();
            let nonce = nonce.trim();
            if nonce.is_empty() || nonce.len() > 128 {
                return Some(ApiResponse::json(
                    400,
                    json!({ "ok": false, "error": "Nonce wajib diisi" }),
                ));
            }

            // Never honor simulateStart or any auth bypass parameter
            let row = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT workspace_id, verified, used, expires_at
                         FROM auth_nonces
                         WHERE nonce = ?1 AND purpose = 'tg_central_login'",
                        params![nonce],
                        |r| {
                            Ok((
                                r.get::<_, Option<i64>>(0)?,
                                r.get::<_, i64>(1)?,
                                r.get::<_, i64>(2)?,
                                r.get::<_, String>(3)?,
                            ))
                        },
                    )
                    .optional()
                })
                .ok()
                .flatten();
            let Some((ws_id_opt, verified, used, expires_at)) = row else {
                return Some(ApiResponse::json(
                    404,
                    json!({ "ok": false, "error": "Sesi login tidak ditemukan atau sudah dipakai" }),
                ));
            };
            if used != 0 {
                return Some(ApiResponse::json(
                    404,
                    json!({ "ok": false, "error": "Sesi login tidak ditemukan atau sudah dipakai" }),
                ));
            }
            let unexpired = parse_utc_datetime(&expires_at)
                .map(|exp| exp > Utc::now())
                .unwrap_or(false);
            if !unexpired {
                return Some(ApiResponse::json(
                    400,
                    json!({ "ok": false, "expired": true, "error": "Kode login kedaluwarsa, klik Masuk lagi" }),
                ));
            }
            let Some(ws_id) = ws_id_opt.filter(|_| verified != 0) else {
                return Some(ApiResponse::json(
                    200,
                    json!({ "ok": true, "verified": false, "pending": true }),
                ));
            };

            // Atomic single-use nonce consumption enforcing verified=1, used=0, and expires_at > now
            let now_str = now_iso_ms();
            let claimed = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE auth_nonces
                         SET used = 1
                         WHERE nonce = ?1
                           AND purpose = 'tg_central_login'
                           AND used = 0
                           AND verified = 1
                           AND datetime(expires_at) > datetime(?2)",
                        params![nonce, now_str],
                    )
                })
                .unwrap_or(0);
            if claimed != 1 {
                return Some(ApiResponse::json(
                    409,
                    json!({ "ok": false, "error": "Sesi login sudah digunakan atau kedaluwarsa" }),
                ));
            }

            let Some(ws) = fetch_public_workspace(state, ws_id) else {
                return Some(ApiResponse::json(
                    404,
                    json!({ "ok": false, "error": "Akun tidak ditemukan" }),
                ));
            };
            let Ok((raw_token, _)) = create_session(state, ws_id, "tg_central", headers) else {
                return Some(ApiResponse::json(
                    500,
                    json!({ "ok": false, "error": "Gagal membuat sesi" }),
                ));
            };
            let cookie = security::make_auth_cookie(&raw_token, SESSION_TTL_SECS, state.cfg.cookie_secure);
            ApiResponse::json(
                200,
                json!({ "ok": true, "verified": true, "workspace": ws }),
            )
            .with_header("set-cookie", cookie)
        }
        ("POST", ["api", "auth", "logout"]) => {
            let val = parse_json_body(body);
            let all = val.get("scope").and_then(Value::as_str) == Some("all");
            let mut revoked = 0usize;
            if let Some(auth) = sess {
                revoked = state
                    .db
                    .with_write(|conn| {
                        if all {
                            conn.execute(
                                "DELETE FROM sessions WHERE workspace_id = ?1",
                                params![auth.ws_id],
                            )
                        } else {
                            conn.execute(
                                "DELETE FROM sessions WHERE token_hash = ?1",
                                params![auth.token_hash],
                            )
                        }
                    })
                    .unwrap_or(0);
            }
            let clear = security::make_auth_cookie("", 0, state.cfg.cookie_secure);
            if all {
                ApiResponse::json(200, json!({ "ok": true, "revoked": revoked }))
                    .with_header("set-cookie", clear)
            } else {
                ApiResponse::json(200, json!({ "ok": true })).with_header("set-cookie", clear)
            }
        }
        ("POST", ["api", "auth", "logout-all"]) => {
            let revoked = if let Some(auth) = sess {
                state
                    .db
                    .with_write(|conn| {
                        conn.execute(
                            "DELETE FROM sessions WHERE workspace_id = ?1",
                            params![auth.ws_id],
                        )
                    })
                    .unwrap_or(0)
            } else {
                0
            };
            let clear = security::make_auth_cookie("", 0, state.cfg.cookie_secure);
            ApiResponse::json(200, json!({ "ok": true, "revoked": revoked }))
                .with_header("set-cookie", clear)
        }
        ("POST", ["api", "auth", "demo-admin"]) => not_found_json(),
        ("POST", ["api", "login"]) => {
            let pin = match std::env::var("APP_PIN") {
                Ok(p) if !p.trim().is_empty() => p.trim().to_string(),
                _ => return Some(not_found_json()),
            };
            let val = parse_json_body(body);
            let input = val.get("pin").and_then(Value::as_str).unwrap_or("");
            if !security::constant_time_eq(input.as_bytes(), pin.as_bytes()) {
                return Some(ApiResponse::json(401, json!({ "error": "PIN salah" })));
            }
            let auth_tok: String = sha256_hex(&format!("at:{pin}"))
                .chars()
                .take(32)
                .collect();
            let auth_cookie =
                security::make_named_cookie("at_auth", &auth_tok, SESSION_TTL_SECS, state.cfg.cookie_secure);
            let mut resp = ApiResponse::json(200, json!({ "ok": true }))
                .with_header("set-cookie", auth_cookie);
            if fetch_public_workspace(state, state.cfg.admin_workspace_id).is_some() {
                if let Ok((raw_ws, _)) =
                    create_session(state, state.cfg.admin_workspace_id, "owner_pin", headers)
                {
                    let ws_cookie =
                        security::make_auth_cookie(&raw_ws, SESSION_TTL_SECS, state.cfg.cookie_secure);
                    resp = resp.with_header("set-cookie", ws_cookie);
                }
            }
            resp
        }
        ("POST", ["api", "auth", "magic"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Login dulu untuk membuat magic link"));
            };
            let nonce = random_hex(24);
            let expires_at = (Utc::now() + ChronoDuration::minutes(5))
                .to_rfc3339_opts(SecondsFormat::Millis, true);
            let ins = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO auth_nonces (nonce, purpose, workspace_id, verified, used, expires_at)
                     VALUES (?1, 'magic_login', ?2, 1, 0, ?3)",
                    params![nonce, auth.ws_id, expires_at],
                )
            });
            if ins.is_err() {
                return Some(ApiResponse::json(
                    500,
                    json!({ "ok": false, "error": "Gagal membuat magic link" }),
                ));
            }
            let chat_id = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT COALESCE(bot_token_enc,''), COALESCE(bot_chat_id,'') FROM workspaces WHERE id = ?1",
                        params![auth.ws_id],
                        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            let mut sent = false;
            if let Some((marker, cid)) = chat_id {
                if marker == CENTRAL_TOKEN_MARKER
                    && !cid.is_empty()
                    && !cid.starts_with("local_")
                    && bot::central_bot_configured(&state.cfg)
                {
                    let url = format!("{}/api/auth/magic?t={nonce}", state.cfg.app_url);
                    let msg = format!(
                        "🔐 <b>Magic Link Login</b>\n\nKlik untuk masuk di perangkat baru (berlaku 5 menit):\n{}",
                        security::escape_html(&url)
                    );
                    sent = bot::send_central_message(state, &cid, &msg, None)
                        .await
                        .is_ok();
                }
            }
            if !sent {
                return Some(ApiResponse::json(
                    502,
                    json!({ "ok": false, "sentToTelegram": false, "error": "Gagal mengirim Magic Link ke Telegram" }),
                ));
            }
            ApiResponse::json(
                200,
                json!({ "ok": true, "sentToTelegram": true, "expiresAt": expires_at }),
            )
        }
        ("GET", ["api", "auth", "magic"]) => {
            let token = query_param(query, "t").unwrap_or_default();
            let token = token.trim();
            if token.is_empty() || token.len() > 128 {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_missing"),
                );
            }
            let ws_id = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT workspace_id, expires_at, used FROM auth_nonces
                         WHERE nonce = ?1 AND purpose = 'magic_login'",
                        params![token],
                        |r| {
                            Ok((
                                r.get::<_, Option<i64>>(0)?,
                                r.get::<_, String>(1)?,
                                r.get::<_, i64>(2)?,
                            ))
                        },
                    )
                    .optional()
                })
                .ok()
                .flatten();
            let Some((Some(wid), exp, used)) = ws_id else {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_invalid"),
                );
            };
            if used != 0 {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_invalid"),
                );
            }
            if !parse_utc_datetime(&exp)
                .map(|e| e > Utc::now())
                .unwrap_or(false)
            {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_expired"),
                );
            }
            let now_str = now_iso_ms();
            let claimed = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE auth_nonces
                         SET used = 1
                         WHERE nonce = ?1
                           AND purpose = 'magic_login'
                           AND used = 0
                           AND verified = 1
                           AND datetime(expires_at) > datetime(?2)",
                        params![token, now_str],
                    )
                })
                .unwrap_or(0);
            if claimed != 1 {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_invalid"),
                );
            }
            let Ok((raw_token, _)) = create_session(state, wid, "magic", headers) else {
                return Some(
                    ApiResponse::text(302, "")
                        .with_header("location", "/login?err=magic_invalid"),
                );
            };
            let cookie =
                security::make_auth_cookie(&raw_token, SESSION_TTL_SECS, state.cfg.cookie_secure);
            ApiResponse::text(302, "")
                .with_header("location", "/")
                .with_header("set-cookie", cookie)
        }
        ("POST", ["api", "auth", "pair"]) => {
            let nonce = random_hex(24);
            let code = random_code6();
            let expires_at = (Utc::now() + ChronoDuration::minutes(5))
                .to_rfc3339_opts(SecondsFormat::Millis, true);
            let ins = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO auth_nonces (nonce, purpose, code, verified, used, expires_at)
                     VALUES (?1, 'pair_code', ?2, 0, 0, ?3)",
                    params![nonce, code, expires_at],
                )
            });
            if ins.is_err() {
                return Some(ApiResponse::json(500, json!({ "error": "Gagal membuat kode" })));
            }
            let formatted = format!("{}-{}", &code[..3], &code[3..]);
            ApiResponse::json(
                200,
                json!({ "ok": true, "nonce": nonce, "code": code, "formattedCode": formatted, "expiresAt": expires_at }),
            )
        }
        ("GET", ["api", "auth", "pair"]) => {
            let code: String = query_param(query, "code")
                .unwrap_or_default()
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect();
            if code.len() != 6 {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Kode harus 6 digit" }),
                ));
            }
            let row = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT nonce, workspace_id, verified, expires_at, used
                         FROM auth_nonces
                         WHERE code = ?1 AND purpose = 'pair_code'
                         ORDER BY created_at DESC LIMIT 1",
                        params![code],
                        |r| {
                            Ok((
                                r.get::<_, String>(0)?,
                                r.get::<_, Option<i64>>(1)?,
                                r.get::<_, i64>(2)?,
                                r.get::<_, String>(3)?,
                                r.get::<_, i64>(4)?,
                            ))
                        },
                    )
                    .optional()
                })
                .ok()
                .flatten();
            let Some((nonce, ws_opt, verified, exp, used)) = row else {
                return Some(ApiResponse::json(200, json!({ "ok": false, "status": "invalid" })));
            };
            if used != 0 {
                return Some(ApiResponse::json(200, json!({ "ok": false, "status": "invalid" })));
            }
            if !parse_utc_datetime(&exp)
                .map(|e| e > Utc::now())
                .unwrap_or(false)
            {
                return Some(ApiResponse::json(200, json!({ "ok": false, "status": "expired" })));
            }
            let Some(ws_id) = ws_opt.filter(|_| verified != 0) else {
                return Some(ApiResponse::json(200, json!({ "ok": true, "status": "pending" })));
            };
            let now_str = now_iso_ms();
            let claimed = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE auth_nonces
                         SET used = 1
                         WHERE nonce = ?1
                           AND purpose = 'pair_code'
                           AND used = 0
                           AND verified = 1
                           AND datetime(expires_at) > datetime(?2)",
                        params![nonce, now_str],
                    )
                })
                .unwrap_or(0);
            if claimed != 1 {
                return Some(ApiResponse::json(200, json!({ "ok": false, "status": "invalid" })));
            }
            let Some(ws) = fetch_public_workspace(state, ws_id) else {
                return Some(ApiResponse::json(200, json!({ "ok": false, "status": "invalid" })));
            };
            let Ok((raw_token, _)) = create_session(state, ws_id, "pair_code", headers) else {
                return Some(ApiResponse::json(500, json!({ "ok": false, "status": "invalid" })));
            };
            let cookie =
                security::make_auth_cookie(&raw_token, SESSION_TTL_SECS, state.cfg.cookie_secure);
            ApiResponse::json(
                200,
                json!({ "ok": true, "status": "paired", "workspace": ws }),
            )
            .with_header("set-cookie", cookie)
        }
        ("PUT", ["api", "auth", "pair"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Login dulu di perangkat ini untuk menyetujui pairing"));
            };
            let val = parse_json_body(body);
            let code: String = val
                .get("code")
                .and_then(Value::as_str)
                .unwrap_or("")
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect();
            if code.len() != 6 {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Masukkan 6 digit kode pairing" }),
                ));
            }
            let now_str = now_iso_ms();
            let updated = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE auth_nonces
                         SET verified = 1, workspace_id = ?1
                         WHERE code = ?2
                           AND purpose = 'pair_code'
                           AND used = 0
                           AND verified = 0
                           AND datetime(expires_at) > datetime(?3)",
                        params![auth.ws_id, code, now_str],
                    )
                })
                .unwrap_or(0);
            if updated == 0 {
                return Some(ApiResponse::json(
                    404,
                    json!({ "error": "Kode pairing tidak valid atau kedaluwarsa" }),
                ));
            }
            ApiResponse::json(200, json!({ "ok": true, "code": code }))
        }

        /* -------- News & Opportunities -------- */
        ("GET", ["api", "news"]) => handle_get_news(state, &sess, query),
        ("GET", ["api", "opportunities"]) => handle_get_opportunities(state, &sess, query),
        ("POST", ["api", "opportunities", id_s]) | ("PATCH", ["api", "opportunities", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Masukkan Bot Telegram dulu buat garap peluang"));
            };
            let Some(oid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let val = parse_json_body(body);
            let action = val.get("action").and_then(Value::as_str).unwrap_or("");
            let custom_name = val.get("name").and_then(Value::as_str);
            handle_act_opportunity(state, &auth, oid, action, custom_name)
        }
        ("DELETE", ["api", "opportunities", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(oid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            handle_act_opportunity(state, &auth, oid, "dismiss", None)
        }

        /* -------- Projects & Tasks -------- */
        ("GET", ["api", "projects"]) => {
            let Some(auth) = sess else {
                return Some(ApiResponse::json(
                    200,
                    json!({
                        "projects": [],
                        "streak": 0,
                        "calendar": {
                            "days": {},
                            "activeStreak": 0,
                            "bestActiveStreak": 0,
                            "totalActiveDays": 0
                        },
                        "guest": true
                    }),
                ));
            };
            let status = query_param(query, "status").unwrap_or_else(|| "active".to_string());
            let projects = build_project_views(state, auth.ws_id, &status);
            let streak = global_streak_alive(state, auth.ws_id);
            let calendar = get_workspace_calendar(state, auth.ws_id);
            ApiResponse::json(
                200,
                json!({ "projects": projects, "streak": streak, "calendar": calendar, "guest": false }),
            )
        }
        ("POST", ["api", "projects"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Masukkan Bot Telegram dulu buat nyimpan garapan"));
            };
            let Ok(input) = serde_json::from_slice::<CreateProjectInput>(body) else {
                return Some(ApiResponse::json(400, json!({ "error": "Body tidak valid" })));
            };
            let raw_url = input.url.as_deref().unwrap_or("").trim();
            let Some(safe_url) = normalize_input_url(raw_url) else {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "URL http atau https wajib diisi" }),
                ));
            };
            let parsed = parse_link(&safe_url);
            let cat = input
                .category
                .as_deref()
                .map(|s| sanitize_text(s, 32).to_ascii_lowercase())
                .filter(|s| {
                    matches!(
                        s.as_str(),
                        "testnet" | "mainnet" | "retro" | "quest" | "nft" | "waitlist" | "node" | "social" | "bot" | "other"
                    )
                })
                .unwrap_or_else(|| parsed.category.to_string());
            let notes = input
                .notes
                .as_deref()
                .map(|s| sanitize_text(s, MAX_TEXT_LEN))
                .unwrap_or_default();

            let mut parent_id: Option<i64> = None;
            let mut parent_name = String::new();
            let mut parent_chains = String::new();
            if let Some(pid) = input.parent_id {
                if pid <= 0 {
                    return Some(ApiResponse::json(400, json!({ "error": "parent_id tidak valid" })));
                }
                let parent = state
                    .db
                    .with_read(|conn| {
                        conn.query_row(
                            "SELECT id, COALESCE(name,''), COALESCE(category,''), parent_id, COALESCE(chains,'')
                             FROM projects WHERE id = ?1 AND workspace_id = ?2",
                            params![pid, auth.ws_id],
                            |r| {
                                Ok((
                                    r.get::<_, i64>(0)?,
                                    r.get::<_, String>(1)?,
                                    r.get::<_, String>(2)?,
                                    r.get::<_, Option<i64>>(3)?,
                                    r.get::<_, String>(4)?,
                                ))
                            },
                        )
                        .optional()
                    })
                    .ok()
                    .flatten();
                let Some((pr_id, pr_name, pr_cat, pr_parent, pr_chains)) = parent else {
                    return Some(ApiResponse::json(400, json!({ "error": "Garapan induk tidak ditemukan" })));
                };
                if pr_parent.is_some() {
                    return Some(ApiResponse::json(
                        400,
                        json!({ "error": "Ekosistem cuma satu level" }),
                    ));
                }
                if cat != pr_cat {
                    return Some(ApiResponse::json(
                        400,
                        json!({ "error": format!("Jenis ekosistem harus sama dengan induknya ({pr_cat})") }),
                    ));
                }
                parent_id = Some(pr_id);
                parent_name = pr_name;
                parent_chains = pr_chains;
            }

            // Dedup per workspace
            let ckey = canonical_campaign_key(&safe_url);
            let norm_u = safe_url.trim().trim_end_matches('/').to_ascii_lowercase();
            let dupe = state
                .db
                .with_read(|conn| {
                    let mut stmt = conn.prepare(
                        "SELECT id, COALESCE(name,''), COALESCE(url,'') FROM projects WHERE workspace_id = ?1",
                    )?;
                    let rs = stmt.query_map(params![auth.ws_id], |r| {
                        Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
                    })?;
                    for (id, n, u) in rs.flatten() {
                        if u.trim().trim_end_matches('/').to_ascii_lowercase() == norm_u {
                            return Ok(Some((id, n)));
                        }
                        if !ckey.is_empty() && canonical_campaign_key(&u) == ckey {
                            return Ok(Some((id, n)));
                        }
                    }
                    Ok(None)
                })
                .ok()
                .flatten();
            if let Some((dup_id, dup_name)) = dupe {
                return Some(ApiResponse::json(
                    409,
                    json!({ "error": format!("Project ini sudah ada: {dup_name}"), "projectId": dup_id }),
                ));
            }

            let default_name = if parent_id.is_some() {
                eco_name_from_url(&safe_url, &parent_name)
            } else {
                clean_opportunity_name(&parsed.name, "", &safe_url)
            };
            let final_name = input
                .name
                .as_deref()
                .map(|s| sanitize_text(s, MAX_NAME_LEN))
                .filter(|s| !s.is_empty())
                .unwrap_or(default_name);
            let chains = if parent_id.is_some() {
                parent_chains
            } else {
                match input.chains {
                    Some(Value::Array(arr)) => arr
                        .iter()
                        .filter_map(Value::as_str)
                        .map(|s| sanitize_text(s, 40))
                        .collect::<Vec<_>>()
                        .join(","),
                    Some(Value::String(s)) => sanitize_text(&s, 200),
                    _ => String::new(),
                }
            };

            let created = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO projects (workspace_id, name, url, platform, category, chains, status, notes, parent_id, referral)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'active', ?7, ?8, '')",
                    params![auth.ws_id, final_name, safe_url, parsed.platform, cat, chains, notes, parent_id],
                )?;
                Ok(conn.last_insert_rowid())
            });
            let Ok(pid) = created else {
                return Some(ApiResponse::json(
                    500,
                    json!({ "error": "Gagal menyimpan garapan" }),
                ));
            };

            let is_admin = auth.ws_id == state.cfg.admin_workspace_id;
            let hidden = state
                .db
                .with_write(|conn| {
                    hide_matching_opportunities_for_project(
                        conn,
                        auth.ws_id,
                        is_admin,
                        pid,
                        &final_name,
                        &safe_url,
                    )
                })
                .unwrap_or(0);
            if is_admin && hidden > 0 {
                invalidate_opps_cache();
            }

            let sync_res = if parent_id.is_none() {
                sync_project_from_archive(state, auth.ws_id, pid)
            } else {
                let _ = state.db.with_write(|conn| {
                    conn.execute(
                        "INSERT INTO tasks (project_id, title, freq, onchain, chain, link, source)
                         VALUES (?1, 'Daily task', 'daily', 0, '', '', '')",
                        params![pid],
                    )
                });
                ArchiveSyncResult {
                    news_added: 0,
                    tasks_added: vec!["Daily task".to_string()],
                }
            };

            let view = get_project_view(state, auth.ws_id, pid);
            let tracked = view
                .as_ref()
                .map(|v| v.oppSources.clone())
                .unwrap_or_default();
            ApiResponse::json(
                201,
                json!({
                    "project": view,
                    "trackedGroups": tracked,
                    "tasksAdded": sync_res.tasks_added
                }),
            )
        }
        ("GET", ["api", "projects", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            match get_project_view(state, auth.ws_id, pid) {
                Some(project) => ApiResponse::json(200, json!({ "project": project })),
                None => not_found_json(),
            }
        }
        ("GET", ["api", "projects", id_s, "view"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let Some(view) = get_project_view(state, auth.ws_id, pid) else {
                return Some(not_found_json());
            };
            let mut ecosystems: Vec<ProjectView> = build_project_views(state, auth.ws_id, "active")
                .into_iter()
                .filter(|p| p.parent_id == Some(pid))
                .collect();
            ecosystems.sort_by(|a, b| {
                let a_pend = a.tasks.iter().any(|t| !t.doneToday);
                let b_pend = b.tasks.iter().any(|t| !t.doneToday);
                b_pend.cmp(&a_pend).then_with(|| a.name.cmp(&b.name))
            });
            let parent = view.parent_id.and_then(|pr_id| get_project_view(state, auth.ws_id, pr_id));
            ApiResponse::json(
                200,
                json!({ "project": view, "ecosystems": ecosystems, "parent": parent }),
            )
        }
        ("PATCH", ["api", "projects", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let val = parse_json_body(body);
            let Some(obj) = val.as_object() else {
                return Some(ApiResponse::json(400, json!({ "error": "Body tidak valid" })));
            };
            let owned = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT id FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            if owned.is_none() {
                return Some(not_found_json());
            }

            let mut applied = 0usize;
            let update_res = state.db.with_write(|conn| {
                if let Some(v) = obj.get("name").and_then(Value::as_str) {
                    let s = sanitize_text(v, MAX_NAME_LEN);
                    if !s.is_empty() {
                        conn.execute(
                            "UPDATE projects SET name = ?1 WHERE id = ?2 AND workspace_id = ?3",
                            params![s, pid, auth.ws_id],
                        )?;
                        applied += 1;
                    }
                }
                if let Some(v) = obj.get("url").and_then(Value::as_str) {
                    if v.trim().is_empty() {
                        conn.execute(
                            "UPDATE projects SET url = '' WHERE id = ?1 AND workspace_id = ?2",
                            params![pid, auth.ws_id],
                        )?;
                        applied += 1;
                    } else if let Some(u) = normalize_input_url(v) {
                        conn.execute(
                            "UPDATE projects SET url = ?1 WHERE id = ?2 AND workspace_id = ?3",
                            params![u, pid, auth.ws_id],
                        )?;
                        applied += 1;
                    }
                }
                if let Some(v) = obj.get("rss_url").and_then(Value::as_str) {
                    if v.trim().is_empty() {
                        conn.execute(
                            "UPDATE projects SET rss_url = '' WHERE id = ?1 AND workspace_id = ?2",
                            params![pid, auth.ws_id],
                        )?;
                        applied += 1;
                    } else if is_valid_http_url(v) {
                        conn.execute(
                            "UPDATE projects SET rss_url = ?1 WHERE id = ?2 AND workspace_id = ?3",
                            params![v.trim(), pid, auth.ws_id],
                        )?;
                        applied += 1;
                    }
                }
                if let Some(v) = obj.get("category").and_then(Value::as_str) {
                    let c = sanitize_text(v, 32).to_ascii_lowercase();
                    if matches!(
                        c.as_str(),
                        "testnet" | "mainnet" | "retro" | "quest" | "nft" | "waitlist" | "node" | "social" | "bot" | "other"
                    ) {
                        conn.execute(
                            "UPDATE projects SET category = ?1 WHERE id = ?2 AND workspace_id = ?3",
                            params![c, pid, auth.ws_id],
                        )?;
                        applied += 1;
                    }
                }
                if let Some(v) = obj.get("chains") {
                    let cs = match v {
                        Value::Array(arr) => arr
                            .iter()
                            .filter_map(Value::as_str)
                            .map(|s| sanitize_text(s, 40))
                            .collect::<Vec<_>>()
                            .join(","),
                        Value::String(s) => sanitize_text(s, 200),
                        _ => String::new(),
                    };
                    conn.execute(
                        "UPDATE projects SET chains = ?1 WHERE id = ?2 AND workspace_id = ?3",
                        params![cs, pid, auth.ws_id],
                    )?;
                    applied += 1;
                }
                if let Some(v) = obj.get("status").and_then(Value::as_str) {
                    if ALLOWED_STATUSES.contains(&v) {
                        conn.execute(
                            "UPDATE projects SET status = ?1 WHERE id = ?2 AND workspace_id = ?3",
                            params![v, pid, auth.ws_id],
                        )?;
                        applied += 1;
                    }
                }
                if let Some(v) = obj.get("tge_date") {
                    let tge: Option<String> = match v {
                        Value::Null => None,
                        Value::String(s) if s.trim().is_empty() => None,
                        Value::String(s) => Some(sanitize_text(s, 40)),
                        _ => None,
                    };
                    conn.execute(
                        "UPDATE projects SET tge_date = ?1 WHERE id = ?2 AND workspace_id = ?3",
                        params![tge, pid, auth.ws_id],
                    )?;
                    applied += 1;
                }
                if let Some(v) = obj.get("notes").and_then(Value::as_str) {
                    conn.execute(
                        "UPDATE projects SET notes = ?1 WHERE id = ?2 AND workspace_id = ?3",
                        params![sanitize_text(v, MAX_TEXT_LEN), pid, auth.ws_id],
                    )?;
                    applied += 1;
                }
                if let Some(v) = obj.get("platform").and_then(Value::as_str) {
                    conn.execute(
                        "UPDATE projects SET platform = ?1 WHERE id = ?2 AND workspace_id = ?3",
                        params![sanitize_text(v, 32), pid, auth.ws_id],
                    )?;
                    applied += 1;
                }
                if let Some(v) = obj.get("referral").and_then(Value::as_str) {
                    conn.execute(
                        "UPDATE projects SET referral = ?1 WHERE id = ?2 AND workspace_id = ?3",
                        params![sanitize_text(v, 500), pid, auth.ws_id],
                    )?;
                    applied += 1;
                }
                Ok(())
            });
            if update_res.is_err() {
                return Some(ApiResponse::json(500, json!({ "error": "Gagal memperbarui" })));
            }
            if applied == 0 {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Tidak ada field valid" }),
                ));
            }
            let project = get_project_view(state, auth.ws_id, pid);
            ApiResponse::json(200, json!({ "project": project }))
        }
        ("DELETE", ["api", "projects", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let deleted = state
                .db
                .with_write(|conn| {
                    let tx = conn.unchecked_transaction()?;
                    let exists: i64 = tx.query_row(
                        "SELECT COUNT(*) FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get(0),
                    )?;
                    if exists == 0 {
                        return Ok(false);
                    }
                    let mut kids = Vec::new();
                    if let Ok(mut st) = tx.prepare(
                        "SELECT id FROM projects WHERE parent_id = ?1 AND workspace_id = ?2",
                    ) {
                        if let Ok(rs) = st.query_map(params![pid, auth.ws_id], |r| r.get::<_, i64>(0)) {
                            kids = rs.flatten().collect();
                        }
                    }
                    for kid in kids {
                        tx.execute("DELETE FROM news_items WHERE project_id = ?1", params![kid])?;
                        tx.execute("DELETE FROM tge_events WHERE project_id = ?1", params![kid])?;
                        tx.execute("DELETE FROM tasks WHERE project_id = ?1", params![kid])?;
                        tx.execute(
                            "DELETE FROM projects WHERE id = ?1 AND workspace_id = ?2",
                            params![kid, auth.ws_id],
                        )?;
                    }
                    tx.execute("DELETE FROM news_items WHERE project_id = ?1", params![pid])?;
                    tx.execute("DELETE FROM tge_events WHERE project_id = ?1", params![pid])?;
                    tx.execute("DELETE FROM tasks WHERE project_id = ?1", params![pid])?;
                    tx.execute(
                        "DELETE FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                    )?;
                    tx.commit()?;
                    Ok(true)
                })
                .unwrap_or(false);
            if deleted {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }
        ("POST", ["api", "projects", id_s, "rescan"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let owned = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT id FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            if owned.is_none() {
                return Some(not_found_json());
            }
            let r = sync_project_from_archive(state, auth.ws_id, pid);
            invalidate_caches();
            ApiResponse::json(
                200,
                json!({ "ok": true, "news": r.news_added, "missions": r.tasks_added.len() }),
            )
        }
        ("POST", ["api", "projects", id_s, "channel"])
        | ("PATCH", ["api", "projects", id_s, "channel"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let owned = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT id FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            if owned.is_none() {
                return Some(not_found_json());
            }
            let val = parse_json_body(body);
            let raw_ch = val
                .get("channel")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            let cleaned = normalize_tg_username(raw_ch);
            if !cleaned.is_empty() && !re_is_match(&CHANNEL_RE, &cleaned) {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Nama channel tidak valid" }),
                ));
            }
            let saved = state.db.with_write(|conn| {
                set_ws_setting(
                    conn,
                    state.cfg.admin_workspace_id,
                    auth.ws_id,
                    &format!("tg_channel:{pid}"),
                    if cleaned.is_empty() {
                        None
                    } else {
                        Some(&cleaned)
                    },
                )
            });
            if saved.is_err() {
                return Some(ApiResponse::json(500, json!({ "error": "Gagal menyimpan channel" })));
            }
            if cleaned.is_empty() {
                ApiResponse::json(200, json!({ "ok": true, "channel": null }))
            } else {
                ApiResponse::json(200, json!({ "ok": true, "channel": cleaned }))
            }
        }
        ("POST", ["api", "projects", id_s, "tasks"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let owned = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT id FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            if owned.is_none() {
                return Some(not_found_json());
            }
            let val = parse_json_body(body);
            let title = sanitize_text(val.get("title").and_then(Value::as_str).unwrap_or(""), 240);
            if title.is_empty() {
                return Some(ApiResponse::json(400, json!({ "error": "title wajib" })));
            }
            let freq_raw = val.get("freq").and_then(Value::as_str).unwrap_or("daily");
            let freq = if ALLOWED_FREQS.contains(&freq_raw) {
                freq_raw
            } else {
                "daily"
            };
            let onchain = if val.get("onchain").and_then(Value::as_bool).unwrap_or(false)
                || val.get("onchain").and_then(Value::as_i64).unwrap_or(0) != 0
            {
                1i64
            } else {
                0i64
            };
            let chain = if onchain != 0 {
                sanitize_text(val.get("chain").and_then(Value::as_str).unwrap_or(""), 40)
            } else {
                String::new()
            };
            let mut link = val
                .get("link")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| is_valid_http_url(s))
                .unwrap_or("")
                .to_string();
            let mut source = val
                .get("source")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| {
                    let l = s.to_ascii_lowercase();
                    is_valid_http_url(s) && (l.contains("t.me/") || l.contains("telegram.me/"))
                })
                .unwrap_or("")
                .to_string();
            let link_lower = link.to_ascii_lowercase();
            if link_lower.contains("t.me/") || link_lower.contains("telegram.me/") {
                if source.is_empty() {
                    source = link.clone();
                }
                link.clear();
            }

            let created = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO tasks (project_id, title, freq, onchain, chain, link, source)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![pid, title, freq, onchain, chain, link, source],
                )?;
                let tid = conn.last_insert_rowid();
                conn.query_row(
                    "SELECT id, project_id, title, freq, onchain, chain, link, source, COALESCE(created_at,'')
                     FROM tasks WHERE id = ?1",
                    params![tid],
                    |r| {
                        Ok(json!({
                            "id": r.get::<_, i64>(0)?,
                            "project_id": r.get::<_, i64>(1)?,
                            "title": r.get::<_, String>(2)?,
                            "freq": r.get::<_, String>(3)?,
                            "onchain": r.get::<_, i64>(4)?,
                            "chain": r.get::<_, String>(5)?,
                            "link": r.get::<_, String>(6)?,
                            "source": r.get::<_, String>(7)?,
                            "created_at": r.get::<_, String>(8)?
                        }))
                    },
                )
            });
            match created {
                Ok(task) => ApiResponse::json(201, json!({ "task": task })),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal menyimpan task" })),
            }
        }
        ("POST", ["api", "projects", id_s, "tasks", "toggle-all"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(pid) = parse_id(id_s) else {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "project id tidak valid" }),
                ));
            };
            let val = parse_json_body(body);
            let done = val.get("done").and_then(Value::as_bool).unwrap_or(true);
            let scope = match val.get("scope").and_then(Value::as_str).unwrap_or("all") {
                "once" => "once",
                "recurring" => "recurring",
                _ => "all",
            };
            let today = today_wib();
            let res = state.db.with_write(|conn| {
                let owned: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM projects WHERE id = ?1 AND workspace_id = ?2",
                    params![pid, auth.ws_id],
                    |r| r.get(0),
                )?;
                if owned == 0 {
                    return Ok(None);
                }
                let mut stmt = conn.prepare(
                    "SELECT id, COALESCE(freq,'daily'), COALESCE(title,'') FROM tasks WHERE project_id = ?1",
                )?;
                let tasks: Vec<(i64, String, String)> = stmt
                    .query_map(params![pid], |r| {
                        Ok((
                            r.get::<_, i64>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, String>(2)?,
                        ))
                    })?
                    .filter_map(|r| r.ok())
                    .collect();
                let total = tasks.len();
                let mut affected = 0usize;
                for (tid, freq, title) in tasks {
                    let include = match scope {
                        "once" => freq == "once",
                        "recurring" => freq != "once",
                        _ => true,
                    };
                    if !include {
                        continue;
                    }
                    affected += 1;
                    let resets_daily = task_resets_daily(&freq, &title);
                    if done {
                        if resets_daily {
                            let _ = conn.execute(
                                "INSERT OR IGNORE INTO task_logs (task_id, day, auto) VALUES (?1, ?2, 0)",
                                params![tid, today],
                            );
                        } else {
                            let _ = conn.execute(
                                "INSERT INTO task_logs (task_id, day, auto)
                                 SELECT ?1, ?2, 0
                                 WHERE NOT EXISTS (SELECT 1 FROM task_logs WHERE task_id = ?1)",
                                params![tid, today],
                            );
                        }
                    } else if !resets_daily {
                        let _ = conn.execute("DELETE FROM task_logs WHERE task_id = ?1", params![tid]);
                    } else {
                        let _ = conn.execute(
                            "DELETE FROM task_logs WHERE task_id = ?1 AND day = ?2",
                            params![tid, today],
                        );
                    }
                }
                Ok(Some((affected, total)))
            });
            match res {
                Ok(Some((affected, total))) => {
                    bump_global_streak(state, auth.ws_id);
                    if affected > 0 {
                        maybe_spawn_project_notify(state, auth.ws_id, pid);
                        spawn_progress_card_update(&state_arc, auth.ws_id);
                    }
                    ApiResponse::json(
                        200,
                        json!({ "ok": true, "done": done, "affected": affected, "total": total }),
                    )
                }
                Ok(None) => not_found_json(),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal memperbarui task" })),
            }
        }
        ("POST", ["api", "tasks", id_s, "toggle"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(tid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let today = today_wib();
            let toggled = state.db.with_write(|conn| {
                let row: Option<(i64, String, String)> = conn
                    .query_row(
                        "SELECT t.id, COALESCE(t.freq,'daily'), COALESCE(t.title,'')
                         FROM tasks t JOIN projects p ON p.id = t.project_id
                         WHERE t.id = ?1 AND p.workspace_id = ?2",
                        params![tid, auth.ws_id],
                        |r| {
                            Ok((
                                r.get::<_, i64>(0)?,
                                r.get::<_, String>(1)?,
                                r.get::<_, String>(2)?,
                            ))
                        },
                    )
                    .optional()?;
                let Some((_, freq, title)) = row else {
                    return Ok(None);
                };
                if !task_resets_daily(&freq, &title) {
                    let ever: i64 = conn.query_row(
                        "SELECT COUNT(*) FROM task_logs WHERE task_id = ?1",
                        params![tid],
                        |r| r.get(0),
                    )?;
                    if ever > 0 {
                        conn.execute("DELETE FROM task_logs WHERE task_id = ?1", params![tid])?;
                        Ok(Some(false))
                    } else {
                        conn.execute(
                            "INSERT OR IGNORE INTO task_logs (task_id, day, auto) VALUES (?1, ?2, 0)",
                            params![tid, today],
                        )?;
                        Ok(Some(true))
                    }
                } else {
                    let done_cnt: i64 = conn.query_row(
                        "SELECT COUNT(*) FROM task_logs WHERE task_id = ?1 AND day = ?2",
                        params![tid, today],
                        |r| r.get(0),
                    )?;
                    if done_cnt > 0 {
                        conn.execute(
                            "DELETE FROM task_logs WHERE task_id = ?1 AND day = ?2",
                            params![tid, today],
                        )?;
                        Ok(Some(false))
                    } else {
                        conn.execute(
                            "INSERT OR IGNORE INTO task_logs (task_id, day, auto) VALUES (?1, ?2, 0)",
                            params![tid, today],
                        )?;
                        Ok(Some(true))
                    }
                }
            });
            match toggled {
                Ok(Some(done)) => {
                    bump_global_streak(state, auth.ws_id);
                    maybe_spawn_task_notify(state, auth.ws_id, tid, done);
                    spawn_progress_card_update(&state_arc, auth.ws_id);
                    ApiResponse::json(200, json!({ "taskId": tid, "doneToday": done }))
                }
                Ok(None) => not_found_json(),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal mengubah status task" })),
            }
        }
        ("PATCH", ["api", "tasks", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(tid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let val = parse_json_body(body);
            if !val.is_object() {
                return Some(ApiResponse::json(400, json!({ "error": "Body tidak valid" })));
            }
            let updated = state.db.with_write(|conn| {
                let row: Option<(String, String, i64, String, String, String)> = conn
                    .query_row(
                        "SELECT COALESCE(t.title,''), COALESCE(t.freq,'daily'), COALESCE(t.onchain,0),
                                COALESCE(t.chain,''), COALESCE(t.link,''), COALESCE(t.source,'')
                         FROM tasks t JOIN projects p ON p.id = t.project_id
                         WHERE t.id = ?1 AND p.workspace_id = ?2",
                        params![tid, auth.ws_id],
                        |r| {
                            Ok((
                                r.get(0)?,
                                r.get(1)?,
                                r.get(2)?,
                                r.get(3)?,
                                r.get(4)?,
                                r.get(5)?,
                            ))
                        },
                    )
                    .optional()?;
                let Some((cur_title, cur_freq, cur_onchain, cur_chain, cur_link, cur_source)) = row
                else {
                    return Ok(None);
                };
                let title = val
                    .get("title")
                    .and_then(Value::as_str)
                    .map(|s| sanitize_text(s, 240))
                    .filter(|s| !s.is_empty())
                    .unwrap_or(cur_title);
                let freq = val
                    .get("freq")
                    .and_then(Value::as_str)
                    .filter(|f| ALLOWED_FREQS.contains(f))
                    .map(str::to_string)
                    .unwrap_or(cur_freq);
                let onchain = match val.get("onchain") {
                    Some(Value::Bool(b)) => if *b { 1i64 } else { 0i64 },
                    Some(Value::Number(n)) => if n.as_i64().unwrap_or(0) != 0 { 1 } else { 0 },
                    _ => cur_onchain,
                };
                let chain = match val.get("chain") {
                    Some(Value::String(s)) => sanitize_text(s, 40),
                    Some(Value::Null) => String::new(),
                    _ => cur_chain,
                };
                let link = match val.get("link").and_then(Value::as_str) {
                    Some(s) if s.trim().is_empty() => String::new(),
                    Some(s) if is_valid_http_url(s) => s.trim().to_string(),
                    _ => cur_link,
                };
                let source = match val.get("source").and_then(Value::as_str) {
                    Some(s) if s.trim().is_empty() => String::new(),
                    Some(s) if is_valid_http_url(s) => s.trim().to_string(),
                    _ => cur_source,
                };
                conn.execute(
                    "UPDATE tasks SET title = ?1, freq = ?2, onchain = ?3, chain = ?4, link = ?5, source = ?6
                     WHERE id = ?7 AND project_id IN (SELECT id FROM projects WHERE workspace_id = ?8)",
                    params![title, freq, onchain, chain, link, source, tid, auth.ws_id],
                )?;
                let task_json = conn.query_row(
                    "SELECT id, project_id, title, freq, onchain, chain, link, source, COALESCE(created_at,'')
                     FROM tasks WHERE id = ?1",
                    params![tid],
                    |r| {
                        Ok(json!({
                            "id": r.get::<_, i64>(0)?,
                            "project_id": r.get::<_, i64>(1)?,
                            "title": r.get::<_, String>(2)?,
                            "freq": r.get::<_, String>(3)?,
                            "onchain": r.get::<_, i64>(4)?,
                            "chain": r.get::<_, String>(5)?,
                            "link": r.get::<_, String>(6)?,
                            "source": r.get::<_, String>(7)?,
                            "created_at": r.get::<_, String>(8)?
                        }))
                    },
                )?;
                Ok(Some(task_json))
            });
            match updated {
                Ok(Some(task)) => ApiResponse::json(200, json!({ "task": task })),
                Ok(None) => not_found_json(),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal memperbarui task" })),
            }
        }
        ("DELETE", ["api", "tasks", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(tid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let changes = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "DELETE FROM tasks
                         WHERE id = ?1 AND project_id IN (SELECT id FROM projects WHERE workspace_id = ?2)",
                        params![tid, auth.ws_id],
                    )
                })
                .unwrap_or(0);
            if changes > 0 {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }

        /* -------- Wallets & TGE -------- */
        ("GET", ["api", "wallets"]) => {
            let etherscan = std::env::var("ETHERSCAN_API_KEY")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            let Some(auth) = sess else {
                return Some(ApiResponse::json(
                    200,
                    json!({ "wallets": [], "etherscan": false, "guest": true }),
                ));
            };
            let wallets = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare(
                        "SELECT id, COALESCE(label,''), COALESCE(address,''), workspace_id
                         FROM wallets WHERE workspace_id = ?1 ORDER BY id DESC",
                    )?;
                    let rs = st.query_map(params![auth.ws_id], |r| {
                        Ok(json!({
                            "id": r.get::<_, i64>(0)?,
                            "label": r.get::<_, String>(1)?,
                            "address": r.get::<_, String>(2)?,
                            "workspace_id": r.get::<_, i64>(3)?
                        }))
                    })?;
                    Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
                })
                .unwrap_or_default();
            ApiResponse::json(200, json!({ "wallets": wallets, "etherscan": etherscan }))
        }
        ("POST", ["api", "wallets"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Login dulu buat nyimpan wallet"));
            };
            let val = parse_json_body(body);
            let address = val.get("address").and_then(Value::as_str).unwrap_or("").trim();
            let is_evm = re_is_match(&EVM_ADDR_RE, address);
            let is_sol = re_is_match(&SOL_ADDR_RE, address);
            if !is_evm && !is_sol {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Alamat EVM (0x…) atau Solana tidak valid" }),
                ));
            }
            let stored_addr = if is_evm {
                address.to_ascii_lowercase()
            } else {
                address.to_string()
            };
            let label = sanitize_text(val.get("label").and_then(Value::as_str).unwrap_or(""), 80);
            let res = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO wallets (workspace_id, label, address) VALUES (?1, ?2, ?3)",
                    params![auth.ws_id, label, stored_addr],
                )?;
                let mut st = conn.prepare(
                    "SELECT id, COALESCE(label,''), COALESCE(address,''), workspace_id
                     FROM wallets WHERE workspace_id = ?1 ORDER BY id DESC",
                )?;
                let rs = st.query_map(params![auth.ws_id], |r| {
                    Ok(json!({
                        "id": r.get::<_, i64>(0)?,
                        "label": r.get::<_, String>(1)?,
                        "address": r.get::<_, String>(2)?,
                        "workspace_id": r.get::<_, i64>(3)?
                    }))
                })?;
                Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
            });
            match res {
                Ok(wallets) => ApiResponse::json(201, json!({ "wallets": wallets })),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal menyimpan wallet" })),
            }
        }
        ("DELETE", ["api", "wallets", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(id) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "ID tidak valid" })));
            };
            let deleted = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "DELETE FROM wallets WHERE id = ?1 AND workspace_id = ?2",
                        params![id, auth.ws_id],
                    )
                })
                .unwrap_or(0);
            if deleted > 0 {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }
        ("GET", ["api", "tge"]) => {
            let Some(auth) = sess else {
                return Some(ApiResponse::json(200, json!({ "events": [], "guest": true })));
            };
            let min_day = (wib_now() - ChronoDuration::days(1))
                .format("%Y-%m-%d")
                .to_string();
            let events = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare(
                        "SELECT t.id, t.project_id, p.name, COALESCE(t.name,''), t.tge_date,
                                COALESCE(t.note,''), COALESCE(t.source,''), COALESCE(t.url,''),
                                COALESCE(t.link,''), COALESCE(t.status,'new'), COALESCE(t.created_at,'')
                         FROM tge_events t
                         JOIN projects p ON p.id = t.project_id
                         WHERE t.status = 'new' AND p.status = 'active' AND p.workspace_id = ?1
                           AND (t.tge_date IS NULL OR t.tge_date >= ?2)
                         ORDER BY CASE WHEN t.tge_date IS NULL THEN 1 ELSE 0 END, t.tge_date ASC, t.id DESC
                         LIMIT 100",
                    )?;
                    let rs = st.query_map(params![auth.ws_id, min_day], |r| {
                        Ok(json!({
                            "id": r.get::<_, i64>(0)?,
                            "project_id": r.get::<_, Option<i64>>(1)?,
                            "project_name": r.get::<_, String>(2)?,
                            "name": r.get::<_, String>(3)?,
                            "tge_date": r.get::<_, Option<String>>(4)?,
                            "note": r.get::<_, String>(5)?,
                            "source": r.get::<_, String>(6)?,
                            "url": r.get::<_, String>(7)?,
                            "link": r.get::<_, String>(8)?,
                            "status": r.get::<_, String>(9)?,
                            "created_at": r.get::<_, String>(10)?
                        }))
                    })?;
                    Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
                })
                .unwrap_or_default();
            ApiResponse::json(200, json!({ "events": events }))
        }
        ("POST", ["api", "tge"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let val = parse_json_body(body);
            let Some(pid) = val.get("project_id").and_then(Value::as_i64).filter(|&n| n > 0) else {
                return Some(ApiResponse::json(400, json!({ "error": "project_id wajib" })));
            };
            let name = sanitize_text(val.get("name").and_then(Value::as_str).unwrap_or(""), MAX_NAME_LEN);
            if name.is_empty() {
                return Some(ApiResponse::json(400, json!({ "error": "name wajib" })));
            }
            let tge_date = val
                .get("tge_date")
                .and_then(Value::as_str)
                .map(|s| s.trim().to_string())
                .filter(|s| re_is_match(&DATE_YMD_RE, s));
            let note = sanitize_text(val.get("note").and_then(Value::as_str).unwrap_or(""), 500);
            let url = val
                .get("url")
                .and_then(Value::as_str)
                .filter(|s| is_valid_http_url(s))
                .unwrap_or("")
                .trim()
                .to_string();
            let link = val
                .get("link")
                .and_then(Value::as_str)
                .filter(|s| is_valid_http_url(s))
                .map(|s| s.trim().to_string())
                .unwrap_or_else(|| format!("manual:{}:{}", auth.ws_id, random_hex(8)));
            let owned = state
                .db
                .with_read(|conn| {
                    conn.query_row(
                        "SELECT id FROM projects WHERE id = ?1 AND workspace_id = ?2",
                        params![pid, auth.ws_id],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                })
                .ok()
                .flatten();
            if owned.is_none() {
                return Some(not_found_json());
            }
            let created = state.db.with_write(|conn| {
                conn.execute(
                    "INSERT INTO tge_events (workspace_id, project_id, name, tge_date, note, source, url, link, status)
                     VALUES (?1, ?2, ?3, ?4, ?5, 'manual', ?6, ?7, 'new')",
                    params![auth.ws_id, pid, name, tge_date, note, url, link],
                )?;
                Ok(conn.last_insert_rowid())
            });
            match created {
                Ok(id) => ApiResponse::json(201, json!({ "ok": true, "id": id })),
                Err(_) => ApiResponse::json(500, json!({ "error": "Gagal menyimpan TGE" })),
            }
        }
        ("PATCH", ["api", "tge"]) | ("PATCH", ["api", "tge", _]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let val = parse_json_body(body);
            let id_opt = segs
                .get(2)
                .and_then(|s| parse_id(s))
                .or_else(|| query_param(query, "id").and_then(|s| parse_id(&s)))
                .or_else(|| val.get("id").and_then(Value::as_i64).filter(|&n| n > 0));
            let Some(tid) = id_opt else {
                return Some(ApiResponse::json(400, json!({ "error": "id wajib" })));
            };
            let updated = state
                .db
                .with_write(|conn| {
                    let owned: i64 = conn.query_row(
                        "SELECT COUNT(*) FROM tge_events t
                         JOIN projects p ON p.id = t.project_id
                         WHERE t.id = ?1 AND p.workspace_id = ?2",
                        params![tid, auth.ws_id],
                        |r| r.get(0),
                    )?;
                    if owned == 0 {
                        return Ok(false);
                    }
                    if let Some(st) = val.get("status").and_then(Value::as_str) {
                        if matches!(st, "new" | "dismissed" | "done") {
                            let _ = conn.execute(
                                "UPDATE tge_events SET status = ?1 WHERE id = ?2",
                                params![st, tid],
                            );
                        }
                    }
                    if let Some(nt) = val.get("note").and_then(Value::as_str) {
                        let _ = conn.execute(
                            "UPDATE tge_events SET note = ?1 WHERE id = ?2",
                            params![sanitize_text(nt, 500), tid],
                        );
                    }
                    if let Some(d) = val.get("tge_date").and_then(Value::as_str) {
                        if re_is_match(&DATE_YMD_RE, d.trim()) {
                            let _ = conn.execute(
                                "UPDATE tge_events SET tge_date = ?1 WHERE id = ?2",
                                params![d.trim(), tid],
                            );
                        }
                    }
                    Ok(true)
                })
                .unwrap_or(false);
            if updated {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }
        ("DELETE", ["api", "tge"]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(tid) = query_param(query, "id").and_then(|s| parse_id(&s)) else {
                return Some(ApiResponse::json(400, json!({ "error": "id wajib" })));
            };
            let changes = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE tge_events SET status = 'dismissed'
                         WHERE id = ?1 AND project_id IN (SELECT id FROM projects WHERE workspace_id = ?2)",
                        params![tid, auth.ws_id],
                    )
                })
                .unwrap_or(0);
            if changes > 0 {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }
        ("DELETE", ["api", "tge", id_s]) => {
            let Some(auth) = sess else {
                return Some(unauth_json("Unauthorized"));
            };
            let Some(tid) = parse_id(id_s) else {
                return Some(ApiResponse::json(400, json!({ "error": "id wajib" })));
            };
            let changes = state
                .db
                .with_write(|conn| {
                    conn.execute(
                        "UPDATE tge_events SET status = 'dismissed'
                         WHERE id = ?1 AND project_id IN (SELECT id FROM projects WHERE workspace_id = ?2)",
                        params![tid, auth.ws_id],
                    )
                })
                .unwrap_or(0);
            if changes > 0 {
                ApiResponse::json(200, json!({ "ok": true }))
            } else {
                not_found_json()
            }
        }

        /* -------- On-chain Status -------- */
        ("GET", ["api", "onchain", "status"]) => {
            let Some(auth) = sess else {
                return Some(ApiResponse::json(401, json!({ "error": "unauthorized" })));
            };
            let etherscan = std::env::var("ETHERSCAN_API_KEY")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            let today = today_wib();
            let (last_run, today_auto, watched) = state
                .db
                .with_read(|conn| {
                    let lr: Option<String> = conn
                        .query_row(
                            "SELECT value FROM settings WHERE key = 'job_ok:onchain'",
                            [],
                            |r| r.get(0),
                        )
                        .optional()
                        .ok()
                        .flatten();
                    let mut ta = Vec::new();
                    if let Ok(mut st) = conn.prepare(
                        "SELECT p.name, t.title, t.chain
                         FROM task_logs tl
                         JOIN tasks t ON t.id = tl.task_id
                         JOIN projects p ON p.id = t.project_id
                         WHERE tl.auto = 1 AND tl.day = ?1 AND p.workspace_id = ?2
                         ORDER BY p.name, t.title",
                    ) {
                        if let Ok(rs) = st.query_map(params![today, auth.ws_id], |r| {
                            Ok(json!({
                                "project": r.get::<_, String>(0)?,
                                "title": r.get::<_, String>(1)?,
                                "chain": r.get::<_, String>(2)?
                            }))
                        }) {
                            ta = rs.filter_map(|r| r.ok()).collect();
                        }
                    }
                    let mut wt = Vec::new();
                    if let Ok(mut st) = conn.prepare(
                        "SELECT t.chain, COUNT(*)
                         FROM tasks t JOIN projects p ON p.id = t.project_id
                         WHERE t.onchain = 1 AND t.chain != '' AND p.status = 'active' AND p.workspace_id = ?1
                         GROUP BY t.chain",
                    ) {
                        if let Ok(rs) = st.query_map(params![auth.ws_id], |r| {
                            Ok(json!({
                                "chain": r.get::<_, String>(0)?,
                                "c": r.get::<_, i64>(1)?
                            }))
                        }) {
                            wt = rs.filter_map(|r| r.ok()).collect();
                        }
                    }
                    Ok((lr, ta, wt))
                })
                .unwrap_or((None, Vec::new(), Vec::new()));
            ApiResponse::json(
                200,
                json!({
                    "etherscan": etherscan,
                    "lastRun": last_run,
                    "todayAuto": today_auto,
                    "watched": watched
                }),
            )
        }

        /* -------- Admin / Maintenance / Cron / Telegram Test -------- */
        ("POST", ["api", "telegram", "test"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            if !bot::central_bot_configured(&state.cfg) {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "Bot pusat belum dikonfigurasi" }),
                ));
            }
            let Some(chat_id) = state.cfg.admin_chat_id.as_deref().filter(|s| !s.is_empty()) else {
                return Some(ApiResponse::json(
                    400,
                    json!({ "error": "TELEGRAM_CHAT_ID belum diisi" }),
                ));
            };
            let kind = query_param(query, "kind").unwrap_or_else(|| "plain".to_string());
            // Resolve the workspace bound to this chat so a test alert never shows another
            // workspace's data in the admin chat.
            let target_ws = state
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
                        .optional()?)
                })
                .ok()
                .flatten()
                .unwrap_or(state.cfg.admin_workspace_id);
            let (msg, checkin_empty) = match kind.as_str() {
                "digest" => (
                    Some(build_daily_digest_text(state, target_ws)),
                    false,
                ),
                "checkin" => (build_checkin_reminder_text(state, target_ws), true),
                "garapan" => (
                    Some(build_progress_card_text(state, target_ws).unwrap_or_else(|| {
                        "Belum ada garapan aktif.".to_string()
                    })),
                    false,
                ),
                "saran" => (
                    Some("Preview /peluang dari server Rust".to_string()),
                    false,
                ),
                _ => (
                    Some("\u{2705} Test dari airdrop-tracker Rust, bot nyambung".to_string()),
                    false,
                ),
            };
            let Some(msg) = msg else {
                return Some(ApiResponse::json(
                    200,
                    json!({
                        "kind": kind,
                        "ok": false,
                        "error": if checkin_empty {
                            "Semua daily task hari ini udah beres"
                        } else {
                            "Tidak ada data untuk dikirim"
                        }
                    }),
                ));
            };
            let ok = match bot::send_central_message(state, chat_id, &msg, None).await {
                Ok(()) => true,
                Err(_) => {
                    return Some(ApiResponse::json(
                        200,
                        json!({ "kind": kind, "ok": false, "error": "Gagal kirim ke Telegram" }),
                    ));
                }
            };
            ApiResponse::json(200, json!({ "kind": kind, "ok": ok }))
        }
        ("POST", ["api", "scan-archive"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            let ws_id = sess.as_ref().map(|s| s.ws_id).unwrap_or(state.cfg.admin_workspace_id);
            let pids: Vec<i64> = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare(
                        "SELECT id FROM projects WHERE workspace_id = ?1 AND status = 'active'",
                    )?;
                    let rs = st.query_map(params![ws_id], |r| r.get::<_, i64>(0))?;
                    Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
                })
                .unwrap_or_default();
            let mut news_added = 0usize;
            for pid in &pids {
                let r = sync_project_from_archive(state, ws_id, *pid);
                news_added += r.news_added;
            }
            invalidate_caches();
            ApiResponse::json(
                200,
                json!({ "ok": true, "mode": "local_archive", "projects": pids.len(), "newsAdded": news_added }),
            )
        }
        ("GET", ["api", "maintenance", "llmusage"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            let day = Utc::now().format("%Y-%m-%d").to_string();
            let key = format!("llm_usage_{day}");
            let raw = state
                .db
                .with_read(|conn| {
                    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| {
                        r.get::<_, String>(0)
                    })
                    .optional()
                })
                .ok()
                .flatten();
            let usage = raw
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .unwrap_or_else(|| json!({ "calls": 0, "ok": 0, "fail": 0 }));
            ApiResponse::json(
                200,
                json!({
                    "hari": day,
                    "calls": usage.get("calls").and_then(Value::as_i64).unwrap_or(0),
                    "ok": usage.get("ok").and_then(Value::as_i64).unwrap_or(0),
                    "fail": usage.get("fail").and_then(Value::as_i64).unwrap_or(0),
                    "catatan": "LLM diproses worker eksternal bila aktif"
                }),
            )
        }
        ("POST", ["api", "maintenance", "relink"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            let projects: Vec<(i64, String)> = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare("SELECT id, name FROM projects WHERE status = 'active'")?;
                    let rs = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
                    Ok(rs.filter_map(|r| r.ok()).collect())
                })
                .unwrap_or_default();
            let results: Vec<Value> = projects
                .into_iter()
                .map(|(id, name)| json!({ "id": id, "name": name, "linked": 0 }))
                .collect();
            ApiResponse::json(200, json!({ "ok": true, "results": results }))
        }
        ("POST", ["api", "maintenance", "retier"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            invalidate_caches();
            let _ = ensure_tg_cache(state);
            let rows = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare(
                        "SELECT id, COALESCE(name,''), COALESCE(title,''), COALESCE(body,''),
                                COALESCE(url,''), COALESCE(tier,'C'), COALESCE(funding,''),
                                COALESCE(tokenomics,''), COALESCE(x_followers,''),
                                COALESCE(quest_type,''), COALESCE(source,'')
                         FROM opportunities WHERE status = 'new'",
                    )?;
                    let rs = st.query_map([], |r| {
                        Ok((
                            r.get::<_, i64>(0)?,
                            r.get::<_, String>(1)?,
                            r.get::<_, String>(2)?,
                            r.get::<_, String>(3)?,
                            r.get::<_, String>(4)?,
                            r.get::<_, String>(5)?,
                            r.get::<_, String>(6)?,
                            r.get::<_, String>(7)?,
                            r.get::<_, String>(8)?,
                            r.get::<_, String>(9)?,
                            r.get::<_, String>(10)?,
                        ))
                    })?;
                    Ok(rs.filter_map(|r| r.ok()).collect::<Vec<_>>())
                })
                .unwrap_or_default();

            let checked = rows.len();
            let mut changed: Vec<Value> = Vec::new();
            let tg_guard = TG_INTEL_CACHE.read().unwrap_or_else(|e| e.into_inner());
            let mut updates: Vec<(i64, String, String, String)> = Vec::new();
            for (id, name, title, body_s, url, tier, funding, tokenomics, x_fol, qtype, source) in rows {
                if !is_allowed_tg_source(&source)
                    || is_recap_or_digest(&title)
                    || is_recap_or_digest(&body_s)
                    || is_closed_or_no_airdrop(&title)
                    || is_closed_or_no_airdrop(&body_s)
                {
                    continue;
                }
                let strong_id = !is_weak_project_url(&url)
                    || (!is_generic_host_name(&name) && brand_norm_key(&name).len() >= 4);
                let tg_stats = if strong_id {
                    tg_guard
                        .as_ref()
                        .map(|c| scan_tg_3group_intel_cached(c, &name, &url))
                        .unwrap_or_default()
                } else {
                    Tg3GroupStats::default()
                };
                let has_clear = is_valid_http_url(&url)
                    && !is_tg_post_permalink(&url)
                    && re_is_match(&AIRDROP_INFO_RE, &format!("{title}\n{body_s}"));
                let has_instant = detect_instant_money(&format!("{name}\n{title}\n{body_s}"));
                let scored = compute_composite_tier(
                    &funding,
                    &tokenomics,
                    &x_fol,
                    has_clear,
                    has_instant,
                    &tg_stats,
                    &qtype,
                    &tier,
                );
                let next_f = if !funding.trim().is_empty() {
                    funding.clone()
                } else if strong_id && tg_stats.groups_count > 0 {
                    scored.funding.clone()
                } else {
                    String::new()
                };
                let next_x = if !x_fol.trim().is_empty() {
                    x_fol.clone()
                } else if strong_id && tg_stats.groups_count > 0 {
                    scored.x_followers.clone()
                } else {
                    String::new()
                };
                if scored.tier != tier || next_f != funding || next_x != x_fol {
                    updates.push((id, scored.tier.to_string(), next_f, next_x));
                    if scored.tier != tier {
                        changed.push(json!({
                            "name": name,
                            "from": tier,
                            "to": scored.tier,
                            "reason": scored.reason
                        }));
                    }
                }
            }
            drop(tg_guard);
            let _ = state.db.with_write(|conn| {
                for (id, t, f, x) in updates {
                    let _ = conn.execute(
                        "UPDATE opportunities SET tier = ?1, funding = ?2, x_followers = ?3 WHERE id = ?4",
                        params![t, f, x, id],
                    );
                }
                Ok(())
            });
            invalidate_caches();
            ApiResponse::json(
                200,
                json!({ "ok": true, "checked": checked, "updated": changed.len(), "changed": changed }),
            )
        }
        ("POST", ["api", "maintenance", "sync"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            let ws_id = sess.as_ref().map(|s| s.ws_id).unwrap_or(state.cfg.admin_workspace_id);
            let pids: Vec<i64> = state
                .db
                .with_read(|conn| {
                    let mut st = conn.prepare(
                        "SELECT id FROM projects WHERE status = 'active' AND workspace_id = ?1",
                    )?;
                    let rs = st.query_map(params![ws_id], |r| r.get::<_, i64>(0))?;
                    Ok(rs.filter_map(|r| r.ok()).collect())
                })
                .unwrap_or_default();
            let mut news_added = 0usize;
            let mut tasks_added = 0usize;
            for pid in pids {
                let r = sync_project_from_archive(state, ws_id, pid);
                news_added += r.news_added;
                tasks_added += r.tasks_added.len();
            }
            invalidate_caches();
            ApiResponse::json(
                200,
                json!({
                    "ok": true,
                    "newsAdded": news_added,
                    "newsPruned": 0,
                    "tasksPruned": 0,
                    "tasksAdded": tasks_added,
                    "projects": []
                }),
            )
        }
        ("POST", ["api", "maintenance", "verifyclaims"]) => {
            if !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            ApiResponse::json(
                200,
                json!({ "ok": true, "queued": 0, "note": "Verifikasi LLM berjalan di worker eksternal" }),
            )
        }
        ("POST", ["api", "cron", "news"]) => {
            if !has_valid_cron_token(headers) && !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            invalidate_caches();
            ApiResponse::json(200, json!({ "inserted": 0, "mode": "external_worker" }))
        }
        ("POST", ["api", "cron", "onchain"]) => {
            if !has_valid_cron_token(headers) && !is_admin_session(&sess) {
                return Some(not_found_json());
            }
            ApiResponse::json(200, json!({ "checked": true, "lines": [] }))
        }
        ("GET", ["api", "tg-user", "chats"])
        | ("GET", ["api", "tg-user", "login"])
        | ("POST", ["api", "tg-user", "login"]) => not_found_json(),

        _ => return None,
    };

    Some(resp)
}
