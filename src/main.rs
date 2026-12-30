mod bot;
mod cron;
mod db;
mod engine;
mod html;
mod security;
mod tg_scraper;

use db::DbPool;
use http::header::{self, HeaderName, HeaderValue};
use http::{HeaderMap, Method, Response, StatusCode};
use http_body_util::{BodyExt, Full};
use hyper::body::{Bytes, Incoming};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::Request;
use hyper_util::rt::TokioIo;
use security::{
    apply_security_headers, client_ip, is_maintenance_active, ApiResponse, AppConfig, RateLimiter,
    MAX_BODY_BYTES,
};
use serde_json::json;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::net::TcpListener;
use tokio::sync::watch;

pub struct AppState {
    pub db: DbPool,
    pub cfg: AppConfig,
    pub limiter: RateLimiter,
    pub started_at: Instant,
    pub http_client: reqwest::Client,
}

fn build_response(
    status: StatusCode,
    ctype: &str,
    body: Vec<u8>,
    extra: &[(String, String)],
    is_head: bool,
    is_html: bool,
    cookie_secure: bool,
) -> Response<Full<Bytes>> {
    let body_len = body.len();
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ctype)
        .header(header::CONTENT_LENGTH, body_len.to_string());

    for (k, v) in extra {
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(v.as_str()),
        ) {
            builder = builder.header(name, val);
        }
    }

    let payload = if is_head { Vec::new() } else { body };
    let mut resp = match builder.body(Full::new(Bytes::from(payload))) {
        Ok(r) => r,
        Err(_) => {
            let mut fallback = Response::new(Full::new(Bytes::from_static(b"internal error")));
            *fallback.status_mut() = StatusCode::INTERNAL_SERVER_ERROR;
            fallback
        }
    };
    apply_security_headers(&mut resp, is_html, cookie_secure);
    resp
}

fn from_api_response(api: ApiResponse, is_head: bool, cookie_secure: bool) -> Response<Full<Bytes>> {
    let status = StatusCode::from_u16(api.status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR);
    let is_html = api.content_type.starts_with("text/html");
    build_response(
        status,
        api.content_type,
        api.body,
        &api.headers,
        is_head,
        is_html,
        cookie_secure,
    )
}

fn json_api(status: u16, val: serde_json::Value) -> ApiResponse {
    ApiResponse::json(status, val)
}

fn read_rss_kb() -> u64 {
    #[cfg(target_os = "linux")]
    {
        if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
            for line in status.lines() {
                if let Some(rest) = line.strip_prefix("VmRSS:") {
                    if let Some(kb) = rest.split_whitespace().next() {
                        if let Ok(n) = kb.parse::<u64>() {
                            return n;
                        }
                    }
                }
            }
        }
        0
    }
    #[cfg(not(target_os = "linux"))]
    {
        0
    }
}

async fn read_body_bounded(req: Request<Incoming>) -> Result<(HeaderMap, Vec<u8>), ApiResponse> {
    let (parts, mut body) = req.into_parts();

    if let Some(cl) = parts
        .headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<usize>().ok())
    {
        if cl > MAX_BODY_BYTES {
            return Err(json_api(
                413,
                json!({ "error": "payload_too_large", "message": "Ukuran request melebihi batas 256 KB" }),
            ));
        }
    }

    let mut buf = Vec::new();
    let deadline = tokio::time::sleep(Duration::from_secs(15));
    tokio::pin!(deadline);

    loop {
        tokio::select! {
            _ = &mut deadline => {
                return Err(json_api(
                    408,
                    json!({ "error": "request_timeout", "message": "Waktu baca request habis" }),
                ));
            }
            next = body.frame() => {
                match next {
                    Some(Ok(frame)) => {
                        if let Ok(data) = frame.into_data() {
                            if buf.len().saturating_add(data.len()) > MAX_BODY_BYTES {
                                return Err(json_api(
                                    413,
                                    json!({ "error": "payload_too_large", "message": "Ukuran request melebihi batas 256 KB" }),
                                ));
                            }
                            buf.extend_from_slice(&data);
                        }
                    }
                    Some(Err(_)) => {
                        return Err(json_api(
                            400,
                            json!({ "error": "bad_request", "message": "Body request gagal dibaca" }),
                        ));
                    }
                    None => break,
                }
            }
        }
    }

    Ok((parts.headers, buf))
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "webmanifest" => "application/manifest+json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn is_static_asset_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower.starts_with("/_next/") {
        return true;
    }
    const EXTS: &[&str] = &[
        ".png",
        ".svg",
        ".ico",
        ".webmanifest",
        ".css",
        ".js",
        ".woff2",
        ".woff",
        ".jpg",
        ".jpeg",
        ".webp",
    ];
    EXTS.iter().any(|ext| lower.ends_with(ext))
}

