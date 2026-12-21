//! `POST /api/v1/leads` — an application from the site: a course, an exam, team training, an event.

use std::net::SocketAddr;

use axum::{
    Json,
    extract::{ConnectInfo, State},
    http::HeaderMap,
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::{AppState, error::ApiError, notify, telegram};

const KINDS: &[&str] = &["course", "corp", "exam", "pick", "program", "event"];

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct NewLead {
    kind: String,
    name: String,
    phone: String,
    email: String,
    company: String,
    /// Course slug.
    course: Option<String>,
    session: Option<Uuid>,
    /// News slug, for event registration.
    news: Option<String>,
    /// "offline" or "online".
    format: String,
    seats: Option<i32>,
    comment: String,
    exam: String,
    /// Office id, for exams.
    city: String,
    locale: String,
    consent: bool,
    /// Honeypot: people never see this field, bots fill it in.
    website: String,
}

fn clean(s: &str, max: usize) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

fn valid_email(s: &str) -> bool {
    let Some((local, domain)) = s.split_once('@') else { return false };
    s.len() <= 254
        && !local.is_empty()
        && !s.chars().any(char::is_whitespace)
        && !domain.contains('@')
        && domain.split('.').count() >= 2
        && domain.split('.').all(|p| !p.is_empty())
        && domain.rsplit('.').next().is_some_and(|tld| tld.len() >= 2)
}

/// The visitor's address: behind our proxy it is the last hop of `X-Forwarded-For`.
pub fn client_ip(headers: &HeaderMap, peer: SocketAddr, trust_proxy: bool) -> std::net::IpAddr {
    if trust_proxy {
        let forwarded = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit(',').next())
            .and_then(|v| v.trim().parse().ok());
        if let Some(ip) = forwarded {
            return ip;
        }
    }
    peer.ip()
}

