//! Site-wide settings: design, home-page texts, catalog filters, photo slots, SEO, notifications.

use axum::{
    Json,
    extract::{Path, State},
};
use serde_json::{Value, json};

use super::{
    auth::{Area, User},
    resources::is_media_path,
};
use crate::{AppState, error::ApiError, notify};

/// Setting → who may change it, and how the change is described in the activity feed.
fn rule(key: &str) -> Option<(Area, &'static str)> {
    match key {
        "design" => Some((Area::Content, "Изменён внешний вид сайта")),
        "texts" => Some((Area::Content, "Опубликованы тексты главной страницы")),
        "catalog" => Some((Area::Content, "Изменены фильтры каталога")),
        "slots" => Some((Area::Content, "Заменено фото на главной странице")),
        "seo" => Some((Area::Content, "Изменены настройки SEO и аналитики")),
        "notify" => Some((Area::Owner, "Изменены настройки уведомлений")),
        _ => None,
    }
}

const SECTIONS: &[&str] = &["logos", "dirs", "steps", "corp", "news", "vue", "about", "cta", "contacts"];

fn one_of(v: &mut Value, key: &str, allowed: &[&str], default: &str) {
    if !v[key].as_str().is_some_and(|s| allowed.contains(&s)) {
        v[key] = json!(default);
    }
}

/// The public site trusts the design settings, so they are brought to a known shape before saving:
/// unknown values become defaults, every home-page block is present exactly once.
fn normalize_design(mut d: Value) -> Result<Value, ApiError> {
    if !d.is_object() {
        return Err(ApiError::Invalid("design".into()));
    }
    one_of(&mut d, "accent", &["green", "forest", "emerald", "lime", "teal"], "green");
    one_of(&mut d, "theme", &["light", "dark", "auto"], "light");
    one_of(&mut d, "font", &["geist", "onest", "manrope", "tech"], "geist");
    one_of(&mut d, "photos", &["natural", "soft", "mono", "brand"], "soft");
    one_of(&mut d, "threadsLevel", &["calm", "normal", "vivid"], "calm");
    one_of(&mut d, "marquee", &["slow", "normal", "fast", "off"], "normal");
    one_of(&mut d, "ctaMode", &["team", "photo"], "team");
    for flag in ["threads", "announce", "badges", "newsHero", "preloader", "reveal"] {
        d[flag] = json!(d[flag].as_bool().unwrap_or(flag != "newsHero"));
    }
    d["boardRows"] = json!(d["boardRows"].as_i64().unwrap_or(6).clamp(3, 8));
    let mut sections: Vec<Value> = Vec::new();
    for s in d["sections"].as_array().into_iter().flatten() {
        let id = s["id"].as_str().unwrap_or("");
        if SECTIONS.contains(&id) && !sections.iter().any(|x| x["id"] == id) {
            sections.push(json!({ "id": id, "on": s["on"] != false }));
        }
    }
    for (i, id) in SECTIONS.iter().enumerate() {
        if !sections.iter().any(|x| x["id"] == *id) {
            sections.insert(i.min(sections.len()), json!({ "id": id, "on": true }));
        }
    }
    d["sections"] = json!(sections);
    let bar = &d["bar"];
    let link = bar["link"].as_str().unwrap_or("next");
    d["bar"] = json!({
        "on": bar["on"] == true,
        "text": if bar["text"].is_object() || bar["text"].is_string() { bar["text"].clone() } else { json!({ "ru": "" }) },
        "cta": if bar["cta"].is_object() || bar["cta"].is_string() { bar["cta"].clone() } else { json!({ "ru": "" }) },
        "link": if link == "next" || link.is_empty() || (link.starts_with('/') && !link.starts_with("//")) { link } else { "next" },
    });
    Ok(d)
}

/// The home page puts these into `src` and `href`, so photos must be ours and links ordinary web links.
fn check_texts(t: &Value) -> Result<(), ApiError> {
    if let Some(email) = t["email"].as_str() {
        let ok = email.split_once('@').is_some_and(|(name, host)| !name.is_empty() && host.contains('.'));
        if !ok || email.chars().any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '?' | '&')) {
            return Err(ApiError::Invalid("email".into()));
        }
    }
    for m in t["team"].as_array().into_iter().flatten() {
        let link = m["telegram"].as_str().unwrap_or("");
        if !(link.is_empty() || link.starts_with("https://")) {
            return Err(ApiError::Invalid("telegram".into()));
        }
        if !is_media_path(m["photo"].as_str().unwrap_or("")) {
            return Err(ApiError::Invalid("photo".into()));
        }
    }
    Ok(())
}

/// Photo places on the home page hold library photos only.
fn check_slots(slots: &Value) -> Result<(), ApiError> {
    let ours = |v: &Value| v.as_str().is_some_and(|s| !s.is_empty() && is_media_path(s));
    if slots.as_object().is_some_and(|o| o.values().all(ours)) { Ok(()) } else { Err(ApiError::Invalid("photo".into())) }
}

