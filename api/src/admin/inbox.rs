//! Applications in the admin panel: the list, one application with its history, status and notes.

use axum::{
    Json,
    extract::{Path, Query, State},
    http::header,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    auth::{Area, User},
    resources::seat_warnings,
};
use crate::{AppState, error::ApiError, notify, telegram};

pub fn status_name(s: &str) -> &'static str {
    match s {
        "new" => "Новая",
        "work" => "В работе",
        "enrolled" => "Записан",
        "declined" => "Отказ",
        _ => "—",
    }
}

/// One application as JSON, with the course and session it refers to.
const LEAD: &str = r#"
  jsonb_build_object(
    'id', l.id, 'created_at', l.created_at, 'status', l.status, 'kind', l.kind, 'name', l.name, 'phone', l.phone,
    'email', l.email, 'company', l.company, 'format', l.format, 'seats', l.seats, 'comment', l.comment, 'topic', l.topic,
    'note', l.note, 'source', l.source, 'locale', l.locale,
    'course', (select jsonb_build_object('id', c.id, 'slug', c.slug, 'code', c.code, 'title', c.title->>'ru') from courses c where c.id = l.course_id),
    'session', (select jsonb_build_object('id', s.id, 'starts_on', s.starts_on, 'ends_on', s.starts_on + (c.days - 1),
                       'office', (select o.city->>'ru' from offices o where o.id = s.office_id))
                from course_sessions s join courses c on c.id = s.course_id where s.id = l.session_id),
    'changed_at', (select max(e.at) from lead_events e where e.lead_id = l.id and e.kind = 'status')
  )
"#;

#[derive(Deserialize)]
pub struct ListQuery {
    #[serde(default)]
    status: String,
    #[serde(default)]
    q: String,
}

pub async fn list(State(st): State<AppState>, user: User, Query(q): Query<ListQuery>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Leads)?;
    let needle = q.q.trim().to_lowercase();
    let digits: String = needle.chars().filter(char::is_ascii_digit).collect();
    let sql = format!(
        r#"
        select jsonb_build_object(
          'counts', (select coalesce(jsonb_object_agg(status, n), '{{}}'::jsonb) from (select status, count(*) n from leads group by status) c),
          'items', (select coalesce(jsonb_agg(t.obj order by t.created_at desc), '[]'::jsonb) from (
            select l.created_at, {LEAD} as obj from leads l
            where ($1 = '' or l.status = $1)
              and ($2 = '' or lower(l.name) like '%' || $2 || '%' or lower(l.company) like '%' || $2 || '%' or lower(l.email) like '%' || $2 || '%'
                   or ($3 <> '' and l.phone_digits like '%' || $3 || '%'))
            order by l.created_at desc limit 500
          ) t)
        )
        "#
    );
    Ok(Json(sqlx::query_scalar(&sql).bind(&q.status).bind(&needle).bind(&digits).fetch_one(&st.db).await?))
}

async fn one(st: &AppState, id: i64) -> Result<Value, ApiError> {
    let sql = format!(
        r#"
        select {LEAD} || jsonb_build_object('events', (
          select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'body', e.body, 'channels', e.channels,
                                                       'by', (select u.name from users u where u.id = e.actor_id)) order by e.at desc, e.id desc), '[]'::jsonb)
          from lead_events e where e.lead_id = l.id))
        from leads l where l.id = $1
        "#
    );
    let row: Option<Value> = sqlx::query_scalar(&sql).bind(id).fetch_optional(&st.db).await?;
    row.ok_or(ApiError::NotFound)
}

pub async fn get(State(st): State<AppState>, user: User, Path(id): Path<i64>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Leads)?;
    Ok(Json(one(&st, id).await?))
}

#[derive(Deserialize)]
pub struct Patch {
    status: Option<String>,
    note: Option<String>,
}

