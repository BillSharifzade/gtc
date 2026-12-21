//! E-mail through Microsoft 365 (Microsoft Graph). The site signs in as its own app registration
//! (OAuth client credentials) and sends from one mailbox. Everything goes over HTTPS, so the server
//! needs no open mail port, and the mail is trusted because Microsoft itself sends it.

use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::config::Graph;

/// The access token and when to stop using it, shared by every e-mail the API sends.
#[derive(Default)]
pub struct TokenCache(Mutex<Option<(String, Instant)>>);

/// What the app asks for: the Graph permissions an administrator granted it (Mail.Send).
const SCOPE: &str = "https://graph.microsoft.com/.default";

/// A cached token, or a new one from Microsoft's sign-in. It is renewed 5 minutes before it expires.
async fn token(http: &reqwest::Client, g: &Graph, cache: &TokenCache) -> Result<String, String> {
    let mut slot = cache.0.lock().await;
    if let Some((token, until)) = slot.as_ref()
        && Instant::now() < *until
    {
        return Ok(token.clone());
    }
    let url = format!("{}/{}/oauth2/v2.0/token", g.login_url, g.tenant);
    let form = [("grant_type", "client_credentials"), ("client_id", &g.client_id), ("client_secret", &g.secret), ("scope", SCOPE)];
    let res = http.post(&url).form(&form).send().await.map_err(|e| format!("Microsoft sign-in is not reachable: {e}"))?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or_default();
    let Some(token) = body["access_token"].as_str().filter(|_| status.is_success()) else {
        // e.g. AADSTS7000215 (wrong secret) or AADSTS7000222 (the secret has expired); the first line is enough
        let why = body["error_description"].as_str().or(body["error"].as_str()).unwrap_or("no details");
        return Err(format!("Microsoft refused the sign-in ({status}): {}", why.lines().next().unwrap_or(why)));
    };
    let life = body["expires_in"].as_u64().unwrap_or(3600);
    *slot = Some((token.to_string(), Instant::now() + Duration::from_secs(life.saturating_sub(300).max(60))));
    Ok(token.to_string())
}

/// Sends one plain-text e-mail from the configured mailbox to `to`.
pub async fn send(http: &reqwest::Client, g: &Graph, cache: &TokenCache, to: &str, subject: &str, text: &str) -> Result<(), String> {
    let token = token(http, g, cache).await?;
    let mut url = reqwest::Url::parse(&g.api_url).map_err(|e| format!("MS_GRAPH_URL is not valid: {e}"))?;
    url.path_segments_mut().map_err(|()| "MS_GRAPH_URL is not valid".to_string())?.pop_if_empty().extend([
        "v1.0",
        "users",
        &g.sender,
        "sendMail",
    ]);
    let mail = json!({
        "message": {
            "subject": subject,
            "body": { "contentType": "Text", "content": text },
            "toRecipients": [{ "emailAddress": { "address": to } }],
        },
        "saveToSentItems": false,
    });
    let res = http.post(url).bearer_auth(&token).json(&mail).send().await.map_err(|e| format!("Microsoft Graph is not reachable: {e}"))?;
    let status = res.status();
    if status.is_success() {
        return Ok(());
    }
    if status == reqwest::StatusCode::UNAUTHORIZED {
        // the token was revoked or the app changed: sign in again next time
        *cache.0.lock().await = None;
    }
    let body: Value = res.json().await.unwrap_or_default();
    Err(format!("Microsoft did not send the e-mail ({status}): {}", body["error"]["message"].as_str().unwrap_or("no details")))
}

#[cfg(test)]
mod tests {
    use std::sync::{Arc, Mutex as StdMutex};

    use axum::{body::to_bytes, extract::Request, http::StatusCode, response::IntoResponse};

    use super::*;

    /// What the fake Microsoft saw: the path, the Authorization header and the body of each request.
    type Seen = Arc<StdMutex<Vec<(String, String, String)>>>;

