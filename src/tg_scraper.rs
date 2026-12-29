use crate::db::DbPool;
use crate::security::AppConfig;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use grammers_client::sender::SenderPool;
use grammers_client::{Client, InvocationError, SignInError};
use grammers_session::types::{
    ChannelState, DcOption, PeerId, PeerInfo, UpdateState, UpdatesState,
};
use grammers_session::{BoxFuture, Session, SessionData};
use grammers_tl_types as tl;
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const ALLOWED_TG_GROUPS: &[(&str, &str)] = &[
    ("airdropfind", "Airdrop Finder"),
    ("bangpateng_airdrop", "BANG PATENG | AIRDROP"),
    ("airdropasc", "AIRDROP ASC"),
];
const ALLOWED_SQL_IN: &str = "'airdropfind','bangpateng_airdrop','airdropasc'";
const STALE_LOCK_SECS: u64 = 15 * 60;
const RETENTION_SECS: i64 = 365 * 24 * 3600;
const MAX_FLOOD_WAIT_SECS: u64 = 60;

static TG_SYNC_BUSY: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct PersistedSession {
    home_dc: i32,
    dc_options: Vec<DcOption>,
    peer_infos: Vec<PeerInfo>,
    updates_state: UpdatesState,
}

#[derive(Debug)]
struct JsonSessionError(String);

impl std::fmt::Display for JsonSessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0)
    }
}

impl std::error::Error for JsonSessionError {}

struct JsonSession {
    path: PathBuf,
    data: Mutex<SessionData>,
}

impl JsonSession {
    fn load_or_default(path: PathBuf) -> Result<Self, String> {
        let mut data = SessionData::default();
        if path.exists() {
            let raw = fs::read_to_string(&path).map_err(|e| format!("gagal baca session: {e}"))?;
            let persisted: PersistedSession =
                serde_json::from_str(&raw).map_err(|e| format!("format session rusak: {e}"))?;
            if persisted.home_dc > 0 {
                data.home_dc = persisted.home_dc;
            }
            for dc in persisted.dc_options {
                data.dc_options.insert(dc.id, dc);
            }
            for peer in persisted.peer_infos {
                data.peer_infos.insert(peer.id(), peer);
            }
            data.updates_state = persisted.updates_state;
        }
        Ok(Self {
            path,
            data: Mutex::new(data),
        })
    }

    fn save(&self) -> Result<(), String> {
        let snapshot = {
            let guard = self
                .data
                .lock()
                .map_err(|_| "session lock poisoned".to_string())?;
            PersistedSession {
                home_dc: guard.home_dc,
                dc_options: guard.dc_options.values().cloned().collect(),
                peer_infos: guard.peer_infos.values().cloned().collect(),
                updates_state: guard.updates_state.clone(),
            }
        };

        if let Some(parent) = self.path.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("gagal buat folder session: {e}"))?;
            }
        }

        let json = serde_json::to_vec(&snapshot)
            .map_err(|e| format!("gagal encode session: {e}"))?;
        let tmp = self.path.with_extension("session.tmp");

        {
            let mut opts = OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut f = opts
                .open(&tmp)
                .map_err(|e| format!("gagal tulis session sementara: {e}"))?;
            f.write_all(&json)
                .map_err(|e| format!("gagal simpan data session: {e}"))?;
            let _ = f.sync_all();
        }

        fs::rename(&tmp, &self.path).map_err(|e| {
            let _ = fs::remove_file(&tmp);
            format!("gagal aktifkan file session: {e}")
        })?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.path, fs::Permissions::from_mode(0o600));
        }

        Ok(())
    }

    fn lock_data(&self) -> Result<std::sync::MutexGuard<'_, SessionData>, JsonSessionError> {
        self.data
            .lock()
            .map_err(|_| JsonSessionError("session lock poisoned".to_string()))
    }
}

impl Session for JsonSession {
    type Error = JsonSessionError;

    fn home_dc_id(&self) -> Result<i32, Self::Error> {
        Ok(self.lock_data()?.home_dc)
    }

