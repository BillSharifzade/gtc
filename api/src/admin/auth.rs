//! Signing in to the admin panel: e-mail and password, a session cookie, three roles.

use std::net::SocketAddr;

use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
};
use axum::{
    Json,
    extract::{ConnectInfo, FromRequestParts, Request, State},
    http::{HeaderMap, HeaderValue, Method, header, request::Parts},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{AppState, error::ApiError};

const COOKIE: &str = "gtc_session";
const SESSION_DAYS: i64 = 14;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Owner,
    Manager,
    Editor,
}

impl Role {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "owner" => Some(Self::Owner),
            "manager" => Some(Self::Manager),
            "editor" => Some(Self::Editor),
            _ => None,
        }
    }
}

/// What a request touches. Each role may use some areas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Area {
    /// Applications from the site: owner and manager.
    Leads,
    /// Course dates: everyone.
    Schedule,
    /// Courses, news, pages, texts, design, media: owner and editor.
    Content,
    /// Accounts and notification settings: owner only.
    Owner,
}

#[derive(Debug, Clone)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    pub name: String,
    pub role: Role,
}

impl User {
    pub fn can(&self, area: Area) -> bool {
        matches!((self.role, area), (Role::Owner, _) | (_, Area::Schedule) | (Role::Manager, Area::Leads) | (Role::Editor, Area::Content))
    }

    pub fn require(&self, area: Area) -> Result<(), ApiError> {
        if self.can(area) { Ok(()) } else { Err(ApiError::Forbidden) }
    }

    pub fn json(&self) -> Value {
        let role = match self.role {
            Role::Owner => "owner",
            Role::Manager => "manager",
            Role::Editor => "editor",
        };
        json!({ "id": self.id, "email": self.email, "name": self.name, "role": role })
    }
}

fn token_from(headers: &HeaderMap) -> Option<String> {
    let cookies = headers.get(header::COOKIE)?.to_str().ok()?;
    cookies.split(';').filter_map(|c| c.trim().split_once('=')).find(|(k, _)| *k == COOKIE).map(|(_, v)| v.to_string())
}

fn hash_token(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// 32 random bytes as hex.
pub fn random_token() -> Result<String, ApiError> {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).map_err(|e| ApiError::Other(anyhow::anyhow!("no randomness: {e}")))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn hash_password(password: &str) -> Result<String, ApiError> {
    let mut salt = [0u8; 16];
    getrandom::getrandom(&mut salt).map_err(|e| ApiError::Other(anyhow::anyhow!("no randomness: {e}")))?;
    let salt = SaltString::encode_b64(&salt).map_err(|e| ApiError::Other(anyhow::anyhow!("salt: {e}")))?;
    Ok(Argon2::default().hash_password(password.as_bytes(), &salt).map_err(|e| ApiError::Other(anyhow::anyhow!("hash: {e}")))?.to_string())
}

fn verify_password(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash).is_ok_and(|parsed| Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok())
}

/// A password people can type but nobody guesses: letters and digits without look-alikes.
pub fn random_password() -> Result<String, ApiError> {
    const ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut bytes = [0u8; 14];
    getrandom::getrandom(&mut bytes).map_err(|e| ApiError::Other(anyhow::anyhow!("no randomness: {e}")))?;
    Ok(bytes.iter().map(|b| ALPHABET[*b as usize % ALPHABET.len()] as char).collect())
}

fn cookie(st: &AppState, value: &str, max_age: i64) -> HeaderValue {
    let secure = if st.cfg.secure_cookies() { "; Secure" } else { "" };
    HeaderValue::from_str(&format!("{COOKIE}={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={max_age}{secure}"))
        .unwrap_or(HeaderValue::from_static(""))
}

/// Every admin handler that takes `User` requires a valid session.
impl FromRequestParts<AppState> for User {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, st: &AppState) -> Result<Self, Self::Rejection> {
        let token = token_from(&parts.headers).ok_or(ApiError::Unauthorized)?;
        let hash = hash_token(&token);
        let row: Option<(Uuid, String, String, String)> = sqlx::query_as(
            "select u.id, u.email, u.name, u.role from auth_sessions s join users u on u.id = s.user_id
             where s.token_hash = $1 and s.expires_at > now() and u.active",
        )
        .bind(&hash)
        .fetch_optional(&st.db)
        .await?;
        let (id, email, name, role) = row.ok_or(ApiError::Unauthorized)?;
        // Keep an active person signed in: push the expiry forward about once a day
        sqlx::query("update auth_sessions set expires_at = now() + make_interval(days => $2) where token_hash = $1 and expires_at < now() + make_interval(days => $2 - 1)")
            .bind(&hash)
            .bind(SESSION_DAYS as i32)
            .execute(&st.db)
            .await?;
        Ok(User { id, email, name, role: Role::parse(&role).ok_or(ApiError::Unauthorized)? })
    }
}

/// Changes to the admin API must come from our own site: a foreign page cannot make a signed-in
/// browser post here. (The session cookie is SameSite=Lax as well; this is the second lock.)
pub async fn same_origin(State(st): State<AppState>, req: Request, next: Next) -> Response {
    if !matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS)
        && let Some(origin) = req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok())
        && origin.trim_end_matches('/') != st.cfg.site_url
    {
        return ApiError::Forbidden.into_response();
    }
    next.run(req).await
}

