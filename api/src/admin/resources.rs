//! Create, read, update and delete for the content the admin panel manages.
//!
//! All of these are plain rows, so one set of handlers serves every kind: the JSON keys are the
//! column names, PostgreSQL converts the values (`jsonb_populate_record`), and its constraints
//! reject what does not fit. Only the columns listed for a resource can be written.

use axum::{
    Json,
    extract::{Path, State},
};
use serde_json::{Map, Value, json};

use super::auth::{Area, User};
use crate::{AppState, error::ApiError, notify};

pub struct Resource {
    name: &'static str,
    table: &'static str,
    key: &'static str,
    /// The client chooses the key (short text ids like "cisco"); otherwise the database generates it.
    client_key: bool,
    columns: &'static [&'static str],
    order: &'static str,
    area: Area,
    /// Which cached parts of the site a change affects.
    tags: &'static [&'static str],
    /// What to call one item in the activity feed.
    noun: &'static str,
    /// Computed fields added to every row the panel reads (a jsonb expression over the row `t`), or "".
    extra: &'static str,
}

const RESOURCES: &[Resource] = &[
    Resource {
        name: "courses",
        table: "courses",
        key: "id",
        client_key: false,
        columns: &[
            "slug",
            "code",
            "short_name",
            "vendor_id",
            "category_id",
            "direction_id",
            "title",
            "subtitle",
            "description",
            "goals",
            "outcomes",
            "audience",
            "prerequisites",
            "program",
            "exam",
            "level",
            "days",
            "hours",
            "price",
            "currency",
            "cover",
            "published",
            "show_catalog",
            "show_home",
            "show_schedule",
            "seo",
        ],
        order: "t.created_at, t.slug",
        area: Area::Content,
        tags: &["courses"],
        noun: "курс",
        extra: "",
    },
    Resource {
        name: "sessions",
        table: "course_sessions",
        key: "id",
        client_key: false,
        columns: &["course_id", "starts_on", "office_id", "mode", "seats", "booked", "auto_seats", "hidden"],
        order: "t.starts_on, t.created_at",
        area: Area::Schedule,
        tags: &["courses"],
        noun: "дата курса",
        extra: "jsonb_build_object('taken', session_booked(t))",
    },
    Resource {
        name: "news",
        table: "news",
        key: "id",
        client_key: false,
        columns: &["slug", "kind", "date", "title", "excerpt", "cover", "pinned", "registration", "status", "blocks", "seo"],
        order: "t.date desc, t.created_at desc",
        area: Area::Content,
        tags: &["news"],
        noun: "новость",
        extra: "",
    },
    Resource {
        name: "pages",
        table: "pages",
        key: "id",
        client_key: false,
        columns: &["slug", "title", "status", "in_menu", "blocks", "seo"],
        order: "t.created_at",
        area: Area::Content,
        tags: &["pages", "site"],
        noun: "страница",
        extra: "",
    },
    Resource {
        name: "reviews",
        table: "reviews",
        key: "id",
        client_key: false,
        columns: &["position", "visible", "photo", "name", "role", "company", "course", "body"],
        order: "t.position, t.created_at",
        area: Area::Content,
        tags: &["site"],
        noun: "отзыв",
        extra: "",
    },
    Resource {
        name: "vendors",
        table: "vendors",
        key: "id",
        client_key: true,
        columns: &["position", "name", "description", "kind", "filters", "hidden"],
        order: "t.position, t.id",
        area: Area::Content,
        tags: &["site", "courses"],
        noun: "вендор",
        extra: "",
    },
    Resource {
        name: "categories",
        table: "vendor_categories",
        key: "id",
        client_key: true,
        columns: &["vendor_id", "position", "name", "hidden"],
        order: "t.vendor_id, t.position, t.id",
        area: Area::Content,
        tags: &["site", "courses"],
        noun: "категория",
        extra: "",
    },
    Resource {
        name: "directions",
        table: "directions",
        key: "id",
        client_key: true,
        columns: &["position", "name", "icon", "hidden"],
        order: "t.position, t.id",
        area: Area::Content,
        tags: &["site", "courses"],
        noun: "направление",
        extra: "",
    },
    Resource {
        name: "offices",
        table: "offices",
        key: "id",
        client_key: true,
        columns: &["position", "city", "country", "address", "tz", "phone", "phone2", "phone_cc", "telegram", "whatsapp", "note", "hidden"],
        order: "t.position, t.id",
        area: Area::Content,
        tags: &["site", "courses"],
        noun: "офис",
        extra: "",
    },
    Resource {
        name: "redirects",
        table: "redirects",
        key: "from_path",
        client_key: true,
        columns: &["to_path"],
        order: "t.from_path",
        area: Area::Content,
        tags: &["redirects"],
        noun: "переадресация",
        extra: "",
    },
];