/// Counter ids and verification codes end up in the pages' `<script>` and `<meta>` tags, so only their real shapes pass.
/// (The site checks the ids again before printing them.)
fn check_seo(seo: &Value) -> Result<(), ApiError> {
    let text = |key: &str| seo[key].as_str().unwrap_or("");
    let word = |s: &str| s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    let (ga, ym) = (text("ga"), text("ym"));
    let ga_ok = ga.is_empty()
        || ga.get(..2).is_some_and(|p| {
            p.eq_ignore_ascii_case("G-") && (6..=12).contains(&(ga.len() - 2)) && ga[2..].chars().all(|c| c.is_ascii_alphanumeric())
        });
    if !ga_ok {
        return Err(ApiError::Invalid("ga".into()));
    }
    if !(ym.is_empty() || ((5..=10).contains(&ym.len()) && ym.chars().all(|c| c.is_ascii_digit()))) {
        return Err(ApiError::Invalid("ym".into()));
    }
    for key in ["gsc", "ywm"] {
        let code = text(key);
        if !(code.is_empty() || ((10..=120).contains(&code.len()) && word(code))) {
            return Err(ApiError::Invalid(key.into()));
        }
    }
    // A value of another type would not be a string above: refuse it instead of saving something the site cannot read
    if ["ga", "ym", "gsc", "ywm"].iter().any(|k| !(seo[*k].is_null() || seo[*k].is_string())) {
        return Err(ApiError::Invalid("counter".into()));
    }
    Ok(())
}

pub async fn all(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    // Notification settings (chat ids, e-mail addresses) are the owner's business only
    let v: Value =
        sqlx::query_scalar("select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from settings where key <> 'notify' or $1")
            .bind(user.can(Area::Owner))
            .fetch_one(&st.db)
            .await?;
    Ok(Json(v))
}

pub async fn put(
    State(st): State<AppState>,
    user: User,
    Path(key): Path<String>,
    Json(input): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let (area, title) = rule(&key).ok_or(ApiError::NotFound)?;
    user.require(area)?;
    if !input.is_object() {
        return Err(ApiError::Invalid("body".into()));
    }
    let value = match key.as_str() {
        "design" => normalize_design(input)?,
        "texts" => check_texts(&input).map(|()| input)?,
        "slots" => check_slots(&input).map(|()| input)?,
        "seo" => check_seo(&input).map(|()| input)?,
        _ => input,
    };
    // Keys the admin panel did not send (added by a newer version, say) keep their saved values
    let saved: Value = sqlx::query_scalar(
        "insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = settings.value || excluded.value returning value",
    )
    .bind(&key)
    .bind(&value)
    .fetch_one(&st.db)
    .await?;
    notify::emit(&st, notify::Event::site(title.to_string(), user.id)).await;
    notify::refresh_site(&st, &["site"]);
    Ok(Json(saved))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_and_photo_places_take_only_safe_links() {
        assert!(check_texts(&json!({ "email": "info@gtc.example", "team": [{ "telegram": "https://t.me/gtc", "photo": "/media/a.webp" }, { "telegram": "", "photo": "" }] })).is_ok());
        assert!(check_texts(&json!({ "h1": { "ru": "Курсы" } })).is_ok());
        assert!(check_texts(&json!({ "team": [{ "telegram": "javascript:alert(1)" }] })).is_err());
        assert!(check_texts(&json!({ "team": [{ "telegram": "", "photo": "https://elsewhere.example/a.png" }] })).is_err());
        assert!(check_texts(&json!({ "email": "not an address" })).is_err());
        assert!(check_slots(&json!({ "vue": "/media/vue.webp" })).is_ok());
        assert!(check_slots(&json!({ "vue": "//elsewhere.example/x.png" })).is_err());
        assert!(check_slots(&json!({ "vue": "" })).is_err());
    }

    #[test]
    fn design_is_brought_to_a_known_shape() {
        let d = normalize_design(json!({
            "accent": "pink", "font": "onest", "boardRows": 99, "threads": false,
            "sections": [{ "id": "cta", "on": false }, { "id": "nope" }, { "id": "cta" }],
            "bar": { "on": true, "text": { "ru": "Набор" }, "link": "https://evil.example" }
        }))
        .unwrap();
        assert_eq!(d["accent"], "green");
        assert_eq!(d["font"], "onest");
        assert_eq!(d["boardRows"], 8);
        assert_eq!(d["threads"], false);
        assert_eq!(d["reveal"], true);
        let ids: Vec<&str> = d["sections"].as_array().unwrap().iter().map(|s| s["id"].as_str().unwrap()).collect();
        assert_eq!(ids.len(), SECTIONS.len());
        assert!(SECTIONS.iter().all(|s| ids.contains(s)));
        assert_eq!(d["sections"].as_array().unwrap().iter().find(|s| s["id"] == "cta").unwrap()["on"], false);
        assert_eq!(d["bar"]["link"], "next");
        assert!(normalize_design(json!([])).is_err());
    }

    #[test]
    fn counters_take_only_real_ids() {
        assert!(check_seo(&json!({ "ga": "", "ym": "", "gsc": "", "ywm": "" })).is_ok());
        assert!(check_seo(&json!({ "pages": {} })).is_ok());
        assert!(check_seo(&json!({ "ga": "G-AB12CD34EF", "ym": "98765432", "gsc": "abc_DEF-123456", "ywm": "0123456789abcdef" })).is_ok());
        assert!(check_seo(&json!({ "ga": "g-ab12cd34" })).is_ok());
        for bad in [
            json!({ "ga": "<script>alert(1)</script>" }),
            json!({ "ga": "G-" }),
            json!({ "ga": "UA-1234567" }),
            json!({ "ga": "G-AB12CD34');alert(1)//" }),
            json!({ "ga": "G-АБВГДЕЖЗ" }),
            json!({ "ym": "12" }),
            json!({ "ym": "1234567a" }),
            json!({ "gsc": "\"><script>" }),
            json!({ "ywm": "short" }),
            json!({ "ym": 98765432 }),
        ] {
            assert!(check_seo(&bad).is_err(), "{bad}");
        }
    }
}
