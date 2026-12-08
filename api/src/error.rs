use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("not found")]
    NotFound,
    /// Not signed in, or the session has expired.
    #[error("unauthorized")]
    Unauthorized,
    /// Signed in, but the role does not allow this.
    #[error("forbidden")]
    Forbidden,
    /// Field name → reason code ("required", "invalid", ...). The site turns codes into messages.
    #[error("validation failed")]
    Validation(Vec<(&'static str, &'static str)>),
    /// The request is well-formed but cannot be accepted; the string is a short reason code.
    #[error("invalid: {0}")]
    Invalid(String),
    /// The change clashes with existing data, e.g. an address that is already taken.
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("too many requests")]
    RateLimited,
    #[error(transparent)]
    Db(#[from] sqlx::Error),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, body) = match &self {
            ApiError::NotFound => (StatusCode::NOT_FOUND, json!({ "error": "not_found" })),
            ApiError::Unauthorized => (StatusCode::UNAUTHORIZED, json!({ "error": "unauthorized" })),
            ApiError::Forbidden => (StatusCode::FORBIDDEN, json!({ "error": "forbidden" })),
            ApiError::Validation(fields) => {
                let map: serde_json::Map<String, serde_json::Value> = fields.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
                (StatusCode::UNPROCESSABLE_ENTITY, json!({ "error": "validation", "fields": map }))
            }
            ApiError::Invalid(reason) => (StatusCode::UNPROCESSABLE_ENTITY, json!({ "error": "invalid", "reason": reason })),
            ApiError::Conflict(reason) => (StatusCode::CONFLICT, json!({ "error": "conflict", "reason": reason })),
            ApiError::RateLimited => (StatusCode::TOO_MANY_REQUESTS, json!({ "error": "rate_limited" })),
            // Constraint violations are the caller's mistake, not ours: say which rule was broken
            ApiError::Db(sqlx::Error::Database(db)) if db.code().is_some_and(|c| c.starts_with("23") || c.starts_with("22")) => {
                let code = db.code().unwrap_or_default().to_string();
                let rule = db.constraint().unwrap_or_default().to_string();
                match code.as_str() {
                    "23505" => (StatusCode::CONFLICT, json!({ "error": "conflict", "reason": "taken", "rule": rule })),
                    "23503" => (StatusCode::CONFLICT, json!({ "error": "conflict", "reason": "in_use", "rule": rule })),
                    _ => (StatusCode::UNPROCESSABLE_ENTITY, json!({ "error": "invalid", "reason": "value", "rule": rule })),
                }
            }
            ApiError::Db(e) => {
                tracing::error!(error = %e, "database error");
                (StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": "internal" }))
            }
            ApiError::Other(e) => {
                tracing::error!(error = %e, "internal error");
                (StatusCode::INTERNAL_SERVER_ERROR, json!({ "error": "internal" }))
            }
        };
        (status, Json(body)).into_response()
    }
}
