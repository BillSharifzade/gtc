//! Telegram: notifications for staff, and connecting a chat to them.
//!
//! A chat is connected from the admin panel: it shows a link to the bot with a one-time code,
//! the person opens it and presses Start, the bot receives "/start <code>" and the chat appears
//! in the notification settings. The bot is polled (no public webhook address is needed).

use std::time::Duration;

use serde_json::{Value, json};

use crate::AppState;

pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

async fn call(st: &AppState, method: &str, body: &Value, timeout: Duration) -> Option<Value> {
    let token = st.cfg.telegram_token.as_deref()?;
    let url = format!("{}/bot{token}/{method}", st.cfg.telegram_api);
    match st.http.post(&url).json(body).timeout(timeout).send().await {
        Ok(r) => r.json::<Value>().await.ok(),
        // The error text carries the bot token inside the URL, so log only its kind
        Err(e) => {
            if !e.is_timeout() {
                tracing::warn!(method, connect = e.is_connect(), "telegram request failed");
            }
            None
        }
    }
}

/// Sends an HTML message to the given chats. Returns how many received it.
pub async fn send(st: &AppState, chats: &[i64], text: &str) -> usize {
    let mut sent = 0;
    for chat in chats {
        let body = json!({ "chat_id": chat, "text": text, "parse_mode": "HTML", "disable_web_page_preview": true });
        match call(st, "sendMessage", &body, Duration::from_secs(10)).await {
            Some(r) if r["ok"] == true => sent += 1,
            Some(r) => tracing::warn!(chat, reason = %r["description"], "telegram refused the message"),
            None => {}
        }
    }
    sent
}

/// Adds a chat to the notification settings, once.
async fn connect_chat(st: &AppState, chat_id: i64, name: &str) -> sqlx::Result<()> {
    sqlx::query(
        r#"
        update settings set value = jsonb_set(value, '{telegram}',
          coalesce((select jsonb_agg(c) from jsonb_array_elements(coalesce(value->'telegram', '[]'::jsonb)) c where (c->>'chat_id')::bigint <> $1), '[]'::jsonb)
          || jsonb_build_object('chat_id', $1, 'name', $2, 'on', true))
        where key = 'notify'
        "#,
    )
    .bind(chat_id)
    .bind(name)
    .execute(&st.db)
    .await?;
    Ok(())
}

async fn handle(st: &AppState, update: &Value) {
    let msg = &update["message"];
    let (Some(chat_id), Some(text)) = (msg["chat"]["id"].as_i64(), msg["text"].as_str()) else { return };
    let Some(rest) = text.strip_prefix("/start") else { return };
    // "/start CODE" in a private chat, "/start@BotName CODE" in a group
    let code = rest.split_whitespace().last().filter(|c| !c.starts_with('@')).unwrap_or("");
    let known: Option<String> =
        match sqlx::query_scalar("delete from telegram_links where code = $1 and created_at > now() - interval '1 day' returning code")
            .bind(code)
            .fetch_optional(&st.db)
            .await
        {
            Ok(v) => v,
            Err(e) => {
                tracing::error!(error = %e, "telegram link lookup failed");
                return;
            }
        };
    let reply = if known.is_some() {
        let chat = &msg["chat"];
        let name = chat["title"].as_str().map(str::to_string).unwrap_or_else(|| {
            [chat["first_name"].as_str(), chat["last_name"].as_str()].into_iter().flatten().collect::<Vec<_>>().join(" ")
        });
        let name: String = if name.trim().is_empty() { format!("Чат {chat_id}") } else { name.chars().take(80).collect() };
        match connect_chat(st, chat_id, &name).await {
            Ok(()) => "✅ Чат подключён. Сюда будут приходить уведомления с сайта Green Train Center: новые заявки и смена их статусов.",
            Err(e) => {
                tracing::error!(error = %e, "cannot save the telegram chat");
                "Не удалось подключить чат. Попробуйте ещё раз из админ-панели."
            }
        }
    } else {
        "Этот бот присылает сотрудникам Green Train Center уведомления с сайта. Чтобы подключить чат, откройте админ-панель → «Уведомления» → «Подключить чат»."
    };
    send(st, &[chat_id], reply).await;
}

/// Runs for the life of the server: learns the bot's name, then waits for messages to the bot.
pub async fn poll(st: AppState) {
    if st.cfg.telegram_token.is_none() {
        return;
    }
    loop {
        if let Some(me) = call(&st, "getMe", &json!({}), Duration::from_secs(10)).await {
            if let Some(name) = me["result"]["username"].as_str() {
                *st.bot_name.write().await = Some(name.to_string());
                tracing::info!(bot = name, "telegram bot is connected");
                break;
            }
            tracing::warn!(reason = %me["description"], "telegram rejected the bot token");
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
    let mut offset = 0i64;
    loop {
        let body = json!({ "offset": offset, "timeout": 50, "allowed_updates": ["message"] });
        match call(&st, "getUpdates", &body, Duration::from_secs(65)).await {
            Some(r) if r["ok"] == true => {
                for update in r["result"].as_array().into_iter().flatten() {
                    offset = offset.max(update["update_id"].as_i64().unwrap_or(0) + 1);
                    handle(&st, update).await;
                }
            }
            Some(r) => {
                // 409: another program (the old bot's webhook) is already receiving this bot's messages
                tracing::warn!(reason = %r["description"], "telegram getUpdates refused; chats cannot be connected until it works");
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
            None => tokio::time::sleep(Duration::from_secs(5)).await,
        }
    }
}
