use std::{env, fmt, net::SocketAddr, path::PathBuf};

use anyhow::{Context, Result};

/// Everything the API reads from the environment (see `.env.example`).
#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub bind: SocketAddr,
    /// Uploaded and seeded images, served at `/media/...`.
    pub media_dir: PathBuf,
    pub seed_dir: PathBuf,
    /// "Today" for schedules is taken in this time zone.
    pub site_tz: String,
    /// True behind our own reverse proxy: the client address comes from `X-Forwarded-For`.
    pub trust_proxy: bool,
    pub telegram_token: Option<String>,
    /// Chats that always receive notifications, besides the ones connected in the admin panel.
    pub telegram_chats: Vec<i64>,
    /// Base address of the Telegram Bot API (changed only in tests).
    pub telegram_api: String,
    /// Public address of the site: links in notifications, the allowed origin for the admin panel.
    pub site_url: String,
    /// Address of the Next.js server as the API sees it, for refreshing its cache after a save.
    pub web_url: String,
    pub revalidate_secret: Option<String>,
    /// Mail server for e-mail notifications, e.g. `smtps://user:password@mail.example.com`.
    pub smtp_url: Option<String>,
    pub smtp_from: String,
    /// E-mail through Microsoft 365 instead of a mail server. When set, `smtp_url` is not used.
    pub graph: Option<Graph>,
}

/// A Microsoft 365 app registration that may send mail (Microsoft Graph, permission Mail.Send).
/// Everything goes over HTTPS, so the server needs no open mail port and no change to the domain's DNS.
#[derive(Clone)]
pub struct Graph {
    pub tenant: String,
    pub client_id: String,
    pub secret: String,
    /// The mailbox the e-mail is sent from, e.g. `info@greentraincenter.com`.
    pub sender: String,
    /// Microsoft's sign-in and Graph addresses (changed only in tests).
    pub login_url: String,
    pub api_url: String,
}

impl fmt::Debug for Graph {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Graph").field("tenant", &self.tenant).field("client_id", &self.client_id).field("sender", &self.sender).finish_non_exhaustive()
    }
}

impl Graph {
    /// All four `MS_*` settings, or none. A partial or invalid set is reported and left off.
    fn from_env() -> Option<Self> {
        let [tenant, client_id, secret, sender] = ["MS_TENANT_ID", "MS_CLIENT_ID", "MS_CLIENT_SECRET", "MS_SENDER"].map(var);
        let (Some(tenant), Some(client_id), Some(secret), Some(sender)) = (tenant, client_id, secret, sender) else {
            if ["MS_TENANT_ID", "MS_CLIENT_ID", "MS_CLIENT_SECRET", "MS_SENDER"].iter().any(|k| var(k).is_some()) {
                tracing::warn!("Microsoft 365 e-mail needs all four: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET, MS_SENDER; it stays off");
            }
            return None;
        };
        if !sender.contains('@') || sender.contains(['/', '?', '#', ' ']) {
            tracing::warn!("MS_SENDER must be the sending mailbox's address; Microsoft 365 e-mail stays off");
            return None;
        }
        let url = |name, default: &str| var(name).unwrap_or_else(|| default.into()).trim_end_matches('/').to_string();
        Some(Self {
            tenant,
            client_id,
            secret,
            sender,
            login_url: url("MS_LOGIN_URL", "https://login.microsoftonline.com"),
            api_url: url("MS_GRAPH_URL", "https://graph.microsoft.com"),
        })
    }
}

fn var(name: &str) -> Option<String> {
    env::var(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let site_url = var("SITE_URL").unwrap_or_else(|| "http://localhost:3000".into()).trim_end_matches('/').to_string();
        Ok(Self {
            database_url: var("DATABASE_URL").context("DATABASE_URL is not set")?,
            bind: var("BIND").unwrap_or_else(|| "127.0.0.1:8080".into()).parse().context("BIND must look like 0.0.0.0:8080")?,
            media_dir: var("MEDIA_DIR").unwrap_or_else(|| "../data/media".into()).into(),
            seed_dir: var("SEED_DIR").unwrap_or_else(|| "seed".into()).into(),
            site_tz: var("SITE_TZ").unwrap_or_else(|| "Asia/Almaty".into()),
            trust_proxy: var("TRUST_PROXY").is_some_and(|v| v == "1" || v == "true"),
            telegram_token: var("TELEGRAM_BOT_TOKEN"),
            telegram_chats: var("TELEGRAM_CHAT_IDS").unwrap_or_default().split(',').filter_map(|s| s.trim().parse().ok()).collect(),
            telegram_api: var("TELEGRAM_API_URL").unwrap_or_else(|| "https://api.telegram.org".into()).trim_end_matches('/').to_string(),
            web_url: var("WEB_URL").unwrap_or_else(|| site_url.clone()).trim_end_matches('/').to_string(),
            revalidate_secret: var("REVALIDATE_SECRET"),
            smtp_url: var("SMTP_URL"),
            smtp_from: var("SMTP_FROM").unwrap_or_else(|| "Green Train Center <no-reply@localhost>".into()),
            graph: Graph::from_env(),
            site_url,
        })
    }

    /// Session cookies are marked Secure when the site is served over HTTPS.
    pub fn secure_cookies(&self) -> bool {
        self.site_url.starts_with("https://")
    }
}