fn find(name: &str) -> Result<&'static Resource, ApiError> {
    RESOURCES.iter().find(|r| r.name == name).ok_or(ApiError::NotFound)
}

/// Localized fields that must have a Russian value.
const REQUIRED_RU: &[&str] = &["title", "name", "city", "body"];

/// Columns that are on/off switches.
const SWITCHES: &[&str] =
    &["hidden", "published", "visible", "show_catalog", "show_home", "show_schedule", "pinned", "registration", "in_menu", "auto_seats"];

/// Page addresses that belong to the site itself.
const RESERVED: &[&str] =
    &["courses", "schedule", "news", "admin", "preview", "api", "media", "hooks", "fonts", "ru", "en", "sitemap", "robots"];

/// Lower-case latin letters, digits and single hyphens: safe in an address.
fn is_slug(s: &str) -> bool {
    !s.is_empty() && s.split('-').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()))
}

pub(super) fn is_media_path(s: &str) -> bool {
    s.is_empty() || (s.starts_with("/media/") && !s.contains(".."))
}

fn is_web_link(s: &str) -> bool {
    s.is_empty() || s.starts_with("https://") || s.starts_with("http://")
}

/// Photos must be ours (/media/...), links must be ordinary web links: nothing a visitor's browser
/// would run or fetch from somewhere unexpected.
fn check_blocks(blocks: &Value) -> Result<(), ApiError> {
    let list = blocks.as_array().ok_or_else(|| ApiError::Invalid("blocks".into()))?;
    for b in list {
        let ok = b["src"].as_str().is_none_or(is_media_path)
            && b["items"].as_array().is_none_or(|items| items.iter().all(|x| x.as_str().is_some_and(is_media_path)))
            && b["url"].as_str().is_none_or(|u| is_web_link(u) || is_media_path(u));
        if !ok || !b["type"].is_string() {
            return Err(ApiError::Invalid("blocks".into()));
        }
    }
    Ok(())
}