#[derive(Deserialize)]
pub struct Login {
    email: String,
    password: String,
}

pub async fn login(
    State(st): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<Login>,
) -> Result<Response, ApiError> {
    let ip = crate::leads::client_ip(&headers, peer, st.cfg.trust_proxy);
    // Ten wrong passwords from one address close the door for ten minutes
    if !st.login_limit.check(ip) {
        return Err(ApiError::RateLimited);
    }
    let row: Option<(Uuid, String, String, String, String)> =
        sqlx::query_as("select id, email, name, role, password_hash from users where lower(email) = lower($1) and active")
            .bind(input.email.trim())
            .fetch_optional(&st.db)
            .await?;
    // Check a password even for an unknown address, so the answer takes the same time either way
    static DUMMY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    let known = match &row {
        Some(r) => r.4.as_str(),
        None => DUMMY.get_or_init(|| hash_password("no such account").unwrap_or_default()).as_str(),
    };
    let ok = verify_password(&input.password, known);
    let Some((id, email, name, role, _)) = row.filter(|_| ok) else {
        st.login_limit.hit(ip);
        return Err(ApiError::Invalid("credentials".into()));
    };
    let token = random_token()?;
    let agent: String = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(200).collect();
    let mut tx = st.db.begin().await?;
    sqlx::query("delete from auth_sessions where expires_at < now()").execute(&mut *tx).await?;
    sqlx::query(
        "insert into auth_sessions (token_hash, user_id, expires_at, user_agent) values ($1, $2, now() + make_interval(days => $3), $4)",
    )
    .bind(hash_token(&token))
    .bind(id)
    .bind(SESSION_DAYS as i32)
    .bind(&agent)
    .execute(&mut *tx)
    .await?;
    sqlx::query("update users set last_login_at = now() where id = $1").bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    let user = User { id, email, name, role: Role::parse(&role).ok_or(ApiError::Unauthorized)? };
    let mut res = Json(json!({ "user": user.json() })).into_response();
    res.headers_mut().insert(header::SET_COOKIE, cookie(&st, &token, SESSION_DAYS * 86_400));
    Ok(res)
}

pub async fn logout(State(st): State<AppState>, headers: HeaderMap) -> Result<Response, ApiError> {
    if let Some(token) = token_from(&headers) {
        sqlx::query("delete from auth_sessions where token_hash = $1").bind(hash_token(&token)).execute(&st.db).await?;
    }
    let mut res = Json(json!({ "ok": true })).into_response();
    res.headers_mut().insert(header::SET_COOKIE, cookie(&st, "", 0));
    Ok(res)
}

pub async fn me(user: User) -> Json<Value> {
    Json(json!({ "user": user.json() }))
}

#[derive(Deserialize)]
pub struct NewPassword {
    current: String,
    new: String,
}

/// Changing your own password signs out every other device.
pub async fn change_password(
    State(st): State<AppState>,
    user: User,
    headers: HeaderMap,
    Json(input): Json<NewPassword>,
) -> Result<Json<Value>, ApiError> {
    if input.new.chars().count() < 10 {
        return Err(ApiError::Validation(vec![("new", "short")]));
    }
    let hash: String = sqlx::query_scalar("select password_hash from users where id = $1").bind(user.id).fetch_one(&st.db).await?;
    if !verify_password(&input.current, &hash) {
        return Err(ApiError::Validation(vec![("current", "invalid")]));
    }
    let keep = token_from(&headers).map(|t| hash_token(&t)).unwrap_or_default();
    let mut tx = st.db.begin().await?;
    sqlx::query("update users set password_hash = $2 where id = $1")
        .bind(user.id)
        .bind(hash_password(&input.new)?)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from auth_sessions where user_id = $1 and token_hash <> $2").bind(user.id).bind(&keep).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn password_round_trip() {
        let hash = hash_password("correct horse battery").unwrap();
        assert!(hash.starts_with("$argon2id$"));
        assert!(verify_password("correct horse battery", &hash));
        assert!(!verify_password("wrong", &hash));
        assert!(!verify_password("anything", "not a hash"));
    }

    #[test]
    fn roles_and_areas() {
        let user = |role| User { id: Uuid::nil(), email: String::new(), name: String::new(), role };
        assert!(user(Role::Owner).can(Area::Owner));
        assert!(user(Role::Manager).can(Area::Leads) && !user(Role::Manager).can(Area::Content) && !user(Role::Manager).can(Area::Owner));
        assert!(user(Role::Editor).can(Area::Content) && !user(Role::Editor).can(Area::Leads));
        assert!(user(Role::Editor).can(Area::Schedule) && user(Role::Manager).can(Area::Schedule));
    }

    #[test]
    fn reads_the_session_cookie() {
        let mut h = HeaderMap::new();
        h.insert(header::COOKIE, "theme=dark; gtc_session=abc123; other=1".parse().unwrap());
        assert_eq!(token_from(&h).as_deref(), Some("abc123"));
        assert_eq!(random_token().unwrap().len(), 64);
        assert_eq!(random_password().unwrap().len(), 14);
    }
}