pub async fn patch(State(st): State<AppState>, user: User, Path(id): Path<i64>, Json(input): Json<Patch>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Leads)?;
    let current: Option<(String, String, String, Option<uuid::Uuid>)> =
        sqlx::query_as("select status, note, name, session_id from leads where id = $1").bind(id).fetch_optional(&st.db).await?;
    let (old_status, old_note, name, session) = current.ok_or(ApiError::NotFound)?;
    let session = session.map(|s| s.to_string());

    if let Some(note) = input.note.as_deref().map(str::trim).filter(|n| *n != old_note) {
        let note: String = note.chars().take(2000).collect();
        let mut tx = st.db.begin().await?;
        sqlx::query("update leads set note = $2 where id = $1").bind(id).bind(&note).execute(&mut *tx).await?;
        if !note.is_empty() {
            let short: String = note.chars().take(120).collect();
            sqlx::query("insert into lead_events (lead_id, kind, body, actor_id) values ($1, 'note', $2, $3)")
                .bind(id)
                .bind(format!("Заметка: {short}"))
                .bind(user.id)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
    }

    if let Some(status) = input.status.as_deref().filter(|s| *s != old_status) {
        if status_name(status) == "—" {
            return Err(ApiError::Validation(vec![("status", "invalid")]));
        }
        let before = match &session {
            Some(s) => {
                sqlx::query_scalar("select s.seats - session_booked(s) from course_sessions s where s.id::text = $1")
                    .bind(s)
                    .fetch_optional(&st.db)
                    .await?
            }
            None => None,
        };
        sqlx::query("update leads set status = $2 where id = $1").bind(id).bind(status).execute(&st.db).await?;
        let change = format!("{} → {}", status_name(&old_status), status_name(status));
        let channels = notify::emit(
            &st,
            notify::Event {
                kind: "status",
                title: format!("{name}: {change}"),
                html: format!(
                    "<b>Заявка № {id}: {}</b>\n{}\nИзменил(а): {}\n\n<a href=\"{}/admin/leads?id={id}\">Открыть заявку</a>",
                    telegram::escape(&change),
                    telegram::escape(&name),
                    telegram::escape(&user.name),
                    st.cfg.site_url
                ),
                text: format!("Заявка № {id} ({name}): {change}.\nИзменил(а): {}.\n\n{}/admin/leads?id={id}", user.name, st.cfg.site_url),
                lead_id: Some(id),
                actor: Some(user.id),
            },
        )
        .await;
        sqlx::query("insert into lead_events (lead_id, kind, body, actor_id, channels) values ($1, 'status', $2, $3, $4)")
            .bind(id)
            .bind(format!("Статус: {change}"))
            .bind(user.id)
            .bind(&channels)
            .execute(&st.db)
            .await?;
        // An enrolled application takes a seat in a session that counts seats automatically
        if let Some(s) = &session {
            seat_warnings(&st, s, before, Some(user.id)).await;
            notify::refresh_site(&st, &["courses"]);
        }
    }
    Ok(Json(one(&st, id).await?))
}

pub async fn delete(State(st): State<AppState>, user: User, Path(id): Path<i64>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Leads)?;
    let done = sqlx::query("delete from leads where id = $1").bind(id).execute(&st.db).await?;
    if done.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    notify::refresh_site(&st, &["courses"]);
    Ok(Json(json!({ "ok": true })))
}

/// Every application as a file Excel opens directly (semicolon-separated, UTF-8 with a byte-order mark).
pub async fn export(State(st): State<AppState>, user: User) -> Result<Response, ApiError> {
    user.require(Area::Leads)?;
    type Row = (i64, String, String, String, String, String, String, String, String, i32, String, String, String, String);
    let rows: Vec<Row> = sqlx::query_as(
        r#"
        select l.id, to_char(l.created_at at time zone $1, 'DD.MM.YYYY HH24:MI'), l.name, l.phone, l.email, l.company,
          -- The same words the admin panel shows: what the request is about, then the course when there is one
          concat_ws(' · ',
            case l.kind when 'pick' then 'Подбор курса' when 'program' then 'Программа курса' when 'corp' then 'Обучение команды'
                        when 'exam' then 'Экзамен Pearson VUE' when 'event' then 'Мероприятие' when 'course' then null else l.kind end,
            (select coalesce(nullif(c.code, '') || ' — ', '') || (c.title->>'ru') from courses c where c.id = l.course_id),
            nullif(l.topic, '')),
          coalesce((select to_char(s.starts_on, 'DD.MM.YYYY') || coalesce(' · ' || (select o.city->>'ru' from offices o where o.id = s.office_id), ' · Онлайн')
                    from course_sessions s where s.id = l.session_id), ''),
          l.format, l.seats, l.status,
          coalesce((select to_char(max(e.at) at time zone $1, 'DD.MM.YYYY HH24:MI') from lead_events e where e.lead_id = l.id and e.kind = 'status'), ''),
          l.comment, l.note
        from leads l order by l.id
        "#,
    )
    .bind(&st.cfg.site_tz)
    .fetch_all(&st.db)
    .await?;
    let cell = |s: &str| format!("\"{}\"", s.replace('"', "\"\""));
    let mut csv = String::from("\u{feff}");
    csv.push_str(
        &[
            "№",
            "Пришла",
            "Имя",
            "Телефон",
            "Почта",
            "Компания",
            "Что интересует",
            "Дата курса",
            "Формат",
            "Слушателей",
            "Статус",
            "Статус изменён",
            "Комментарий",
            "Заметка",
        ]
        .map(cell)
        .join(";"),
    );
    for r in rows {
        let format = match r.8.as_str() {
            "offline" => "Очно",
            "online" => "Онлайн",
            _ => "",
        };
        let line = [
            r.0.to_string(),
            r.1,
            r.2,
            r.3,
            r.4,
            r.5,
            r.6,
            r.7,
            format.to_string(),
            r.9.to_string(),
            status_name(&r.10).to_string(),
            r.11,
            r.12,
            r.13,
        ];
        csv.push_str("\r\n");
        csv.push_str(&line.iter().map(|s| cell(s)).collect::<Vec<_>>().join(";"));
    }
    Ok((
        [(header::CONTENT_TYPE, "text/csv; charset=utf-8"), (header::CONTENT_DISPOSITION, "attachment; filename=\"gtc-zayavki.csv\"")],
        csv,
    )
        .into_response())
}