/// Keeps only the columns this resource allows and checks what the database cannot.
fn clean(res: &Resource, input: Value, creating: bool) -> Result<Map<String, Value>, ApiError> {
    let Value::Object(input) = input else { return Err(ApiError::Invalid("body".into())) };
    let mut out = Map::new();
    for (k, v) in input {
        if res.columns.contains(&k.as_str()) || (creating && res.client_key && k == res.key) {
            out.insert(k, v);
        }
    }
    if out.is_empty() {
        return Err(ApiError::Invalid("empty".into()));
    }
    for field in REQUIRED_RU {
        let Some(v) = out.get(*field) else { continue };
        // "name" of a review is a plain string; localized ones are {"ru": ...}
        let filled = match v {
            Value::String(s) => !s.trim().is_empty(),
            Value::Object(o) => o.get("ru").and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty()),
            _ => false,
        };
        if !filled {
            return Err(ApiError::Validation(vec![(field, "required")]));
        }
    }
    // Switches are true or false: PostgreSQL would also take "yes", "on" or "1" and quietly flip one
    for field in SWITCHES {
        if out.get(*field).is_some_and(|v| !v.is_boolean()) {
            return Err(ApiError::Validation(vec![(field, "invalid")]));
        }
    }
    for field in ["cover", "photo"] {
        if out.get(field).and_then(Value::as_str).is_some_and(|s| !is_media_path(s)) {
            return Err(ApiError::Validation(vec![(if field == "cover" { "cover" } else { "photo" }, "invalid")]));
        }
    }
    if out.get("telegram").and_then(Value::as_str).is_some_and(|s| !(s.is_empty() || s.starts_with("https://"))) {
        return Err(ApiError::Validation(vec![("telegram", "invalid")]));
    }
    if out.get("whatsapp").and_then(Value::as_str).is_some_and(|s| !s.chars().all(|c| c.is_ascii_digit())) {
        return Err(ApiError::Validation(vec![("whatsapp", "invalid")]));
    }
    // The phone country code without "+": the application form picks the number format by it
    if res.name == "offices"
        && out.get("phone_cc").is_some_and(|v| !v.as_str().is_some_and(|s| s.len() <= 4 && s.chars().all(|c| c.is_ascii_digit())))
    {
        return Err(ApiError::Validation(vec![("phone_cc", "invalid")]));
    }
    // A time zone name like Asia/Almaty: the site shows the office's local time with it
    if res.name == "offices"
        && out.get("tz").is_some_and(|v| {
            !v.as_str().is_some_and(|s| {
                s.len() <= 64
                    && s.split_once('/').is_some_and(|(area, place)| {
                        !area.is_empty()
                            && !place.is_empty()
                            && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '_' | '-' | '+'))
                    })
            })
        })
    {
        return Err(ApiError::Validation(vec![("tz", "invalid")]));
    }
    if let Some(blocks) = out.get("blocks") {
        check_blocks(blocks)?;
    }
    if let Some(slug) = out.get("slug") {
        let slug = slug.as_str().unwrap_or("");
        if !is_slug(slug) || slug.len() > 120 {
            return Err(ApiError::Validation(vec![("slug", "invalid")]));
        }
        // A page lives at /<slug>, where the site's own sections already are
        if res.name == "pages" && RESERVED.contains(&slug) {
            return Err(ApiError::Validation(vec![("slug", "reserved")]));
        }
    }
    if res.client_key
        && res.name != "redirects"
        && let Some(id) = out.get(res.key)
        && !id.as_str().is_some_and(|s| is_slug(s) && s.len() <= 40)
    {
        return Err(ApiError::Validation(vec![("id", "invalid")]));
    }
    if res.name == "redirects" {
        let from_ok = out
            .get("from_path")
            .is_none_or(|v| v.as_str().is_some_and(|s| s.starts_with('/') && !s.starts_with("//") && s.len() > 1 && s.len() <= 300));
        // Only pages of this site: a redirect to another site would let our address be used to disguise a foreign link
        let to_ok = out.get("to_path").is_none_or(|v| {
            v.as_str().is_some_and(|s| s.starts_with('/') && !s.starts_with("//") && !s.contains(char::is_whitespace) && s.len() <= 300)
        });
        // The site's own sections must stay reachable: a redirect from one of them would hide it
        let own = out.get("from_path").and_then(Value::as_str).is_some_and(|s| {
            // "/courses" and "/en/courses" are ours; "/courses/an-old-long-name" and "/en/courses/an-old-long-name" may redirect
            let path = s.trim_end_matches('/');
            let section = path.strip_prefix("/en").filter(|rest| rest.is_empty() || rest.starts_with('/')).unwrap_or(path);
            section.is_empty() || section.strip_prefix('/').is_some_and(|first| RESERVED.contains(&first))
        });
        if !from_ok || own {
            return Err(ApiError::Validation(vec![("from_path", if own { "reserved" } else { "invalid" })]));
        }
        if !to_ok {
            return Err(ApiError::Validation(vec![("to_path", "invalid")]));
        }
    }
    if creating && res.client_key && !out.contains_key(res.key) {
        return Err(ApiError::Validation(vec![("id", "required")]));
    }
    Ok(out)
}

/// A short human name of a saved row for the activity feed: "CCNA", "О центре", "Алматы".
async fn label(st: &AppState, res: &Resource, row: &Value) -> String {
    if res.name == "sessions" {
        let found: Option<String> = sqlx::query_scalar(
            "select coalesce(nullif(c.code, ''), c.title->>'ru') || ', ' || to_char(s.starts_on, 'DD.MM.YYYY')
             from course_sessions s join courses c on c.id = s.course_id where s.id::text = $1",
        )
        .bind(row["id"].as_str().unwrap_or_default())
        .fetch_optional(&st.db)
        .await
        .ok()
        .flatten();
        return found.unwrap_or_default();
    }
    for k in ["code", "title", "name", "city", "from_path"] {
        let text = match &row[k] {
            Value::String(s) => s.as_str(),
            Value::Object(o) => o.get("ru").and_then(Value::as_str).unwrap_or(""),
            _ => "",
        };
        if !text.trim().is_empty() {
            return text.chars().take(80).collect();
        }
    }
    String::new()
}

