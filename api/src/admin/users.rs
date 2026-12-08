//! Accounts of the admin panel. Only an owner manages them.

use axum::{
    Json,
    extract::{Path, State},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use super::auth::{self, Area, Role, User};
use crate::{AppState, error::ApiError};

const FIELDS: &str = "jsonb_build_object('id', u.id, 'email', u.email, 'name', u.name, 'role', u.role, 'active', u.active, 'created_at', u.created_at, 'last_login_at', u.last_login_at)";

pub async fn list(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    let sql = format!("select coalesce(jsonb_agg({FIELDS} order by u.created_at), '[]'::jsonb) from users u");
    Ok(Json(sqlx::query_scalar(&sql).fetch_one(&st.db).await?))
}

fn valid_email(s: &str) -> bool {
    s.len() <= 254
        && s.split_once('@')
            .is_some_and(|(a, b)| !a.is_empty() && b.contains('.') && !b.ends_with('.') && !s.chars().any(char::is_whitespace))
}

#[derive(Deserialize)]
pub struct NewUser {
    email: String,
    #[serde(default)]
    name: String,
    role: String,
}

/// Creates an account with a generated password, shown to the owner once to pass on.
pub async fn create(State(st): State<AppState>, user: User, Json(input): Json<NewUser>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    let email = input.email.trim().to_lowercase();
    let mut errors = Vec::new();
    if !valid_email(&email) {
        errors.push(("email", "invalid"));
    }
    if Role::parse(&input.role).is_none() {
        errors.push(("role", "invalid"));
    }
    if !errors.is_empty() {
        return Err(ApiError::Validation(errors));
    }
    let password = auth::random_password()?;
    let name: String = input.name.trim().chars().take(80).collect();
    let sql = format!("insert into users as u (email, name, role, password_hash) values ($1, $2, $3, $4) returning {FIELDS}");
    let row: Value =
        sqlx::query_scalar(&sql).bind(&email).bind(&name).bind(&input.role).bind(auth::hash_password(&password)?).fetch_one(&st.db).await?;
    Ok(Json(json!({ "user": row, "password": password })))
}

#[derive(Deserialize)]
pub struct Patch {
    name: Option<String>,
    role: Option<String>,
    active: Option<bool>,
    #[serde(default)]
    reset_password: bool,
}

pub async fn patch(
    State(st): State<AppState>,
    user: User,
    Path(id): Path<Uuid>,
    Json(input): Json<Patch>,
) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    if input.role.as_deref().is_some_and(|r| Role::parse(r).is_none()) {
        return Err(ApiError::Validation(vec![("role", "invalid")]));
    }
    // The panel must never be left without an owner who can sign in
    let demotes = input.role.as_deref().is_some_and(|r| r != "owner") || input.active == Some(false);
    if demotes {
        let other_owners: i64 = sqlx::query_scalar("select count(*) from users where role = 'owner' and active and id <> $1")
            .bind(id)
            .fetch_one(&st.db)
            .await?;
        let is_owner: bool = sqlx::query_scalar("select coalesce((select role = 'owner' and active from users where id = $1), false)")
            .bind(id)
            .fetch_one(&st.db)
            .await?;
        if is_owner && other_owners == 0 {
            return Err(ApiError::Conflict("last_owner".into()));
        }
    }
    let password = if input.reset_password { Some(auth::random_password()?) } else { None };
    let hash = password.as_deref().map(auth::hash_password).transpose()?;
    let sql = format!(
        "update users u set name = coalesce($2, u.name), role = coalesce($3, u.role), active = coalesce($4, u.active), password_hash = coalesce($5, u.password_hash)
         where u.id = $1 returning {FIELDS}"
    );
    let row: Option<Value> = sqlx::query_scalar(&sql)
        .bind(id)
        .bind(input.name.as_deref().map(|n| n.trim().chars().take(80).collect::<String>()))
        .bind(input.role.as_deref())
        .bind(input.active)
        .bind(hash)
        .fetch_optional(&st.db)
        .await?;
    let row = row.ok_or(ApiError::NotFound)?;
    // A blocked account or a new password ends every session of that person
    if input.active == Some(false) || input.reset_password {
        sqlx::query("delete from auth_sessions where user_id = $1").bind(id).execute(&st.db).await?;
    }
    Ok(Json(json!({ "user": row, "password": password })))
}

/// Removes an account for good. What the person did stays in the history, without their name.
pub async fn delete(State(st): State<AppState>, user: User, Path(id): Path<Uuid>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Owner)?;
    if id == user.id {
        return Err(ApiError::Conflict("self".into()));
    }
    let done = sqlx::query("delete from users where id = $1").bind(id).execute(&st.db).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(Json(json!({ "ok": true })))
}