fn has_path_traversal(raw_path: &str) -> bool {
    let lower = raw_path.to_ascii_lowercase();
    raw_path.contains("..")
        || raw_path.contains('\\')
        || raw_path.contains('\0')
        || lower.contains("%2e%2e")
        || lower.contains("%5c")
        || lower.contains("%00")
        || lower.contains("%2f")
}

async fn read_static_file(static_dir: &str, rel: &str) -> Option<(Vec<u8>, &'static str, &'static str)> {
    let clean = rel.trim_start_matches('/');
    if clean.is_empty() || has_path_traversal(clean) {
        return None;
    }
    let root_path = PathBuf::from(static_dir);
    let clean_owned = clean.to_string();

    tokio::task::spawn_blocking(move || {
        let canon_root = root_path.canonicalize().ok()?;
        let candidate = root_path.join(&clean_owned);
        if !candidate.is_file() {
            return None;
        }
        let canon_file = candidate.canonicalize().ok()?;
        if !canon_file.starts_with(&canon_root) {
            return None;
        }
        let bytes = std::fs::read(&canon_file).ok()?;
        let ctype = mime_for(&canon_file);
        let lower = clean_owned.to_ascii_lowercase();
        let cache = if lower.starts_with("_next/static/")
            || lower.starts_with("groups/")
            || lower.ends_with(".png")
            || lower.ends_with(".jpg")
            || lower.ends_with(".jpeg")
            || lower.ends_with(".webp")
            || lower.ends_with(".woff2")
            || lower.ends_with(".woff")
            || lower.ends_with(".ico")
        {
            "public, max-age=31536000, immutable"
        } else if lower.ends_with(".html") {
            "no-cache"
        } else {
            "public, max-age=3600"
        };
        Some((bytes, ctype, cache))
    })
    .await
    .ok()
    .flatten()
}

async fn serve_static(
    static_dir: &str,
    rel: &str,
    status: StatusCode,
    cache_override: Option<&str>,
    is_head: bool,
    cookie_secure: bool,
) -> Option<Response<Full<Bytes>>> {
    let (bytes, ctype, default_cache) = read_static_file(static_dir, rel).await?;
    let cache = cache_override.unwrap_or(default_cache).to_string();
    let is_html = ctype.starts_with("text/html");
    Some(build_response(
        status,
        ctype,
        bytes,
        &[("cache-control".to_string(), cache)],
        is_head,
        is_html,
        cookie_secure,
    ))
}

async fn serve_maintenance_page(
    static_dir: &str,
    status: StatusCode,
    is_head: bool,
    cookie_secure: bool,
) -> Response<Full<Bytes>> {
    if let Some(resp) = serve_static(
        static_dir,
        "maintenance.html",
        status,
        Some("no-store"),
        is_head,
        cookie_secure,
    )
    .await
    {
        return resp;
    }
    if let Some(resp) = serve_static(
        static_dir,
        "maintenance/index.html",
        status,
        Some("no-store"),
        is_head,
        cookie_secure,
    )
    .await
    {
        return resp;
    }
    let fallback = "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Maintenance</title></head><body style=\"background:#0c0c0d;color:#f4f4f5;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0\"><div style=\"text-align:center;padding:24px\"><h1>Lagi maintanance sebentar</h1><p style=\"color:#a1a1aa\">Coba muat ulang beberapa saat lagi</p></div></body></html>";
    build_response(
        status,
        "text/html; charset=utf-8",
        fallback.as_bytes().to_vec(),
        &[("cache-control".to_string(), "no-store".to_string())],
        is_head,
        true,
        cookie_secure,
    )
}

fn rate_limit_exceeded() -> ApiResponse {
    json_api(
        429,
        json!({ "error": "rate_limited", "message": "Terlalu banyak permintaan, coba lagi sebentar" }),
    )
    .with_header("retry-after", "60")
}

