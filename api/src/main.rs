//! Green Train Center API.
//!
//!   gtc-api            start the server (applies pending migrations first)
//!   gtc-api migrate    apply migrations and exit
//!   gtc-api seed       fill an empty database with the starting content (`--reset` replaces it)
//!   gtc-api user add <email> [--name "Name"] [--role owner|manager|editor] [--password "..."]
//!                      create an admin-panel account, or replace the password of an existing one

mod admin;
mod config;
mod error;
mod graph;
mod i18n;
mod leads;
mod notify;
mod public;
mod ratelimit;
mod seed;
mod telegram;

use std::{net::SocketAddr, sync::Arc, time::Duration};

use anyhow::{Context, Result, bail};
use axum::{
    Json, Router,
    http::{HeaderValue, StatusCode, header},
    middleware,
    routing::{get, post},
};
use serde_json::json;
use sqlx::{PgPool, postgres::PgPoolOptions};
use tower::ServiceBuilder;
use tower_http::{
    compression::CompressionLayer, limit::RequestBodyLimitLayer, services::ServeDir, set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer, trace::TraceLayer,
};

use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub cfg: Arc<Config>,
    /// Limits for the application form, per visitor address: per minute and per hour.
    pub lead_limits: Arc<[ratelimit::Limiter; 2]>,
    /// Sign-in attempts per address.
    pub login_limit: Arc<ratelimit::Limiter>,
    pub http: reqwest::Client,
    /// The Telegram bot's @name, known once the bot has answered.
    pub bot_name: Arc<tokio::sync::RwLock<Option<String>>>,
    /// The Microsoft 365 access token for sending e-mail, reused until it expires.
    pub graph_token: Arc<graph::TokenCache>,
}

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "gtc_api=info,tower_http=info,sqlx=warn".into()),
        )
        .init();

    let cfg = Config::from_env()?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    let command = args.first().map(String::as_str).unwrap_or("serve");

    let db = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(10))
        .connect(&cfg.database_url)
        .await
        .context("cannot connect to the database (check DATABASE_URL)")?;
    sqlx::migrate!("./migrations").run(&db).await.context("migrations failed")?;

    match command {
        "serve" => serve(db, cfg).await,
        "migrate" => Ok(()),
        "seed" => {
            seed::run(&db, &cfg, args.iter().any(|a| a == "--reset")).await?;
            refresh_site_cache(&cfg).await;
            Ok(())
        }
        "user" => user_command(&db, &args[1..]).await,
        other => bail!("unknown command `{other}` (expected: serve, migrate, seed, user)"),
    }
}

/// After seeding, a running site would go on showing what it had cached: tell it to forget everything.
/// Nothing is wrong if the site is not running yet.
async fn refresh_site_cache(cfg: &Config) {
    let Some(secret) = cfg.revalidate_secret.as_deref() else { return };
    let Ok(http) = reqwest::Client::builder().timeout(Duration::from_secs(5)).build() else { return };
    let url = format!("{}/hooks/revalidate", cfg.web_url);
    let tags = serde_json::json!({ "tags": ["site", "courses", "news", "pages", "redirects"] });
    match http.post(&url).header("x-revalidate-secret", secret).json(&tags).send().await {
        Ok(r) if r.status().is_success() => tracing::info!("the site's cache is refreshed"),
        Ok(r) => tracing::warn!(status = %r.status(), "the site refused to refresh its cache"),
        Err(_) => tracing::info!("the site is not running: nothing to refresh"),
    }
}

