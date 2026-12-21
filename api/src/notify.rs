//! Telling the staff that something happened: the bell in the admin panel, Telegram, e-mail.
//! Which events go where is set in the admin panel («Уведомления», the `notify` setting).

use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor, message::header::ContentType};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{AppState, graph, telegram};

pub struct Event {
    /// new | status | seats | full | site
    pub kind: &'static str,
    /// One line for the bell and the e-mail subject.
    pub title: String,
    /// The Telegram message (HTML). Empty: the title is used.
    pub html: String,
    /// The e-mail body (plain text). Empty: the title is used.
    pub text: String,
    pub lead_id: Option<i64>,
    pub actor: Option<Uuid>,
}

impl Event {
    pub fn site(title: String, actor: Uuid) -> Self {
        Self { kind: "site", title, html: String::new(), text: String::new(), lead_id: None, actor: Some(actor) }
    }
}

/// The saved notification settings, with defaults when a part is missing.
pub async fn settings(st: &AppState) -> Value {
    sqlx::query_scalar::<_, Value>("select value from settings where key = 'notify'")
        .fetch_optional(&st.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| json!({}))
}

fn recipients(cfg: &Value, st: &AppState) -> (Vec<i64>, Vec<String>) {
    let mut chats: Vec<i64> =
        cfg["telegram"].as_array().into_iter().flatten().filter(|c| c["on"] != false).filter_map(|c| c["chat_id"].as_i64()).collect();
    chats.extend(&st.cfg.telegram_chats);
    chats.sort_unstable();
    chats.dedup();
    let emails = cfg["email"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["on"] != false)
        .filter_map(|c| c["addr"].as_str().map(str::to_string))
        .collect();
    (chats, emails)
}

/// Whether e-mail can be sent at all: through Microsoft 365 or a mail server.
pub fn mail_ready(st: &AppState) -> bool {
    st.cfg.graph.is_some() || st.cfg.smtp_url.is_some()
}

/// Sends the e-mail to each address separately. Microsoft 365 is used when it is set up, else the mail server.
async fn send_mail(st: &AppState, to: &[String], subject: &str, body: &str) -> usize {
    if let Some(g) = &st.cfg.graph {
        let mut sent = 0;
        for addr in to {
            match graph::send(&st.http, g, &st.graph_token, addr, subject, body).await {
                Ok(()) => sent += 1,
                Err(e) => tracing::warn!(error = %e, "e-mail was not sent"),
            }
        }
        return sent;
    }
    let Some(url) = st.cfg.smtp_url.as_deref() else { return 0 };
    let mailer = match AsyncSmtpTransport::<Tokio1Executor>::from_url(url) {
        Ok(b) => b.build(),
        Err(e) => {
            tracing::warn!(error = %e, "SMTP_URL is not valid");
            return 0;
        }
    };
    let Ok(from) = st.cfg.smtp_from.parse() else {
        tracing::warn!("SMTP_FROM is not a valid address");
        return 0;
    };
    let mut sent = 0;
    for addr in to {
        let Ok(rcpt) = addr.parse() else { continue };
        let mail =
            Message::builder().from(Clone::clone(&from)).to(rcpt).subject(subject).header(ContentType::TEXT_PLAIN).body(body.to_string());
        match mail {
            Ok(m) => match mailer.send(m).await {
                Ok(_) => sent += 1,
                Err(e) => tracing::warn!(error = %e, "e-mail was not sent"),
            },
            Err(e) => tracing::warn!(error = %e, "cannot build the e-mail"),
        }
    }
    sent
}

/// Records the event for the bell and sends it to Telegram and e-mail, as the settings say.
/// Returns the outside channels it goes to. Sending happens in the background.
pub async fn emit(st: &AppState, ev: Event) -> Vec<String> {
    let cfg = settings(st).await;
    let rule = &cfg["events"][ev.kind];
    let (chats, emails) = recipients(&cfg, st);
    let to_tg = rule["tg"] != false && st.cfg.telegram_token.is_some() && !chats.is_empty();
    let to_mail = rule["email"] == true && mail_ready(st) && !emails.is_empty();
    let mut channels = Vec::new();
    if to_tg {
        channels.push("telegram".to_string());
    }
    if to_mail {
        channels.push("email".to_string());
    }
    if rule["admin"] != false {
        let saved = sqlx::query("insert into activity (kind, body, lead_id, actor_id, channels) values ($1, $2, $3, $4, $5)")
            .bind(ev.kind)
            .bind(&ev.title)
            .bind(ev.lead_id)
            .bind(ev.actor)
            .bind(&channels)
            .execute(&st.db)
            .await;
        if let Err(e) = saved {
            tracing::error!(error = %e, "cannot record activity");
        }
    }
    if to_tg || to_mail {
        let st = st.clone();
        tokio::spawn(async move {
            if to_tg {
                let html = if ev.html.is_empty() { telegram::escape(&ev.title) } else { ev.html };
                telegram::send(&st, &chats, &html).await;
            }
            if to_mail {
                let text = if ev.text.is_empty() { ev.title.clone() } else { ev.text };
                send_mail(&st, &emails, &ev.title, &text).await;
            }
        });
    }
    channels
}

/// Asks the site to drop its cached copies, so a saved change is visible at once.
pub fn refresh_site(st: &AppState, tags: &[&str]) {
    let Some(secret) = st.cfg.revalidate_secret.clone() else { return };
    let (st, tags) = (st.clone(), tags.iter().map(|t| t.to_string()).collect::<Vec<_>>());
    tokio::spawn(async move {
        let url = format!("{}/hooks/revalidate", st.cfg.web_url);
        let res = st.http.post(&url).header("x-revalidate-secret", secret).json(&json!({ "tags": tags })).send().await;
        match res {
            Ok(r) if r.status().is_success() => {}
            Ok(r) => tracing::warn!(status = %r.status(), "the site refused to refresh its cache"),
            Err(e) => tracing::debug!(error = %e, "the site is not reachable for a cache refresh"),
        }
    });
}