    fn set_home_dc_id(&self, dc_id: i32) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            self.lock_data()?.home_dc = dc_id;
            Ok(())
        })
    }

    fn dc_option(&self, dc_id: i32) -> Result<Option<DcOption>, Self::Error> {
        Ok(self.lock_data()?.dc_options.get(&dc_id).cloned())
    }

    fn set_dc_option(&self, dc_option: &DcOption) -> BoxFuture<'_, Result<(), Self::Error>> {
        let dc_option = dc_option.clone();
        Box::pin(async move {
            self.lock_data()?.dc_options.insert(dc_option.id, dc_option);
            Ok(())
        })
    }

    fn peer(&self, peer: PeerId) -> BoxFuture<'_, Result<Option<PeerInfo>, Self::Error>> {
        Box::pin(async move { Ok(self.lock_data()?.peer_infos.get(&peer).cloned()) })
    }

    fn cache_peer(&self, peer: PeerInfo) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            self.lock_data()?
                .peer_infos
                .entry(peer.id())
                .or_insert_with(|| peer.clone())
                .extend_info(&peer);
            Ok(())
        })
    }

    fn updates_state(&self) -> BoxFuture<'_, Result<UpdatesState, Self::Error>> {
        Box::pin(async move { Ok(self.lock_data()?.updates_state.clone()) })
    }

    fn set_update_state(
        &self,
        update: UpdateState,
    ) -> BoxFuture<'_, Result<(), Self::Error>> {
        Box::pin(async move {
            let mut data = self.lock_data()?;
            match update {
                UpdateState::All(updates_state) => {
                    data.updates_state = updates_state;
                }
                UpdateState::Primary { pts, date, seq } => {
                    data.updates_state.pts = pts;
                    data.updates_state.date = date;
                    data.updates_state.seq = seq;
                }
                UpdateState::Secondary { qts } => {
                    data.updates_state.qts = qts;
                }
                UpdateState::Channel { id, pts } => {
                    data.updates_state.channels.retain(|c| c.id != id);
                    data.updates_state.channels.push(ChannelState { id, pts });
                }
            }
            Ok(())
        })
    }
}

struct LockGuard {
    path: PathBuf,
    pid: u32,
}

impl LockGuard {
    fn acquire(path: PathBuf) -> Option<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                let _ = fs::create_dir_all(parent);
            }
        }
        let pid = std::process::id();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        for _ in 0..2 {
            match OpenOptions::new().write(true).create_new(true).open(&path) {
                Ok(mut f) => {
                    let payload = serde_json::json!({ "pid": pid, "startedAt": now });
                    let _ = f.write_all(payload.to_string().as_bytes());
                    return Some(Self { path, pid });
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                    let is_stale = fs::read_to_string(&path)
                        .ok()
                        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
                        .and_then(|v| v.get("startedAt").and_then(|x| x.as_u64()))
                        .map(|ts| now.saturating_sub(ts) > STALE_LOCK_SECS)
                        .unwrap_or_else(|| {
                            fs::metadata(&path)
                                .and_then(|m| m.modified())
                                .ok()
                                .and_then(|mt| SystemTime::now().duration_since(mt).ok())
                                .map(|d| d.as_secs() > STALE_LOCK_SECS)
                                .unwrap_or(false)
                        });
                    if is_stale {
                        let _ = fs::remove_file(&path);
                        continue;
                    }
                    return None;
                }
                Err(_) => return None,
            }
        }
        None
    }
}

