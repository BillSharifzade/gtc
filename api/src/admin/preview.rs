//! Live preview: the admin panel stores an unsaved draft here, and the site renders it at
//! `/preview/<lang>/<key>`. A key cannot be guessed and stops working a day after the last edit.

use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use super::auth::User;
use crate::{AppState, error::ApiError, i18n};

#[derive(Deserialize)]
pub struct Draft {
    kind: String,
    data: Value,
}

pub async fn put(State(st): State<AppState>, user: User, Json(input): Json<Draft>) -> Result<Json<Value>, ApiError> {
    if !["design", "texts", "footer", "dict", "page", "news", "course"].contains(&input.kind.as_str()) || !input.data.is_object() {
        return Err(ApiError::Invalid("draft".into()));
    }
    let key: Uuid = sqlx::query_scalar(
        "insert into previews (user_id, kind, data) values ($1, $2, $3)
         on conflict (user_id, kind) do update set data = excluded.data, updated_at = now() returning key",
    )
    .bind(user.id)
    .bind(&input.kind)
    .bind(&input.data)
    .fetch_one(&st.db)
    .await?;
    Ok(Json(json!({ "key": key })))
}

#[derive(Deserialize)]
pub struct LangQuery {
    lang: Option<String>,
}

/// Public, but only for someone who knows the key (the admin panel's preview frame).
pub async fn get(State(st): State<AppState>, Path(key): Path<Uuid>, Query(q): Query<LangQuery>) -> Result<Json<Value>, ApiError> {
    let row: Option<Value> = sqlx::query_scalar(
        "select jsonb_build_object('kind', kind, 'data', data) from previews where key = $1 and updated_at > now() - interval '1 day'",
    )
    .bind(key)
    .fetch_optional(&st.db)
    .await?;
    let mut v = row.ok_or(ApiError::NotFound)?;
    i18n::localize(&mut v, i18n::pick(q.lang.as_deref()));
    Ok(Json(v))
}