    /// A stand-in for Microsoft's sign-in and Graph. `send_status` is what sendMail answers.
    async fn fake_microsoft(send_status: StatusCode) -> (String, Seen) {
        let seen: Seen = Arc::default();
        let log = seen.clone();
        let app = axum::Router::new().fallback(move |req: Request| {
            let log = log.clone();
            async move {
                let path = req.uri().path().to_string();
                let auth = req.headers().get("authorization").and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
                let body = String::from_utf8(to_bytes(req.into_body(), 1 << 20).await.unwrap().to_vec()).unwrap();
                log.lock().unwrap().push((path.clone(), auth, body));
                if path.ends_with("/oauth2/v2.0/token") {
                    axum::Json(json!({ "token_type": "Bearer", "expires_in": 3599, "access_token": "token-1" })).into_response()
                } else if send_status.is_success() {
                    StatusCode::ACCEPTED.into_response()
                } else {
                    (send_status, axum::Json(json!({ "error": { "code": "ErrorAccessDenied", "message": "Access is denied." } }))).into_response()
                }
            }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        (base, seen)
    }

    fn graph(base: &str) -> Graph {
        Graph {
            tenant: "tenant-1".into(),
            client_id: "client-1".into(),
            secret: "secret-1".into(),
            sender: "info@gtc.test".into(),
            login_url: base.into(),
            api_url: base.into(),
        }
    }

    #[tokio::test]
    async fn signs_in_once_and_sends_each_email_from_the_mailbox() {
        let (base, seen) = fake_microsoft(StatusCode::ACCEPTED).await;
        let (http, g, cache) = (reqwest::Client::new(), graph(&base), TokenCache::default());
        send(&http, &g, &cache, "a@gtc.test", "Новая заявка № 7", "Строка 1\nСтрока 2").await.unwrap();
        send(&http, &g, &cache, "b@gtc.test", "Тема", "Текст").await.unwrap();

        let seen = seen.lock().unwrap();
        assert_eq!(seen.len(), 3, "one sign-in, then two e-mails");
        let (path, _, form) = &seen[0];
        assert_eq!(path, "/tenant-1/oauth2/v2.0/token");
        for part in ["grant_type=client_credentials", "client_id=client-1", "client_secret=secret-1", "scope=https%3A%2F%2Fgraph.microsoft.com%2F.default"] {
            assert!(form.contains(part), "{part} in {form}");
        }
        let (path, auth, body) = &seen[1];
        assert_eq!(path, "/v1.0/users/info@gtc.test/sendMail");
        assert_eq!(auth, "Bearer token-1");
        let body: Value = serde_json::from_str(body).unwrap();
        assert_eq!(body["message"]["subject"], "Новая заявка № 7");
        assert_eq!(body["message"]["body"], json!({ "contentType": "Text", "content": "Строка 1\nСтрока 2" }));
        assert_eq!(body["message"]["toRecipients"], json!([{ "emailAddress": { "address": "a@gtc.test" } }]));
        assert_eq!(body["saveToSentItems"], false);
        assert_eq!(seen[2].0, "/v1.0/users/info@gtc.test/sendMail");
    }

    #[tokio::test]
    async fn a_refusal_is_reported_and_a_401_drops_the_token() {
        let (base, seen) = fake_microsoft(StatusCode::FORBIDDEN).await;
        let (http, g, cache) = (reqwest::Client::new(), graph(&base), TokenCache::default());
        let err = send(&http, &g, &cache, "a@gtc.test", "s", "t").await.unwrap_err();
        assert!(err.contains("403") && err.contains("Access is denied."), "{err}");
        assert!(cache.0.lock().await.is_some(), "a 403 keeps the token: signing in again would not help");

        let (base, seen401) = fake_microsoft(StatusCode::UNAUTHORIZED).await;
        let g = graph(&base);
        assert!(send(&http, &g, &cache, "a@gtc.test", "s", "t").await.is_err());
        assert!(cache.0.lock().await.is_none(), "after a 401 the next e-mail signs in again");
        assert_eq!(seen.lock().unwrap().len(), 2);
        assert_eq!(seen401.lock().unwrap().len(), 1, "the cached token was still used for that attempt");
    }

    #[tokio::test]
    async fn a_refused_sign_in_says_why() {
        let app = axum::Router::new().fallback(|| async {
            (
                StatusCode::UNAUTHORIZED,
                axum::Json(json!({ "error": "invalid_client", "error_description": "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x" })),
            )
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let err = send(&reqwest::Client::new(), &graph(&base), &TokenCache::default(), "a@gtc.test", "s", "t").await.unwrap_err();
        assert_eq!(err, "Microsoft refused the sign-in (401 Unauthorized): AADSTS7000215: Invalid client secret provided.");
    }
}