impl Drop for LockGuard {
    fn drop(&mut self) {
        let same_pid = fs::read_to_string(&self.path)
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
            .and_then(|v| v.get("pid").and_then(|x| x.as_u64()))
            .map(|p| p == self.pid as u64)
            .unwrap_or(false);
        if same_pid {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn db_parent_dir(db_path: &str) -> PathBuf {
    let p = Path::new(db_path)
        .parent()
        .unwrap_or_else(|| Path::new("data"));
    if p.as_os_str().is_empty() {
        PathBuf::from("data")
    } else {
        p.to_path_buf()
    }
}

pub fn session_path_for(cfg: &AppConfig) -> PathBuf {
    if let Ok(custom) = std::env::var("TG_SESSION_PATH") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    db_parent_dir(&cfg.db_path).join("tg-grammers.session")
}

pub fn session_exists(cfg: &AppConfig) -> bool {
    session_path_for(cfg).is_file()
}

pub fn telegram_disabled() -> bool {
    std::env::var("DISABLE_TELEGRAM")
        .ok()
        .map(|v| v.trim() == "1")
        .unwrap_or(false)
}

fn load_env_value(key: &str) -> Option<String> {
    if let Ok(v) = std::env::var(key) {
        let trimmed = v.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    for env_file in [".env.local", "/home/ubuntu/airdrop-tracker/.env.local"] {
        let Ok(raw) = fs::read_to_string(env_file) else {
            continue;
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
            if k.trim() != key {
                continue;
            }
            let mut val = v.trim();
            if val.len() >= 2
                && ((val.starts_with('"') && val.ends_with('"'))
                    || (val.starts_with('\'') && val.ends_with('\'')))
            {
                val = &val[1..val.len() - 1];
            }
            if !val.is_empty() {
                return Some(val.to_string());
            }
        }
    }
    None
}

fn load_tg_api_creds() -> Option<(i32, String)> {
    let api_id = load_env_value("TG_API_ID")?.parse::<i32>().ok()?;
    let api_hash = load_env_value("TG_API_HASH")?;
    if api_id <= 0 || api_hash.is_empty() {
        return None;
    }
    Some((api_id, api_hash))
}

fn prompt_line(label: &str) -> Result<String, String> {
    print!("{label}");
    let _ = io::stdout().flush();
    let stdin = io::stdin();
    let mut line = String::new();
    stdin
        .lock()
        .read_line(&mut line)
        .map_err(|e| format!("gagal baca input: {e}"))?;
    Ok(line.trim().to_string())
}

pub async fn run_login_cli(cfg: &AppConfig) -> Result<(), String> {
    if telegram_disabled() {
        return Err("DISABLE_TELEGRAM=1 aktif, matiin dulu buat login".to_string());
    }
    let Some((api_id, api_hash)) = load_tg_api_creds() else {
        return Err("TG_API_ID atau TG_API_HASH belum diset di env atau .env.local".to_string());
    };
    let sess_path = session_path_for(cfg);
    let session = Arc::new(JsonSession::load_or_default(sess_path.clone())?);
    let pool = SenderPool::new(Arc::clone(&session), api_id);
    let runner_handle = tokio::spawn(pool.runner.run());
    let client = Client::new(pool.handle);

    let outcome = async {
        if client
            .is_authorized()
            .await
            .map_err(|e| format!("gagal cek status login: {e}"))?
        {
            println!(
                "[tg-login] session sudah aktif di {}",
                sess_path.display()
            );
            session.save()?;
            return Ok(());
        }

        let phone = prompt_line("Masukkan nomor Telegram (contoh +62812...): ")?;
        if phone.is_empty() {
            return Err("nomor Telegram kosong".to_string());
        }

        let token = client
            .request_login_code(&phone, &api_hash)
            .await
            .map_err(|e| format!("gagal kirim kode OTP: {e}"))?;

        let code = prompt_line("Masukkan kode OTP dari Telegram: ")?;
        if code.is_empty() {
            return Err("kode OTP kosong".to_string());
        }

        match client.sign_in(&token, &code).await {
            Ok(user) => {
                println!(
                    "[tg-login] berhasil login sebagai {}",
                    user.first_name().unwrap_or("akun")
                );
            }
            Err(SignInError::PasswordRequired(pw_token)) => {
                if let Some(hint) = pw_token.hint() {
                    if !hint.is_empty() {
                        println!("Hint 2FA: {hint}");
                    }
                }
                let pw = prompt_line("Masukkan password 2FA Telegram: ")?;
                client
                    .check_password(pw_token, pw.as_bytes())
                    .await
                    .map_err(|e| format!("login 2FA gagal: {e}"))?;
                println!("[tg-login] berhasil login dengan 2FA");
            }
            Err(e) => {
                return Err(format!("login gagal: {e}"));
            }
        }

        session.save()?;
        println!("[tg-login] session tersimpan aman di {}", sess_path.display());
        Ok(())
    }
    .await;

    drop(client);
    runner_handle.abort();
    let _ = runner_handle.await;
    outcome
}

struct CollectedMsg {
    chat: String,
    chat_title: String,
    text: String,
    link: String,
    date_ts: i64,
    date_sql: String,
    reactions: i64,
    replies: i64,
}

static URL_RE: LazyLock<Option<Regex>> = LazyLock::new(|| Regex::new(r"https?://\S+").ok());

static NEWS_CATEGORY_RULES: LazyLock<Vec<(&'static str, Option<Regex>)>> = LazyLock::new(|| {
    [
        ("tge", r"(?i)\b(tge|token generation|genesis sale|launchpool)\b"),
        ("snapshot", r"(?i)\bsnapshot\b"),
        ("mainnet", r"(?i)\bmainnet( launch| beta| live| migration)?\b"),
        ("listing", r"(?i)\b(listing|lists? \$|will list|perpetual)\b"),
        ("claim", r"(?i)\b(claim|airdrop (is )?live|airdrop open|check eligibility)\b"),
        ("deadline", r"(?i)\b(deadline|last chance|ends? (in|on)|closes?)\b"),
        (
            "tokenomics",
            r"(?i)\b(tokenomics|token allocation|supply|allocation|emission|vesting|unlock schedule|airdrop %)\b",
        ),
        (
            "funding",
            r"(?i)\b(raised|funding|seed round|series [abc]|investment|led by|strategic round)\b",
        ),
    ]
    .into_iter()
    .map(|(cat, pat)| (cat, Regex::new(pat).ok()))
    .collect()
});

static IMPORTANT_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(tge|snapshot|mainnet|listing|claim|deadline|bybit|okx|kucoin|gate\.io|bitget|tutup|allocation|airdrop (?:is )?live|eligibility)\b",
    )
    .ok()
});