async fn changed(st: &AppState, res: &Resource, user: &User, verb: &str, row: &Value) {
    let what = label(st, res, row).await;
    notify::emit(st, notify::Event::site(format!("{verb}: {} {what}", res.noun).trim().to_string(), user.id)).await;
    if !res.tags.is_empty() {
        notify::refresh_site(st, res.tags);
    }
}

/// The activity feed says «Скрыто с сайта» or «Показано на сайте» when only the switch of a row was pressed.
fn verb_of(keys: &[String], row: &Value) -> &'static str {
    let [key] = keys else { return "Изменено" };
    let shown = match key.as_str() {
        "hidden" => row["hidden"].as_bool().map(|h| !h),
        "published" | "visible" => row[key.as_str()].as_bool(),
        "status" => row["status"].as_str().map(|s| s == "published"),
        _ => None,
    };
    match shown {
        Some(true) => "Показано на сайте",
        Some(false) => "Скрыто с сайта",
        None => "Изменено",
    }
}

/// Free seats of a session, for the "few seats left" and "group is full" warnings.
async fn seats_left(st: &AppState, id: &str) -> Option<i32> {
    sqlx::query_scalar("select s.seats - session_booked(s) from course_sessions s where s.id::text = $1")
        .bind(id)
        .fetch_optional(&st.db)
        .await
        .ok()
        .flatten()
}

pub async fn seat_warnings(st: &AppState, session_id: &str, before: Option<i32>, actor: Option<uuid::Uuid>) {
    let (Some(before), Some(after)) = (before, seats_left(st, session_id).await) else { return };
    let kind = if after <= 0 && before > 0 {
        "full"
    } else if after <= 4 && before > 4 {
        "seats"
    } else {
        return;
    };
    let name: String = sqlx::query_scalar(
        "select coalesce(nullif(c.code, ''), c.title->>'ru') || ', ' || to_char(s.starts_on, 'DD.MM') from course_sessions s join courses c on c.id = s.course_id where s.id::text = $1",
    )
    .bind(session_id)
    .fetch_optional(&st.db)
    .await
    .ok()
    .flatten()
    .unwrap_or_default();
    let title = if kind == "full" {
        format!("Группа заполнена: {name}")
    } else {
        format!("Осталось мест: {after} — {name}")
    };
    notify::emit(st, notify::Event { kind, title, html: String::new(), text: String::new(), lead_id: None, actor }).await;
}

/// A row as the panel reads it: every column, plus the resource's computed fields.
fn row_sql(res: &Resource) -> String {
    if res.extra.is_empty() { "to_jsonb(t)".into() } else { format!("to_jsonb(t) || {}", res.extra) }
}

async fn read(st: &AppState, res: &Resource, id: &str) -> Result<Value, ApiError> {
    let sql = format!("select {} from {} t where t.{}::text = $1", row_sql(res), res.table, res.key);
    let row: Option<Value> = sqlx::query_scalar(&sql).bind(id).fetch_optional(&st.db).await?;
    row.ok_or(ApiError::NotFound)
}

/// After a write: the saved row, with computed fields when the resource has them.
async fn saved(st: &AppState, res: &Resource, row: Value) -> Result<Value, ApiError> {
    if res.extra.is_empty() {
        return Ok(row);
    }
    let id = row[res.key].as_str().unwrap_or_default().to_string();
    read(st, res, &id).await
}

pub async fn list(State(st): State<AppState>, _user: User, Path(name): Path<String>) -> Result<Json<Value>, ApiError> {
    let res = find(&name)?;
    let sql = format!("select coalesce(jsonb_agg({} order by {}), '[]'::jsonb) from {} t", row_sql(res), res.order, res.table);
    Ok(Json(sqlx::query_scalar(&sql).fetch_one(&st.db).await?))
}

pub async fn get(State(st): State<AppState>, _user: User, Path((name, id)): Path<(String, String)>) -> Result<Json<Value>, ApiError> {
    Ok(Json(read(&st, find(&name)?, &id).await?))
}

