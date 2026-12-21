//! The dashboard and the notification bell.

use axum::{Json, extract::State};
use serde_json::{Value, json};

use super::auth::{Area, User};
use crate::{AppState, error::ApiError};

/// Numbers for the first screen of the admin panel. Parts a role may not see come back empty.
pub async fn dashboard(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    let leads = user.can(Area::Leads);
    let v: Value = sqlx::query_scalar(
        r#"
        with today as (select (now() at time zone $1)::date as d)
        select jsonb_build_object(
          'new_leads', case when $2 then (select count(*) from leads where status = 'new') else 0 end,
          -- applications per day for the last 14 days, oldest first
          'series', case when $2 then (select jsonb_agg(coalesce(n, 0) order by day) from (
              select g.day, (select count(*) from leads l where (l.created_at at time zone $1)::date = g.day) as n
              from today, generate_series(today.d - 13, today.d, interval '1 day') as g(day)) s) else '[]'::jsonb end,
          'recent', case when $2 then (select coalesce(jsonb_agg(r.obj order by r.created_at desc), '[]'::jsonb) from (
              select l.created_at, jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'kind', l.kind, 'topic', l.topic,
                'course', (select coalesce(nullif(c.code, ''), c.title->>'ru') from courses c where c.id = l.course_id)) as obj
              from leads l order by l.created_at desc limit 5) r) else '[]'::jsonb end,
          'next', (select jsonb_build_object('id', s.id, 'starts_on', s.starts_on, 'ends_on', s.starts_on + (c.days - 1), 'seats', s.seats, 'booked', session_booked(s),
                     'title', c.title->>'ru', 'office', (select o.city->>'ru' from offices o where o.id = s.office_id))
                   from course_sessions s join courses c on c.id = s.course_id, today where s.starts_on >= today.d and course_public(c) and session_public(s) order by s.starts_on limit 1),
          'few', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(nullif(c.code, ''), c.title->>'ru'), 'starts_on', s.starts_on, 'left', s.seats - session_booked(s)) order by s.starts_on), '[]'::jsonb)
                  from course_sessions s join courses c on c.id = s.course_id, today
                  where s.starts_on >= today.d and course_public(c) and session_public(s) and s.seats - session_booked(s) between 1 and 4),
          'no_price', (select count(*) from courses c where course_public(c) and c.price is null),
          'no_program', (select count(*) from courses c where course_public(c) and jsonb_array_length(c.program) = 0),
          'drafts', (select count(*) from pages where status <> 'published') + (select count(*) from news where status <> 'published'),
          'courses', (select count(*) from courses c where course_public(c))
        )
        "#,
    )
    .bind(&st.cfg.site_tz)
    .bind(leads)
    .fetch_one(&st.db)
    .await?;
    Ok(Json(v))
}

/// The latest events and how many of them the user has not seen yet.
pub async fn feed(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    // People who cannot open applications do not get their names in the bell either
    let leads = user.can(Area::Leads);
    let v: Value = sqlx::query_scalar(
        r#"
        select jsonb_build_object(
          'unread', (select count(*) from activity a, users u where u.id = $1 and a.at > u.feed_seen_at and ($2 or a.lead_id is null) and a.actor_id is distinct from $1),
          'items', (select coalesce(jsonb_agg(x.obj order by x.at desc, x.id desc), '[]'::jsonb) from (
            select a.at, a.id, jsonb_build_object('id', a.id, 'at', a.at, 'kind', a.kind, 'body', a.body, 'lead_id', a.lead_id, 'channels', a.channels,
              'by', (select u.name from users u where u.id = a.actor_id),
              'unread', a.at > (select feed_seen_at from users where id = $1) and a.actor_id is distinct from $1) as obj
            from activity a where $2 or a.lead_id is null order by a.at desc, a.id desc limit 60) x)
        )
        "#,
    )
    .bind(user.id)
    .bind(leads)
    .fetch_one(&st.db)
    .await?;
    Ok(Json(v))
}

pub async fn feed_seen(State(st): State<AppState>, user: User) -> Result<Json<Value>, ApiError> {
    sqlx::query("update users set feed_seen_at = now() where id = $1").bind(user.id).execute(&st.db).await?;
    Ok(Json(json!({ "ok": true })))
}