static SERVICE_RE: LazyLock<Option<Regex>> =
    LazyLock::new(|| Regex::new(r"(?i)^Channel (created|name was changed)").ok());

static RECAP_RE: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(daily\s+recap|mint\s+today|weekly\s+recap|rangkuman\s+hari|recap\s+hari\s+ini|rekap\s+garapan)\b",
    )
    .ok()
});

fn clean_title(text: &str) -> String {
    let Some(url_re) = URL_RE.as_ref() else {
        return text.trim().chars().take(120).collect();
    };
    let stripped = url_re.replace_all(text, " ");
    stripped
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(120)
        .collect()
}

fn classify_news_category(text: &str) -> &'static str {
    for (cat, re) in NEWS_CATEGORY_RULES.iter() {
        if re.as_ref().is_some_and(|re| re.is_match(text)) {
            return *cat;
        }
    }
    "other"
}

fn is_important(text: &str) -> bool {
    IMPORTANT_RE
        .as_ref()
        .is_some_and(|re| re.is_match(text))
}

fn is_recap_or_service(text: &str) -> bool {
    if text.chars().count() < 55 {
        return true;
    }
    if SERVICE_RE
        .as_ref()
        .is_some_and(|re| re.is_match(text))
    {
        return true;
    }
    let head: String = text.chars().take(260).collect();
    RECAP_RE.as_ref().is_some_and(|re| re.is_match(&head))
}

fn to_wib_day(unix_secs: i64) -> String {
    DateTime::<Utc>::from_timestamp(unix_secs, 0)
        .map(|dt| (dt + ChronoDuration::hours(7)).format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| (Utc::now() + ChronoDuration::hours(7)).format("%Y-%m-%d").to_string())
}

fn to_sql_utc(unix_secs: i64) -> String {
    DateTime::<Utc>::from_timestamp(unix_secs, 0)
        .map(|dt| dt.format("%Y-%m-%d %H:%M:%S").to_string())
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d %H:%M:%S").to_string())
}

fn extract_reactions_and_replies(raw: &tl::enums::Message) -> (i64, i64, bool) {
    match raw {
        tl::enums::Message::Message(m) => {
            let reactions = m
                .reactions
                .as_ref()
                .map(|r| match r {
                    tl::enums::MessageReactions::Reactions(rx) => rx
                        .results
                        .iter()
                        .map(|item| match item {
                            tl::enums::ReactionCount::Count(c) => c.count as i64,
                        })
                        .sum(),
                })
                .unwrap_or(0);
            let replies = m
                .replies
                .as_ref()
                .map(|r| match r {
                    tl::enums::MessageReplies::Replies(rp) => rp.replies as i64,
                })
                .unwrap_or(0);
            let has_photo = matches!(m.media, Some(tl::enums::MessageMedia::Photo(_)));
            (reactions, replies, has_photo)
        }
        _ => (0, 0, false),
    }
}

