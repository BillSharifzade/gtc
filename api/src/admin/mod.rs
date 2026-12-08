//! The admin panel's API: everything under `/api/v1/admin`. Every route except `login` needs a session.

pub mod auth;
mod dash;
mod inbox;
mod media;
pub mod preview;
mod resources;
mod settings;
mod users;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    routing::{get, patch, post, put},
};
use serde_json::{Value, json};

use self::auth::{Area, User};
use crate::{AppState, error::ApiError, notify};

/// A link that connects a Telegram chat to notifications: the person opens it and presses Start.
async fn telegram_link(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    let Some(bot) = st.bot_name.read().await.clone() else {
        return Err(ApiError::Conflict("no_bot".into()));
    };
    let code: String = auth::random_token()?.chars().take(24).collect();
    sqlx::query("delete from telegram_links where created_at < now() - interval '1 day'").execute(&st.db).await?;
    sqlx::query("insert into telegram_links (code, created_by) values ($1, $2)").bind(&code).bind(user.id).execute(&st.db).await?;
    Ok(Json(
        json!({ "bot": bot, "private": format!("https://t.me/{bot}?start={code}"), "group": format!("https://t.me/{bot}?startgroup={code}") }),
    ))
}

/// What can be sent at all, so the panel can explain why a channel is switched off.
async fn notify_status(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    Ok(Json(json!({ "telegram": st.cfg.telegram_token.is_some(), "bot": *st.bot_name.read().await, "email": st.cfg.smtp_url.is_some() })))
}

async fn notify_test(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    let title = "Тестовое уведомление: всё работает".to_string();
    let ev = notify::Event {
        kind: "new",
        html: format!("✅ <b>{title}</b>\nТак будут приходить новые заявки с сайта."),
        text: format!("{title}.\nТак будут приходить новые заявки с сайта."),
        title,
        lead_id: None,
        actor: None,
    };
    Ok(Json(json!({ "channels": notify::emit(&st, ev).await })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/login", post(auth::login))
        .route("/logout", post(auth::logout))
        .route("/me", get(auth::me))
        .route("/me/password", post(auth::change_password))
        .route("/dashboard", get(dash::dashboard))
        .route("/feed", get(dash::feed))
        .route("/feed/seen", post(dash::feed_seen))
        .route("/leads", get(inbox::list))
        .route("/leads.csv", get(inbox::export))
        .route("/leads/{id}", get(inbox::get).patch(inbox::patch).delete(inbox::delete))
        .route("/r/{name}", get(resources::list).post(resources::create))
        .route("/r/{name}/{id}", get(resources::get).put(resources::update).delete(resources::delete))
        .route("/settings", get(settings::all))
        .route("/settings/{key}", put(settings::put))
        .route("/media", get(media::list))
        .route("/media/video", post(media::add_video))
        .route("/media/{id}", patch(media::rename).delete(media::delete))
        .route("/users", get(users::list).post(users::create))
        .route("/users/{id}", patch(users::patch).delete(users::delete))
        .route("/preview", put(preview::put))
        .route("/notify/status", get(notify_status))
        .route("/notify/telegram-link", post(telegram_link))
        .route("/notify/test", post(notify_test))
}

/// Photo uploads are large and slow, so they get their own limits (see `main.rs`).
pub fn uploads() -> Router<AppState> {
    Router::new().route("/media/upload", post(media::upload).layer(DefaultBodyLimit::max(64 * 1024 * 1024)))
}