pub async fn create(
    State(st): State<AppState>,
    user: User,
    Path(name): Path<String>,
    Json(input): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let res = find(&name)?;
    user.require(res.area)?;
    let data = clean(res, input, true)?;
    let cols = data.keys().map(String::as_str).collect::<Vec<_>>().join(", ");
    let sql = format!(
        "insert into {t} ({cols}) select {cols} from jsonb_populate_record(null::{t}, $1) returning to_jsonb({t}.*)",
        t = res.table
    );
    let row: Value = sqlx::query_scalar(&sql).bind(Value::Object(data)).fetch_one(&st.db).await?;
    changed(&st, res, &user, "Добавлено", &row).await;
    Ok(Json(saved(&st, res, row).await?))
}

pub async fn update(
    State(st): State<AppState>,
    user: User,
    Path((name, id)): Path<(String, String)>,
    Json(input): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let res = find(&name)?;
    user.require(res.area)?;
    let data = clean(res, input, false)?;
    let data_keys: Vec<String> = data.keys().cloned().collect();
    let before = if res.name == "sessions" { seats_left(&st, &id).await } else { None };
    let cols = data.keys().map(String::as_str).collect::<Vec<_>>().join(", ");
    let sql = format!(
        "update {t} t set ({cols}) = (select {cols} from jsonb_populate_record(null::{t}, $1)) where t.{k}::text = $2 returning to_jsonb(t.*)",
        t = res.table,
        k = res.key
    );
    let row: Option<Value> = sqlx::query_scalar(&sql).bind(Value::Object(data)).bind(&id).fetch_optional(&st.db).await?;
    let row = row.ok_or(ApiError::NotFound)?;
    changed(&st, res, &user, verb_of(&data_keys, &row), &row).await;
    if res.name == "sessions" {
        seat_warnings(&st, &id, before, Some(user.id)).await;
    }
    Ok(Json(saved(&st, res, row).await?))
}