fn flood_wait_secs(err: &InvocationError) -> Option<u64> {
    if let InvocationError::Rpc(rpc) = err {
        if rpc.name == "FLOOD_WAIT" {
            return Some(rpc.value.unwrap_or(0) as u64);
        }
    }
    None
}

pub async fn sync_once(
    cfg: &AppConfig,
    db: &DbPool,
    limit: usize,
    dry_run: bool,
) -> Result<String, String> {
    if telegram_disabled() {
        return Ok("[tg-sync-rs] DISABLE_TELEGRAM=1, skip".to_string());
    }
    let Some((api_id, _api_hash)) = load_tg_api_creds() else {
        return Ok("[tg-sync-rs] TG_API_ID/TG_API_HASH belum diset, skip".to_string());
    };
    let sess_path = session_path_for(cfg);
    if !sess_path.is_file() {
        return Ok("[tg-sync-rs] belum ada file session grammers, skip".to_string());
    }

    if TG_SYNC_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Ok("[tg-sync-rs] sync sebelumnya masih jalan, skip".to_string());
    }

    let lock_path = db_parent_dir(&cfg.db_path).join(".tg-archive.lock");
    let Some(_lock) = LockGuard::acquire(lock_path) else {
        TG_SYNC_BUSY.store(false, Ordering::SeqCst);
        return Ok("[tg-sync-rs] lockfile aktif, skip".to_string());
    };

    let limit = limit.clamp(1, 500);
    let session = match JsonSession::load_or_default(sess_path) {
        Ok(s) => Arc::new(s),
        Err(e) => {
            TG_SYNC_BUSY.store(false, Ordering::SeqCst);
            return Err(e);
        }
    };

    let pool = SenderPool::new(Arc::clone(&session), api_id);
    let runner_handle = tokio::spawn(pool.runner.run());
    let client = Client::new(pool.handle);

    let allowed_map: HashMap<&str, &str> = ALLOWED_TG_GROUPS.iter().copied().collect();

    let res = async {
        match client.is_authorized().await {
            Ok(true) => {}
            Ok(false) => {
                return Err("session grammers belum login atau dicabut".to_string());
            }
            Err(e) => {
                return Err(format!("gagal cek otorisasi Telegram: {e}"));
            }
        }

        let cutoff_ts = Utc::now().timestamp() - RETENTION_SECS;
        let mut dialogs = client.iter_dialogs();
        let mut groups_matched = 0usize;
        let mut collected: Vec<CollectedMsg> = Vec::new();
        let mut dialog_seen = 0usize;

        while dialog_seen < 200 {
            let next = match dialogs.next().await {
                Ok(Some(d)) => d,
                Ok(None) => break,
                Err(e) => {
                    if let Some(wait) = flood_wait_secs(&e) {
                        return Err(format!("FLOOD_WAIT {wait}s saat baca dialog, batal"));
                    }
                    return Err(format!("gagal baca dialog: {e}"));
                }
            };
            dialog_seen += 1;

            let peer = next.peer();
            if matches!(peer, grammers_client::peer::Peer::User(_)) {
                continue;
            }
            let Some(raw_username) = peer.username() else {
                continue;
            };
            let username = raw_username.trim().trim_start_matches('@').to_ascii_lowercase();
            let Some(&group_title) = allowed_map.get(username.as_str()) else {
                continue;
            };

            groups_matched += 1;
            let Some(peer_ref) = peer.to_ref().await.ok().flatten() else {
                continue;
            };

            let mut aborted_flood = false;
            for attempt in 0..2 {
                let mut iter = client.iter_messages(peer_ref).limit(limit);
                let mut group_msgs: Vec<CollectedMsg> = Vec::new();
                let mut retry_after: Option<u64> = None;

                loop {
                    match iter.next().await {
                        Ok(Some(msg)) => {
                            let text = msg.text().trim().to_string();
                            let (reactions, replies, has_photo) =
                                extract_reactions_and_replies(&msg.raw);
                            if text.is_empty() && !has_photo {
                                continue;
                            }
                            let ts = msg.date().as_second();
                            if ts < cutoff_ts {
                                continue;
                            }
                            let link = format!("https://t.me/{username}/{}", msg.id());
                            group_msgs.push(CollectedMsg {
                                chat: username.clone(),
                                chat_title: group_title.to_string(),
                                text,
                                link,
                                date_ts: ts,
                                date_sql: to_sql_utc(ts),
                                reactions,
                                replies,
                            });
                        }
                        Ok(None) => break,
                        Err(e) => {
                            if let Some(wait) = flood_wait_secs(&e) {
                                if wait <= MAX_FLOOD_WAIT_SECS && attempt == 0 {
                                    retry_after = Some(wait + 1);
                                } else {
                                    aborted_flood = true;
                                }
                            }
                            break;
                        }
                    }
                }

                if let Some(wait) = retry_after {
                    eprintln!("[tg-sync-rs] FLOOD_WAIT {wait}s, tidur sekali sebelum ulang");
                    tokio::time::sleep(Duration::from_secs(wait)).await;
                    continue;
                }
                collected.extend(group_msgs);
                break;
            }

            if aborted_flood {
                eprintln!("[tg-sync-rs] FLOOD_WAIT lewat batas {MAX_FLOOD_WAIT_SECS}s, stop");
                break;
            }
        }

        if let Err(err) = session.save() {
            eprintln!("[tg-sync-rs] warning: gagal simpan session: {err}");
        }

        if dry_run {
            let news_candidates = collected
                .iter()
                .filter(|m| !is_recap_or_service(&m.text))
                .count();
            return Ok(format!(
                "[tg-sync-rs] dry-run ok: groups={groups_matched} scanned={} news_candidates={news_candidates}",
                collected.len()
            ));
        }

        let scanned = collected.len();
        let write_res = db.with_write(move |conn| {
            let mut msg_changes = 0usize;
            let mut news_changes = 0usize;

            let tx = conn.unchecked_transaction()?;
            {
                let mut upsert_msg = tx.prepare(
                    "INSERT INTO tg_messages (chat, chat_title, text, link, date, reactions, replies)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(link) DO UPDATE SET
                       reactions = excluded.reactions,
                       replies = excluded.replies,
                       text = CASE WHEN trim(COALESCE(tg_messages.text, '')) = '' THEN excluded.text ELSE tg_messages.text END",
                )?;
                let mut insert_news = tx.prepare(
                    "INSERT OR IGNORE INTO news_items (project_id, source, title, url, body, category, important, day)
                     VALUES (NULL, ?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                )?;

                for m in &collected {
                    msg_changes += upsert_msg.execute(params![
                        m.chat,
                        m.chat_title,
                        m.text,
                        m.link,
                        m.date_sql,
                        m.reactions,
                        m.replies,
                    ])?;

                    if !is_recap_or_service(&m.text) {
                        let title = {
                            let t = clean_title(&m.text);
                            if t.is_empty() { m.chat_title.clone() } else { t }
                        };
                        let cat = classify_news_category(&m.text);
                        let imp = if is_important(&m.text) { 1 } else { 0 };
                        let day = to_wib_day(m.date_ts);
                        let body: String = m.text.chars().take(700).collect();
                        let source = format!("tg:{}", m.chat_title);
                        news_changes += insert_news.execute(params![
                            source,
                            title,
                            m.link,
                            body,
                            cat,
                            imp,
                            day,
                        ])?;
                    }
                }
            }
            let cut_leak = tx.execute(
                &format!("DELETE FROM tg_messages WHERE lower(chat) NOT IN ({ALLOWED_SQL_IN})"),
                [],
            )?;
            let cut_old = tx.execute(
                "DELETE FROM tg_messages WHERE date IS NULL OR datetime(date) < datetime('now', '-365 days')",
                [],
            )?;
            tx.commit()?;
            Ok((msg_changes, news_changes, cut_leak + cut_old))
        })?;

        Ok(format!(
            "[tg-sync-rs] ok: groups={groups_matched} scanned={scanned} msg_changes={} news_added={} pruned={}",
            write_res.0, write_res.1, write_res.2
        ))
    }
    .await;

    drop(client);
    runner_handle.abort();
    let _ = runner_handle.await;
    TG_SYNC_BUSY.store(false, Ordering::SeqCst);
    res
}