pub async fn create(
    State(st): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(input): Json<NewLead>,
) -> Result<Json<Value>, ApiError> {
    // A bot filled the hidden field: answer "ok" and save nothing
    if !input.website.trim().is_empty() {
        return Ok(Json(json!({ "ok": true })));
    }
    let ip = client_ip(&headers, peer, st.cfg.trust_proxy);
    if !st.lead_limits.iter().all(|rule| rule.allow(ip)) {
        return Err(ApiError::RateLimited);
    }

    let kind = input.kind.as_str();
    let name = clean(&input.name, 100);
    let phone = clean(&input.phone, 32);
    let digits: String = phone.chars().filter(char::is_ascii_digit).collect();
    let email = clean(&input.email, 254);
    let company = clean(&input.company, 160);
    let comment: String = input.comment.trim().chars().take(2000).collect();
    let seats = input.seats.unwrap_or(1);
    let format = match input.format.as_str() {
        "offline" | "online" => input.format.as_str(),
        _ => "",
    };
    let locale = crate::i18n::pick(Some(input.locale.as_str()));

    let mut errors = Vec::new();
    if !KINDS.contains(&kind) {
        errors.push(("kind", "invalid"));
    }
    if name.chars().count() < 2 {
        errors.push(("name", "required"));
    }
    if !(9..=15).contains(&digits.len()) {
        errors.push(("phone", "invalid"));
    }
    if !email.is_empty() && !valid_email(&email) {
        errors.push(("email", "invalid"));
    }
    if kind == "corp" && company.is_empty() {
        errors.push(("company", "required"));
    }
    if !(1..=100).contains(&seats) {
        errors.push(("seats", "invalid"));
    }
    if !input.consent {
        errors.push(("consent", "required"));
    }
    if !errors.is_empty() {
        return Err(ApiError::Validation(errors));
    }

    // What the application is about
    let course: Option<(Uuid, String, String)> = match input.course.as_deref().filter(|s| !s.is_empty()) {
        Some(slug) => {
            sqlx::query_as("select c.id, coalesce(c.title->>'ru', ''), c.code from courses c where c.slug = $1 and course_public(c)")
                .bind(slug)
                .fetch_optional(&st.db)
                .await?
        }
        None => None,
    };
    let course_id = course.as_ref().map(|c| c.0);
    let session: Option<(Uuid, chrono::NaiveDate, Option<String>)> = match (input.session, course_id) {
        (Some(sid), Some(cid)) => {
            sqlx::query_as(
                "select s.id, s.starts_on, (select o.city->>'ru' from offices o where o.id = s.office_id)
                 from course_sessions s where s.id = $1 and s.course_id = $2 and s.starts_on >= (now() at time zone $3)::date and session_public(s)",
            )
            .bind(sid)
            .bind(cid)
            .bind(&st.cfg.site_tz)
            .fetch_optional(&st.db)
            .await?
        }
        _ => None,
    };
    let news: Option<(Uuid, String)> = match input.news.as_deref().filter(|s| !s.is_empty()) {
        Some(slug) => {
            sqlx::query_as("select id, coalesce(title->>'ru', '') from news where slug = $1 and status = 'published'")
                .bind(slug)
                .fetch_optional(&st.db)
                .await?
        }
        None => None,
    };
    let topic = match kind {
        "exam" => {
            let city: Option<String> =
                sqlx::query_scalar("select city->>'ru' from offices where id = $1").bind(&input.city).fetch_optional(&st.db).await?;
            [clean(&input.exam, 120), city.unwrap_or_default()].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ")
        }
        "event" => news.as_ref().map(|n| n.1.clone()).unwrap_or_default(),
        _ => String::new(),
    };

    // The same person pressing the button twice: answer "ok" without a second row
    let repeat: Option<i64> = sqlx::query_scalar(
        "select id from leads where phone_digits = $1 and kind = $2 and course_id is not distinct from $3 and news_id is not distinct from $4
         and created_at > now() - interval '10 minutes' limit 1",
    )
    .bind(&digits)
    .bind(kind)
    .bind(course_id)
    .bind(news.as_ref().map(|n| n.0))
    .fetch_optional(&st.db)
    .await?;
    if repeat.is_some() {
        return Ok(Json(json!({ "ok": true })));
    }
    // A flood from many addresses at once
    let recent: i64 =
        sqlx::query_scalar("select count(*) from leads where created_at > now() - interval '1 minute'").fetch_one(&st.db).await?;
    if recent >= 60 {
        return Err(ApiError::RateLimited);
    }

    let id: i64 = sqlx::query_scalar(
        "insert into leads (kind, name, phone, phone_digits, email, company, course_id, session_id, news_id, format, seats, comment, topic, locale)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) returning id",
    )
    .bind(kind)
    .bind(&name)
    .bind(&phone)
    .bind(&digits)
    .bind(&email)
    .bind(&company)
    .bind(course_id)
    .bind(session.as_ref().map(|s| s.0))
    .bind(news.as_ref().map(|n| n.0))
    .bind(format)
    .bind(seats)
    .bind(&comment)
    .bind(&topic)
    .bind(locale)
    .fetch_one(&st.db)
    .await?;
    tracing::info!(lead = id, kind, "new lead");

    // Tell the managers, after the visitor already has the answer
    let subject = match kind {
        "course" | "program" => course
            .as_ref()
            .map(|c| if c.2.is_empty() { c.1.clone() } else { format!("{} — {}", c.2, c.1) })
            .unwrap_or_else(|| "Курс".into()),
        "corp" => "Обучение команды".into(),
        "exam" => format!("Экзамен Pearson VUE{}", if topic.is_empty() { String::new() } else { format!(": {topic}") }),
        "event" => format!("Мероприятие: {topic}"),
        _ => course.as_ref().map(|c| format!("Подбор курса · {}", c.1)).unwrap_or_else(|| "Подбор курса".into()),
    };
    let e = telegram::escape;
    let mut lines =
        vec![format!("<b>{} № {id}</b>", if kind == "program" { "Запрос программы курса" } else { "Новая заявка" }), e(&subject)];
    if let Some((_, start, city)) = &session {
        lines.push(format!("Старт {} · {}", start.format("%d.%m.%Y"), e(city.as_deref().unwrap_or("Онлайн"))));
    }
    lines.push(String::new());
    lines.push(format!("<b>{}</b>", e(&name)));
    lines.push(format!("Телефон: {}", e(&phone)));
    if !email.is_empty() {
        lines.push(format!("Почта: {}", e(&email)));
    }
    if !company.is_empty() {
        lines.push(format!("Компания: {}", e(&company)));
    }
    if kind == "course" || kind == "corp" {
        let fmt = match format {
            "offline" => "Очно · ",
            "online" => "Онлайн · ",
            _ => "",
        };
        lines.push(format!("{fmt}слушателей: {seats}"));
    }
    if !comment.is_empty() {
        lines.push(format!("\n«{}»", e(&comment)));
    }
    // The same facts as plain text, for e-mail
    let mut plain = vec![format!("{} № {id}", if kind == "program" { "Запрос программы курса" } else { "Новая заявка" }), subject.clone()];
    if let Some((_, start, city)) = &session {
        plain.push(format!("Старт {} · {}", start.format("%d.%m.%Y"), city.as_deref().unwrap_or("Онлайн")));
    }
    plain.push(String::new());
    plain.push(name.clone());
    plain.push(format!("Телефон: {phone}"));
    if !email.is_empty() {
        plain.push(format!("Почта: {email}"));
    }
    if !company.is_empty() {
        plain.push(format!("Компания: {company}"));
    }
    if !comment.is_empty() {
        plain.push(format!("\n«{comment}»"));
    }
    plain.push(format!("\n{}/admin/leads?id={id}", st.cfg.site_url));
    lines.push(format!("\n<a href=\"{}/admin/leads?id={id}\">Открыть заявку</a> · язык сайта: {locale}", st.cfg.site_url));

    let channels = notify::emit(
        &st,
        notify::Event {
            kind: "new",
            title: format!("Новая заявка: {name} — {subject}"),
            html: lines.join("\n"),
            text: plain.join("\n"),
            lead_id: Some(id),
            actor: None,
        },
    )
    .await;
    sqlx::query("insert into lead_events (lead_id, kind, body, channels) values ($1, 'new', 'Заявка с сайта', $2)")
        .bind(id)
        .bind(&channels)
        .execute(&st.db)
        .await?;

    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_check() {
        assert!(valid_email("name@company.com"));
        assert!(valid_email("a.b+c@mail.example.tj"));
        for bad in [
            "",
            "name",
            "name@",
            "@company.com",
            "name@company",
            "na me@company.com",
            "name@company..com",
            "name@@company.com",
            "name@company.c",
        ] {
            assert!(!valid_email(bad), "{bad}");
        }
    }

    #[test]
    fn cleans_whitespace_and_length() {
        assert_eq!(clean("  Фируза \n  Рахимова ", 100), "Фируза Рахимова");
        assert_eq!(clean("абвгд", 3), "абв");
    }

    #[test]
    fn forwarded_address_is_used_only_behind_our_proxy() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "203.0.113.9, 198.51.100.7".parse().unwrap());
        let peer: SocketAddr = "10.0.0.5:1234".parse().unwrap();
        assert_eq!(client_ip(&h, peer, true).to_string(), "198.51.100.7");
        assert_eq!(client_ip(&h, peer, false).to_string(), "10.0.0.5");
    }
}