async fn serve(db: PgPool, cfg: Config) -> Result<()> {
    tokio::fs::create_dir_all(&cfg.media_dir).await.ok();
    if cfg.telegram_token.is_none() {
        tracing::warn!("TELEGRAM_BOT_TOKEN is not set: Telegram notifications are off");
    }
    match (&cfg.graph, &cfg.smtp_url) {
        (Some(g), _) => tracing::info!(sender = %g.sender, "e-mail goes through Microsoft 365"),
        (None, Some(_)) => tracing::info!("e-mail goes through the SMTP server"),
        (None, None) => tracing::warn!("no mail is set up (MS_* or SMTP_URL): e-mail notifications are off"),
    }
    if cfg.revalidate_secret.is_none() {
        tracing::warn!("REVALIDATE_SECRET is not set: saved changes reach the site only when its cache expires");
    }
    let state = AppState {
        db,
        lead_limits: Arc::new([
            ratelimit::Limiter::new(8, Duration::from_secs(60)),
            ratelimit::Limiter::new(40, Duration::from_secs(3600)),
        ]),
        login_limit: Arc::new(ratelimit::Limiter::new(10, Duration::from_secs(600))),
        http: reqwest::Client::builder().timeout(Duration::from_secs(10)).build()?,
        bot_name: Arc::default(),
        graph_token: Arc::default(),
        cfg: Arc::new(cfg),
    };
    tokio::spawn(telegram::poll(state.clone()));
    tokio::spawn(housekeeping(state.clone()));

    let header = |name, value: &'static str| SetResponseHeaderLayer::if_not_present(name, HeaderValue::from_static(value));
    let quick = || TimeoutLayer::with_status_code(StatusCode::GATEWAY_TIMEOUT, Duration::from_secs(20));
    let public = Router::new()
        .route("/site", get(public::site))
        .route("/courses", get(public::courses))
        .route("/courses/{slug}", get(public::course))
        .route("/sessions", get(public::sessions))
        .route("/news", get(public::news_list))
        .route("/news/{slug}", get(public::news_item))
        .route("/pages/{slug}", get(public::page))
        .route("/reviews", get(public::reviews))
        .route("/redirects", get(public::redirects))
        .route("/sitemap", get(public::sitemap))
        // Read endpoints may be cached briefly; the routes added below this layer are not
        .layer(header(header::CACHE_CONTROL, "public, max-age=30"))
        .route("/leads", post(leads::create))
        .route("/preview/{key}", get(admin::preview::get))
        .layer(RequestBodyLimitLayer::new(64 * 1024))
        .layer(quick());
    // The admin panel: never cached, changes only from our own pages. Uploads get more time and room.
    let admin = admin::router()
        .layer(quick())
        .merge(admin::uploads().layer(TimeoutLayer::with_status_code(StatusCode::GATEWAY_TIMEOUT, Duration::from_secs(300))))
        .layer(header(header::CACHE_CONTROL, "no-store"))
        .layer(middleware::from_fn_with_state(state.clone(), admin::auth::same_origin));
    let api = public.nest("/admin", admin).fallback(|| async { (StatusCode::NOT_FOUND, Json(json!({ "error": "not_found" }))) });

    let media = ServiceBuilder::new()
        .layer(header(header::CACHE_CONTROL, "public, max-age=2592000"))
        // Uploaded files are pictures; never let a browser treat one as a page
        .layer(header(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .service(ServeDir::new(&state.cfg.media_dir));
    let app = Router::new()
        .route("/healthz", get(health))
        .nest("/api/v1", api)
        .nest_service("/media", media)
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .with_state(state.clone());

    let listener = tokio::net::TcpListener::bind(state.cfg.bind).await.with_context(|| format!("cannot listen on {}", state.cfg.bind))?;
    tracing::info!(addr = %state.cfg.bind, "gtc-api is listening");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn health(axum::extract::State(st): axum::extract::State<AppState>) -> (StatusCode, Json<serde_json::Value>) {
    match sqlx::query_scalar::<_, i32>("select 1").fetch_one(&st.db).await {
        Ok(_) => (StatusCode::OK, Json(json!({ "ok": true }))),
        Err(_) => (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "ok": false }))),
    }
}

/// Once an hour: forget expired sessions, old preview drafts and unused Telegram codes; keep the bell's history to 90 days.
async fn housekeeping(st: AppState) {
    loop {
        for sql in [
            "delete from auth_sessions where expires_at < now()",
            "delete from previews where updated_at < now() - interval '1 day'",
            "delete from telegram_links where created_at < now() - interval '1 day'",
            "delete from activity where at < now() - interval '90 days'",
        ] {
            if let Err(e) = sqlx::query(sql).execute(&st.db).await {
                tracing::warn!(error = %e, "housekeeping failed");
            }
        }
        tokio::time::sleep(Duration::from_secs(3600)).await;
    }
}

/// `gtc-api user add <email> [--name N] [--role R] [--password P]`
async fn user_command(db: &PgPool, args: &[String]) -> Result<()> {
    let flag = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    let (Some("add"), Some(email)) = (args.first().map(String::as_str), args.get(1).filter(|e| e.contains('@'))) else {
        bail!("usage: gtc-api user add <email> [--name \"Name\"] [--role owner|manager|editor] [--password \"...\"]");
    };
    let role = flag("--role").unwrap_or_else(|| "owner".into());
    if admin::auth::Role::parse(&role).is_none() {
        bail!("role must be owner, manager or editor");
    }
    let (password, generated) = match flag("--password") {
        Some(p) if p.chars().count() >= 10 => (p, false),
        Some(_) => bail!("the password must be at least 10 characters"),
        None => (admin::auth::random_password().map_err(|e| anyhow::anyhow!("{e}"))?, true),
    };
    let hash = admin::auth::hash_password(&password).map_err(|e| anyhow::anyhow!("{e}"))?;
    let email = email.trim().to_lowercase();
    let name = flag("--name").unwrap_or_else(|| email.split('@').next().unwrap_or_default().to_string());
    let existed: bool = sqlx::query_scalar("select exists(select 1 from users where lower(email) = $1)").bind(&email).fetch_one(db).await?;
    if existed {
        sqlx::query("update users set password_hash = $2, role = $3, active = true where lower(email) = $1")
            .bind(&email)
            .bind(&hash)
            .bind(&role)
            .execute(db)
            .await?;
        sqlx::query("delete from auth_sessions where user_id = (select id from users where lower(email) = $1)")
            .bind(&email)
            .execute(db)
            .await?;
    } else {
        sqlx::query("insert into users (email, name, role, password_hash) values ($1, $2, $3, $4)")
            .bind(&email)
            .bind(&name)
            .bind(&role)
            .bind(&hash)
            .execute(db)
            .await?;
    }
    println!("{} {email} ({role})", if existed { "Updated" } else { "Created" });
    if generated {
        println!("Password: {password}");
        println!("Shown once. The person can change it in the admin panel.");
    }
    Ok(())
}

/// Finish in-flight requests on Ctrl+C or `docker stop`.
async fn shutdown() {
    let ctrl_c = async { tokio::signal::ctrl_c().await.ok() };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = term => {},
    }
}