async fn handle_request(
    req: Request<Incoming>,
    state: Arc<AppState>,
    peer: SocketAddr,
) -> Result<Response<Full<Bytes>>, Infallible> {
    let orig_method = req.method().clone();
    let is_head = orig_method == Method::HEAD;
    let raw_path = req.uri().path().to_string();
    let query = req.uri().query().unwrap_or("").to_string();
    let secure = state.cfg.cookie_secure;
    let ip = client_ip(req.headers(), peer);

    if has_path_traversal(&raw_path) {
        return Ok(from_api_response(
            json_api(404, json!({ "error": "Not found" })),
            is_head,
            secure,
        ));
    }

    // OPTIONS preflight / allow handler for API routes
    if orig_method == Method::OPTIONS && raw_path.starts_with("/api/") {
        return Ok(build_response(
            StatusCode::NO_CONTENT,
            "text/plain; charset=utf-8",
            Vec::new(),
            &[(
                "allow".to_string(),
                "GET, HEAD, POST, PATCH, PUT, DELETE, OPTIONS".to_string(),
            )],
            true,
            false,
            secure,
        ));
    }

    // Health check: ALWAYS allowed (even in maintenance mode)
    if (orig_method == Method::GET || is_head) && raw_path == "/api/health" {
        let db_ok = state.db.health_check();
        let maint = is_maintenance_active(&state.cfg);
        let payload = json!({
            "ok": db_ok,
            "engine": "rust",
            "uptime_s": state.started_at.elapsed().as_secs(),
            "db_ok": db_ok,
            "maintenance": maint,
            "rss_kb": read_rss_kb(),
        });
        let status = if db_ok { 200 } else { 503 };
        return Ok(from_api_response(
            json_api(status, payload).with_header("cache-control", "no-store"),
            is_head,
            secure,
        ));
    }

    // Central Telegram webhook: ALWAYS allowed (even in maintenance mode)
    if orig_method == Method::POST {
        if let Some(secret) = raw_path.strip_prefix("/api/tg/central/") {
            if !secret.is_empty() && !secret.contains('/') {
                if !state.limiter.allow("webhook", &ip, 120, 60) {
                    return Ok(from_api_response(rate_limit_exceeded(), false, secure));
                }
                let body = match read_body_bounded(req).await {
                    Ok((_headers, b)) => b,
                    Err(err_resp) => return Ok(from_api_response(err_resp, false, secure)),
                };
                let resp = bot::handle_central_webhook(Arc::clone(&state), secret.to_string(), body).await;
                return Ok(from_api_response(resp, false, secure));
            }
        }
    }

    // Maintenance gate
    let is_maint = is_maintenance_active(&state.cfg);
    if is_maint {
        let trimmed = raw_path.trim_end_matches('/');
        let maint_allowed = trimmed == "/maintenance"
            || raw_path == "/maintenance.html"
            || is_static_asset_path(&raw_path);
        if !maint_allowed {
            if raw_path.starts_with("/api/") {
                return Ok(from_api_response(
                    json_api(
                        503,
                        json!({
                            "error": "maintenance",
                            "message": "Lagi maintanance sebentar"
                        }),
                    )
                    .with_header("cache-control", "no-store")
                    .with_header("retry-after", "60"),
                    is_head,
                    secure,
                ));
            }
            if orig_method == Method::GET || is_head {
                return Ok(serve_maintenance_page(
                    &state.cfg.static_dir,
                    StatusCode::SERVICE_UNAVAILABLE,
                    is_head,
                    secure,
                )
                .await);
            }
            return Ok(from_api_response(
                json_api(
                    503,
                    json!({
                        "error": "maintenance",
                        "message": "Lagi maintanance sebentar"
                    }),
                ),
                is_head,
                secure,
            ));
        }
    }

    // API dispatch
    if raw_path.starts_with("/api/") {
        if raw_path.starts_with("/api/auth/") || raw_path == "/api/login" {
            if !state.limiter.allow("auth", &ip, 20, 60) {
                return Ok(from_api_response(rate_limit_exceeded(), is_head, secure));
            }
        } else if raw_path == "/api/opportunities"
            || raw_path.starts_with("/api/opportunities/")
            || raw_path == "/api/news"
            || raw_path.starts_with("/api/news/")
        {
            if !state.limiter.allow("feed", &ip, 90, 60) {
                return Ok(from_api_response(rate_limit_exceeded(), is_head, secure));
            }
        }

        let (headers, body) = match orig_method {
            Method::GET | Method::HEAD => (req.headers().clone(), Vec::new()),
            _ => match read_body_bounded(req).await {
                Ok(v) => v,
                Err(err_resp) => return Ok(from_api_response(err_resp, false, secure)),
            },
        };

        let dispatch_method = if is_head { "GET" } else { orig_method.as_str() };
        let api_resp = engine::dispatch_api(
            Arc::clone(&state),
            dispatch_method,
            &raw_path,
            &query,
            &headers,
            &body,
        )
            .await
            .unwrap_or_else(|| json_api(404, json!({ "error": "Not found" })));
        return Ok(from_api_response(api_resp, is_head, secure));
    }

    // Static pages and assets (GET / HEAD only)
    if orig_method != Method::GET && !is_head {
        return Ok(from_api_response(
            json_api(404, json!({ "error": "Not found" })),
            is_head,
            secure,
        ));
    }

    let trimmed = raw_path.trim_end_matches('/');
    let static_dir = state.cfg.static_dir.as_str();

    let out = match trimmed {
        "" => match serve_static(static_dir, "index.html", StatusCode::OK, None, is_head, secure).await {
            Some(r) => r,
            None => build_response(
                StatusCode::OK,
                "text/html; charset=utf-8",
                html::LANDING_HTML.as_bytes().to_vec(),
                &[("cache-control".to_string(), "no-cache".to_string())],
                is_head,
                true,
                secure,
            ),
        },
        "/welcome" => build_response(
            StatusCode::TEMPORARY_REDIRECT,
            "text/plain; charset=utf-8",
            Vec::new(),
            &[("location".to_string(), "/".to_string())],
            true,
            false,
            secure,
        ),
        "/login" => {
            if let Some(r) = serve_static(static_dir, "login.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else if let Some(r) = serve_static(static_dir, "login/index.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else {
                build_response(
                    StatusCode::OK,
                    "text/html; charset=utf-8",
                    html::LOGIN_HTML.as_bytes().to_vec(),
                    &[("cache-control".to_string(), "no-cache".to_string())],
                    is_head,
                    true,
                    secure,
                )
            }
        }
        "/app" => {
            if let Some(r) = serve_static(static_dir, "app.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else if let Some(r) = serve_static(static_dir, "app/index.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else {
                build_response(
                    StatusCode::OK,
                    "text/html; charset=utf-8",
                    html::APP_HTML.as_bytes().to_vec(),
                    &[("cache-control".to_string(), "no-cache".to_string())],
                    is_head,
                    true,
                    secure,
                )
            }
        }
        "/project" => {
            if let Some(r) = serve_static(static_dir, "project.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else if let Some(r) = serve_static(static_dir, "project/index.html", StatusCode::OK, None, is_head, secure).await {
                r
            } else {
                from_api_response(json_api(404, json!({ "error": "Not found" })), is_head, secure)
            }
        }
        "/maintenance" => {
            serve_maintenance_page(static_dir, StatusCode::OK, is_head, secure).await
        }
        _ => {
            let rel = raw_path.trim_start_matches('/');
            let clean_trimmed = trimmed.trim_start_matches('/');
            if let Some(r) = serve_static(static_dir, rel, StatusCode::OK, None, is_head, secure).await {
                r
            } else if let Some(r) = serve_static(
                static_dir,
                &format!("{clean_trimmed}.html"),
                StatusCode::OK,
                None,
                is_head,
                secure,
            )
            .await
            {
                r
            } else if let Some(r) = serve_static(
                static_dir,
                &format!("{clean_trimmed}/index.html"),
                StatusCode::OK,
                None,
                is_head,
                secure,
            )
            .await
            {
                r
            } else if let Some(r) =
                serve_static(static_dir, "404.html", StatusCode::NOT_FOUND, Some("no-cache"), is_head, secure)
                    .await
            {
                r
            } else {
                from_api_response(json_api(404, json!({ "error": "Not found" })), is_head, secure)
            }
        }
    };

    Ok(out)
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        } else {
            std::future::pending::<()>().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[tokio::main]
async fn main() {
    let cfg = AppConfig::from_env();
    let args: Vec<String> = std::env::args().skip(1).collect();

    if args.iter().any(|a| a == "--help" || a == "-h") {
        println!(
            "Usage: airdrop-tracker-rust [options]\n\
             \n\
             Options:\n\
               (none)        Run HTTP server, central bot webhook, and background cron\n\
               --tg-login    One-time interactive Telegram OTP login (grammers)\n\
               --tg-sync     One-shot sync of the 3 allowed Telegram groups\n\
               --limit <n>   Messages per group for --tg-sync (default: 40, max: 500)\n\
               --dry-run     Scan only without writing DB (with --tg-sync)\n\
               --help, -h    Show this help message"
        );
        return;
    }

    if args.iter().any(|a| a == "--tg-login") {
        if let Err(e) = tg_scraper::run_login_cli(&cfg).await {
            eprintln!("[tg-login] error: {e}");
            std::process::exit(1);
        }
        return;
    }

    if args.iter().any(|a| a == "--tg-sync") {
        let dry_run = args.iter().any(|a| a == "--dry-run");
        let mut limit = 40usize;
        for pair in args.windows(2) {
            if pair[0] == "--limit" {
                if let Ok(n) = pair[1].parse::<usize>() {
                    limit = n.clamp(1, 500);
                }
            }
        }
        let db = match DbPool::open(&cfg.db_path) {
            Ok(pool) => pool,
            Err(e) => {
                eprintln!("[tg-sync-rs] gagal buka db '{}': {e}", cfg.db_path);
                std::process::exit(1);
            }
        };
        match tg_scraper::sync_once(&cfg, &db, limit, dry_run).await {
            Ok(msg) => {
                println!("{msg}");
                return;
            }
            Err(e) => {
                eprintln!("[tg-sync-rs] error: {e}");
                std::process::exit(1);
            }
        }
    }

    let db = match DbPool::open(&cfg.db_path) {
        Ok(pool) => pool,
        Err(e) => {
            eprintln!("[rust] fatal: failed to open db '{}': {e}", cfg.db_path);
            std::process::exit(1);
        }
    };

    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .connect_timeout(Duration::from_secs(5))
        .pool_max_idle_per_host(4)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let bind_addr: SocketAddr = format!("{}:{}", cfg.host, cfg.port)
        .parse()
        .unwrap_or_else(|_| SocketAddr::from(([127, 0, 0, 1], cfg.port)));

    let state = Arc::new(AppState {
        db,
        cfg,
        limiter: RateLimiter::new(),
        started_at: Instant::now(),
        http_client,
    });

    cron::start_cron(Arc::clone(&state));

    let listener = match TcpListener::bind(bind_addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[rust] fatal: failed to bind {bind_addr}: {e}");
            std::process::exit(1);
        }
    };

    println!(
        "[rust] listening on http://{bind_addr} (db={} static={} secure_cookie={} webhook_configured={})",
        state.db.path(),
        state.cfg.static_dir,
        state.cfg.cookie_secure,
        state.cfg.central_webhook_secret.is_some()
    );

    let (shutdown_tx, mut shutdown_rx) = watch::channel(false);
    let sig_tx = shutdown_tx.clone();
    tokio::spawn(async move {
        shutdown_signal().await;
        println!("[rust] shutdown signal received, draining connections");
        let _ = sig_tx.send(true);
    });

    loop {
        tokio::select! {
            _ = shutdown_rx.changed() => {
                if *shutdown_rx.borrow() {
                    break;
                }
            }
            accepted = listener.accept() => {
                let (stream, peer) = match accepted {
                    Ok(pair) => pair,
                    Err(_) => continue,
                };
                let io = TokioIo::new(stream);
                let st = Arc::clone(&state);
                let mut conn_shutdown = shutdown_rx.clone();

                tokio::spawn(async move {
                    let svc = service_fn(move |req| handle_request(req, Arc::clone(&st), peer));
                    let conn = http1::Builder::new()
                        .keep_alive(true)
                        .serve_connection(io, svc);
                    tokio::pin!(conn);

                    tokio::select! {
                        _ = conn.as_mut() => {}
                        _ = conn_shutdown.changed() => {
                            conn.as_mut().graceful_shutdown();
                            let _ = tokio::time::timeout(Duration::from_secs(5), conn).await;
                        }
                    }
                });
            }
        }
    }

    drop(shutdown_tx);
    println!("[rust] stopped cleanly");
}