pub async fn delete(State(st): State<AppState>, user: User, Path((name, id)): Path<(String, String)>) -> Result<Json<Value>, ApiError> {
    let res = find(&name)?;
    user.require(res.area)?;
    let sql = format!("delete from {t} t where t.{k}::text = $1 returning to_jsonb(t.*)", t = res.table, k = res.key);
    let row: Option<Value> = sqlx::query_scalar(&sql).bind(&id).fetch_optional(&st.db).await?;
    let row = row.ok_or(ApiError::NotFound)?;
    changed(&st, res, &user, "Удалено", &row).await;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_listed_columns_are_written() {
        let res = find("courses").unwrap();
        let data = clean(res, json!({ "title": { "ru": "Курс" }, "id": "x", "created_at": "2020-01-01", "days": 3 }), true).unwrap();
        assert_eq!(data.keys().cloned().collect::<Vec<_>>(), ["days", "title"]);
        // text ids are chosen by the client, on create only
        let vendors = find("vendors").unwrap();
        assert!(clean(vendors, json!({ "id": "juniper", "name": { "ru": "Juniper" } }), true).unwrap().contains_key("id"));
        assert!(!clean(vendors, json!({ "id": "juniper", "position": 3 }), false).unwrap().contains_key("id"));
        assert!(clean(vendors, json!({ "name": { "ru": "Juniper" } }), true).is_err());
    }

    #[test]
    fn a_lone_switch_is_named_in_the_feed() {
        let keys = |k: &str| vec![k.to_string()];
        assert_eq!(verb_of(&keys("hidden"), &json!({ "hidden": true })), "Скрыто с сайта");
        assert_eq!(verb_of(&keys("hidden"), &json!({ "hidden": false })), "Показано на сайте");
        assert_eq!(verb_of(&keys("published"), &json!({ "published": false })), "Скрыто с сайта");
        assert_eq!(verb_of(&keys("status"), &json!({ "status": "published" })), "Показано на сайте");
        assert_eq!(verb_of(&keys("title"), &json!({})), "Изменено");
        assert_eq!(verb_of(&["hidden".into(), "name".into()], &json!({ "hidden": true })), "Изменено");
        assert!(clean(find("sessions").unwrap(), json!({ "hidden": "yes" }), false).is_err());
        assert!(clean(find("courses").unwrap(), json!({ "published": 1 }), false).is_err());
        assert!(clean(find("offices").unwrap(), json!({ "hidden": true }), false).is_ok());
        // every resource with a place on the site can be hidden
        for name in ["vendors", "categories", "directions", "offices", "sessions"] {
            assert!(find(name).unwrap().columns.contains(&"hidden"), "{name}");
        }
    }

    #[test]
    fn addresses_are_checked() {
        assert!(is_slug("ccna-200-301") && !is_slug("CCNA") && !is_slug("a--b") && !is_slug("-a") && !is_slug("a b") && !is_slug(""));
        let pages = find("pages").unwrap();
        assert!(clean(pages, json!({ "slug": "news" }), false).is_err());
        assert!(clean(pages, json!({ "slug": "o-centre" }), false).is_ok());
        let redirects = find("redirects").unwrap();
        assert!(clean(redirects, json!({ "from_path": "/old", "to_path": "/courses" }), true).is_ok());
        assert!(clean(redirects, json!({ "from_path": "old", "to_path": "/courses" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/courses", "to_path": "/news" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/news/", "to_path": "/courses" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/en", "to_path": "/courses" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/en/courses/", "to_path": "/courses" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/en/courses/an-old-course-2", "to_path": "/en/courses/ccna" }), true).is_ok());
        assert!(clean(redirects, json!({ "from_path": "/en/our-courses", "to_path": "/en/courses" }), true).is_ok());
        assert!(clean(redirects, json!({ "from_path": "/english-club", "to_path": "/courses" }), true).is_ok());
        assert!(clean(redirects, json!({ "from_path": "/courses/old-course", "to_path": "/courses/ccna" }), true).is_ok());
        assert!(clean(redirects, json!({ "from_path": "/old", "to_path": "//evil.example" }), true).is_err());
        assert!(clean(redirects, json!({ "from_path": "/old", "to_path": "https://evil.example/" }), true).is_err());
        assert!(clean(find("vendors").unwrap(), json!({ "id": "Bad Id", "name": { "ru": "X" } }), true).is_err());
    }

    #[test]
    fn rejects_empty_titles_foreign_photos_and_script_links() {
        let courses = find("courses").unwrap();
        assert!(clean(courses, json!({ "title": { "ru": "  ", "en": "Course" } }), false).is_err());
        assert!(clean(courses, json!({ "cover": "https://evil.example/x.png" }), false).is_err());
        assert!(clean(courses, json!({ "cover": "/media/../secret" }), false).is_err());
        assert!(clean(courses, json!({ "cover": "/media/photo.webp" }), false).is_ok());
        let offices = find("offices").unwrap();
        assert!(clean(offices, json!({ "telegram": "javascript:alert(1)" }), false).is_err());
        assert!(clean(offices, json!({ "telegram": "https://t.me/gtc", "whatsapp": "992900000000" }), false).is_ok());
        assert!(clean(offices, json!({ "phone_cc": "992" }), false).is_ok());
        assert!(clean(offices, json!({ "phone_cc": "" }), false).is_ok());
        assert!(clean(offices, json!({ "phone_cc": "+7" }), false).is_err());
        assert!(clean(offices, json!({ "phone_cc": "constructor" }), false).is_err());
        assert!(clean(offices, json!({ "tz": "Asia/Dushanbe" }), false).is_ok());
        assert!(clean(offices, json!({ "tz": "America/Argentina/Buenos_Aires" }), false).is_ok());
        assert!(clean(offices, json!({ "tz": "<b>" }), false).is_err());
        assert!(clean(offices, json!({ "tz": "Almaty" }), false).is_err());
        assert!(clean(offices, json!({ "tz": 5 }), false).is_err());
        let news = find("news").unwrap();
        assert!(clean(news, json!({ "blocks": [{ "type": "image", "src": "http://x/y.png" }] }), false).is_err());
        assert!(clean(news, json!({ "blocks": [{ "type": "video", "url": "javascript:x" }] }), false).is_err());
        assert!(clean(news, json!({ "blocks": [{ "type": "gallery", "items": ["/media/a.webp"] }, { "type": "video", "url": "https://youtu.be/abcdefghijk" }] }), false).is_ok());
    }
}
