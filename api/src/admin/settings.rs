//! Site-wide settings: design, home-page texts, the footer, interface texts, catalog filters, photo slots, SEO, notifications.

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
        "footer" => Some((Area::Content, "Изменён подвал сайта")),
        "dict" => Some((Area::Content, "Изменены тексты интерфейса")),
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
    // The hero badges: the number is counted up by a script, so it must be a number
    let trained = &t["badges"]["trained"]["value"];
    if !(trained.is_null() || trained.as_u64().is_some_and(|n| n <= 10_000_000)) {
        return Err(ApiError::Invalid("badges".into()));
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

/// A translatable text: a string, or `{"ru": "...", "en": "..."}` with string values.
fn is_loc(v: &Value) -> bool {
    v.is_string() || v.as_object().is_some_and(|o| o.iter().all(|(k, x)| (k == "ru" || k == "en") && x.is_string()))
}

/// A link the site may print in `href`: our own page, an https address, mail or phone.
fn link_ok(url: &str) -> bool {
    let shape = (url.starts_with("https://") && url.len() > 8)
        || (url.starts_with('/') && !url.starts_with("//"))
        || (url.starts_with("mailto:") && url.contains('@'))
        || (url.starts_with("tel:") && url.len() > 5);
    shape && url.len() <= 300 && !url.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '<' | '>' | '"' | '\'' | '`' | '\\'))
}

/// Standard footer links that can be hidden.
const FOOTER_STANDARD: &[&str] = &["catalog", "schedule", "exams", "corporate", "about", "news", "reviews", "offices", "email", "phones"];

/// The footer: the line under the logo, extra links by column, hidden standard links, the copyright line.
/// Brought to a known shape: the site trusts it.
fn normalize_footer(f: Value) -> Result<Value, ApiError> {
    if !f.is_object() {
        return Err(ApiError::Invalid("footer".into()));
    }
    let text = |key: &str| -> Result<Value, ApiError> {
        match &f[key] {
            Value::Null => Ok(json!({ "ru": "" })),
            v if is_loc(v) => Ok(v.clone()),
            _ => Err(ApiError::Invalid(key.into())),
        }
    };
    let mut links = Vec::new();
    for l in f["links"].as_array().into_iter().flatten() {
        let url = l["url"].as_str().unwrap_or("").trim();
        if !link_ok(url) {
            return Err(ApiError::Invalid("link".into()));
        }
        let label = &l["label"];
        let named = match label {
            Value::String(s) => !s.trim().is_empty(),
            Value::Object(o) => o.get("ru").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()),
            _ => false,
        };
        if !is_loc(label) || !named {
            return Err(ApiError::Invalid("label".into()));
        }
        let col = l["col"].as_str().filter(|c| ["learn", "center", "contact"].contains(c)).unwrap_or("center");
        links.push(json!({ "label": label, "url": url, "col": col }));
    }
    if links.len() > 30 {
        return Err(ApiError::Invalid("links".into()));
    }
    let mut hide: Vec<&str> = f["hide"].as_array().into_iter().flatten().filter_map(Value::as_str).filter(|h| FOOTER_STANDARD.contains(h)).collect();
    hide.dedup();
    Ok(json!({ "blurb": text("blurb")?, "copyright": text("copyright")?, "links": links, "hide": hide }))
}

/// Interface texts the site writes itself (buttons, menu, headings), replaced in the admin panel:
/// `{"v": 1, "ru": {"nav.apply": "..."}, "en": {...}}`. The `v` keeps the API from treating it as one translatable
/// text, so each site gets both maps and picks its own. The site uses an entry only for a text it has and only if
/// the {placeholders} are kept, so here the shape is checked; blank entries mean "the standard text".
fn normalize_dict(d: Value) -> Result<Value, ApiError> {
    if !d.is_object() {
        return Err(ApiError::Invalid("dict".into()));
    }
    let mut out = json!({ "v": 1, "ru": {}, "en": {} });
    for lang in ["ru", "en"] {
        let map = match &d[lang] {
            Value::Null => continue,
            Value::Object(m) if m.len() <= 1000 => m,
            _ => return Err(ApiError::Invalid("dict".into())),
        };
        for (key, v) in map {
            let key_ok = key.len() <= 80 && key.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric()));
            let Some(text) = v.as_str() else { return Err(ApiError::Invalid("dict".into())) };
            if !key_ok || text.chars().count() > 1000 || text.chars().any(|c| c.is_control() && c != '\n') {
                return Err(ApiError::Invalid("dict".into()));
            }
            if !text.trim().is_empty() {
                out[lang][key] = json!(text);
            }
        }
    }
    Ok(out)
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
        "footer" => normalize_footer(input)?,
        "dict" => normalize_dict(input)?,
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
    fn the_footer_takes_known_columns_and_safe_links() {
        let f = normalize_footer(json!({
            "blurb": { "ru": "Учебный центр", "en": "Training centre" },
            "links": [
                { "label": { "ru": "Telegram" }, "url": "https://t.me/gtc", "col": "contact" },
                { "label": "Политика", "url": "/privacy", "col": "nowhere" },
                { "label": { "ru": "Почта" }, "url": "mailto:info@gtc.example" }
            ],
            "hide": ["exams", "exams", "unknown"]
        }))
        .unwrap();
        assert_eq!(f["links"][0]["col"], "contact");
        assert_eq!(f["links"][1]["col"], "center", "an unknown column becomes «Центр»");
        assert_eq!(f["hide"], json!(["exams"]));
        assert_eq!(f["copyright"], json!({ "ru": "" }));
        for bad in [
            json!({ "links": [{ "label": "x", "url": "javascript:alert(1)" }] }),
            json!({ "links": [{ "label": "x", "url": "//evil.example" }] }),
            json!({ "links": [{ "label": "x", "url": "http://plain.example" }] }),
            json!({ "links": [{ "label": "x", "url": "https://a.example/\"onmouseover=\"x" }] }),
            json!({ "links": [{ "label": { "ru": " " }, "url": "https://a.example" }] }),
            json!({ "links": [{ "label": { "ru": "x", "de": "y" }, "url": "https://a.example" }] }),
            json!({ "blurb": 5 }),
            json!([]),
        ] {
            assert!(normalize_footer(bad.clone()).is_err(), "{bad}");
        }
    }

    #[test]
    fn interface_texts_keep_their_shape() {
        let d = normalize_dict(json!({ "ru": { "nav.apply": "Записаться", "footer.learn": "  ", "catalog.found.0": "Найден" }, "en": { "nav.apply": "Enroll" } })).unwrap();
        assert_eq!(d, json!({ "v": 1, "ru": { "nav.apply": "Записаться", "catalog.found.0": "Найден" }, "en": { "nav.apply": "Enroll" } }));
        assert_eq!(normalize_dict(json!({})).unwrap(), json!({ "v": 1, "ru": {}, "en": {} }), "both languages are always there");
        for bad in [
            json!({ "ru": { "nav.apply": 5 } }),
            json!({ "ru": { "../x": "y" } }),
            json!({ "ru": { "nav..apply": "y" } }),
            json!({ "ru": { "nav.apply": "a\u{0000}b" } }),
            json!({ "ru": "text" }),
            json!([]),
        ] {
            assert!(normalize_dict(bad.clone()).is_err(), "{bad}");
        }
        assert!(check_texts(&json!({ "badges": { "trained": { "value": 12000 } } })).is_ok());
        assert!(check_texts(&json!({ "badges": { "trained": { "value": "lots" } } })).is_err());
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
