//! Read-only endpoints for the public site. Each one is a single query that builds the JSON in
//! PostgreSQL; the result is then reduced to the requested language.

use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::Deserialize;
use serde_json::Value;

use crate::{AppState, error::ApiError, i18n};

type JsonResult = Result<Json<Value>, ApiError>;

#[derive(Deserialize)]
pub struct LangQuery {
    lang: Option<String>,
}

#[derive(Deserialize)]
pub struct SessionsQuery {
    lang: Option<String>,
    /// `home` or `schedule`: only courses shown there. Anything else: every published course.
    scope: Option<String>,
}

fn respond(mut v: Value, lang: Option<&str>) -> JsonResult {
    i18n::localize(&mut v, i18n::pick(lang));
    Ok(Json(v))
}

/// Vendors with their categories, subject areas, offices, public settings and menu pages:
/// what every page of the site needs.
pub async fn site(State(st): State<AppState>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        r#"
        select jsonb_build_object(
          'vendors', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', v.id, 'name', v.name, 'description', v.description, 'kind', v.kind, 'filters', v.filters,
              'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.position, k.id), '[]'::jsonb)
                             from vendor_categories k where k.vendor_id = v.id and not k.hidden)
            ) order by v.position, v.id), '[]'::jsonb) from vendors v
            -- a vendor is public once it has something to show: an empty tab would only confuse visitors
            where not v.hidden and exists (select 1 from courses c where c.vendor_id = v.id and course_public(c) and c.show_catalog)),
          'directions', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'icon', d.icon) order by d.position, d.id), '[]'::jsonb) from directions d where not d.hidden),
          'offices', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', o.id, 'city', o.city, 'country', o.country, 'address', o.address, 'tz', o.tz,
              'phone', o.phone, 'phone2', o.phone2, 'phone_cc', o.phone_cc, 'telegram', o.telegram, 'whatsapp', o.whatsapp, 'note', o.note
            ) order by o.position, o.id), '[]'::jsonb) from offices o where not o.hidden),
          'menu_pages', (select coalesce(jsonb_agg(jsonb_build_object('slug', p.slug, 'title', p.title) order by p.created_at), '[]'::jsonb)
                         from pages p where p.status = 'published' and p.in_menu),
          'settings', (select coalesce(jsonb_object_agg(s.key, s.value), '{}'::jsonb) from settings s where s.key in ('design', 'texts', 'catalog', 'slots', 'seo', 'footer', 'dict'))
        )
        "#,
    )
    .fetch_one(&st.db)
    .await?;
    respond(v, q.lang.as_deref())
}

/// The catalog: every published course shown there, with its nearest session.
pub async fn courses(State(st): State<AppState>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        r#"
        select coalesce(jsonb_agg(t.obj order by t.pos, t.slug), '[]'::jsonb) from (
          select v.position as pos, c.slug, jsonb_build_object(
            'slug', c.slug, 'code', c.code, 'short_name', c.short_name,
            'vendor_id', c.vendor_id, 'category_id', c.category_id,
            -- a hidden subject area is not on the site, so its courses show without one
            'direction_id', (select d.id from directions d where d.id = c.direction_id and not d.hidden),
            'title', c.title, 'subtitle', c.subtitle, 'level', c.level, 'days', c.days, 'hours', c.hours,
            'price', c.price, 'currency', c.currency, 'exam', c.exam, 'show_home', c.show_home,
            'has_program', jsonb_array_length(c.program) > 0,
            'next', (select jsonb_build_object('id', s.id, 'starts_on', s.starts_on, 'office_id', s.office_id, 'mode', s.mode,
                                               'seats', s.seats, 'booked', session_booked(s))
                     from course_sessions s
                     where s.course_id = c.id and s.starts_on >= (now() at time zone $1)::date and session_public(s)
                     order by s.starts_on limit 1)
          ) as obj
          from courses c join vendors v on v.id = c.vendor_id
          where course_public(c) and c.show_catalog
        ) t
        "#,
    )
    .bind(&st.cfg.site_tz)
    .fetch_one(&st.db)
    .await?;
    respond(v, q.lang.as_deref())
}

/// One course page: description, programme, upcoming sessions and three related courses.
pub async fn course(State(st): State<AppState>, Path(slug): Path<String>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Option<Value> = sqlx::query_scalar(
        r#"
        with today as (select (now() at time zone $2)::date as d)
        select jsonb_build_object(
          'slug', c.slug, 'code', c.code, 'short_name', c.short_name,
          'title', c.title, 'subtitle', c.subtitle, 'description', c.description,
          'goals', c.goals, 'outcomes', c.outcomes,
          'audience', c.audience, 'prerequisites', c.prerequisites, 'program', c.program,
          'exam', c.exam, 'level', c.level, 'days', c.days, 'hours', c.hours,
          'price', c.price, 'currency', c.currency, 'cover', c.cover, 'seo', c.seo, 'updated_at', c.updated_at,
          'vendor', jsonb_build_object('id', v.id, 'name', v.name, 'kind', v.kind),
          'category', (select jsonb_build_object('id', k.id, 'name', k.name) from vendor_categories k where k.id = c.category_id),
          'direction', (select jsonb_build_object('id', d.id, 'name', d.name) from directions d where d.id = c.direction_id and not d.hidden),
          'sessions', (select coalesce(jsonb_agg(jsonb_build_object(
              'id', s.id, 'starts_on', s.starts_on, 'ends_on', s.starts_on + (c.days - 1),
              'office_id', s.office_id, 'mode', s.mode, 'seats', s.seats, 'booked', session_booked(s)
            ) order by s.starts_on), '[]'::jsonb)
            from course_sessions s, today where s.course_id = c.id and s.starts_on >= today.d and session_public(s)),
          'related', (select coalesce(jsonb_agg(r.obj), '[]'::jsonb) from (
              select jsonb_build_object('slug', x.slug, 'code', x.code, 'title', x.title, 'next', n.next) as obj
              from courses x
              left join lateral (
                select jsonb_build_object('starts_on', s.starts_on, 'office_id', s.office_id) as next, s.starts_on
                from course_sessions s, today where s.course_id = x.id and s.starts_on >= today.d and session_public(s) order by s.starts_on limit 1
              ) n on true
              where x.vendor_id = c.vendor_id and x.id <> c.id and course_public(x) and x.show_catalog
              order by n.starts_on nulls last, x.slug limit 3
            ) r)
        )
        from courses c join vendors v on v.id = c.vendor_id
        where c.slug = $1 and course_public(c)
        "#,
    )
    .bind(&slug)
    .bind(&st.cfg.site_tz)
    .fetch_optional(&st.db)
    .await?;
    respond(v.ok_or(ApiError::NotFound)?, q.lang.as_deref())
}

/// Upcoming sessions for the departures board and the schedule page.
pub async fn sessions(State(st): State<AppState>, Query(q): Query<SessionsQuery>) -> JsonResult {
    let scope = q.scope.as_deref().unwrap_or("");
    let v: Value = sqlx::query_scalar(
        r#"
        select coalesce(jsonb_agg(t.obj order by t.starts_on, t.slug), '[]'::jsonb) from (
          select s.starts_on, c.slug, jsonb_build_object(
            'id', s.id, 'starts_on', s.starts_on, 'ends_on', s.starts_on + (c.days - 1),
            'office_id', s.office_id, 'mode', s.mode, 'seats', s.seats, 'booked', session_booked(s),
            'course', jsonb_build_object('slug', c.slug, 'code', c.code, 'short_name', c.short_name, 'title', c.title,
                                         'subtitle', c.subtitle, 'vendor_id', c.vendor_id, 'days', c.days)
          ) as obj
          from course_sessions s join courses c on c.id = s.course_id
          where s.starts_on >= (now() at time zone $1)::date and course_public(c) and session_public(s)
            and ($2 <> 'home' or c.show_home) and ($2 <> 'schedule' or c.show_schedule)
        ) t
        "#,
    )
    .bind(&st.cfg.site_tz)
    .bind(scope)
    .fetch_one(&st.db)
    .await?;
    respond(v, q.lang.as_deref())
}

/// Published news: pinned first, then upcoming events (nearest first), then the rest (newest first).
pub async fn news_list(State(st): State<AppState>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        r#"
        with today as (select (now() at time zone $1)::date as d)
        select coalesce(jsonb_agg(t.obj order by t.pinned desc, t.upcoming desc, t.soonest asc nulls last, t.date desc), '[]'::jsonb) from (
          select n.pinned, n.date, n.date >= today.d as upcoming, case when n.date >= today.d then n.date end as soonest,
            jsonb_build_object(
              'slug', n.slug, 'kind', n.kind, 'date', n.date, 'title', n.title, 'excerpt', n.excerpt, 'cover', n.cover,
              'pinned', n.pinned, 'registration', n.registration, 'upcoming', n.date >= today.d,
              'has_gallery', exists (select 1 from jsonb_array_elements(n.blocks) b where b->>'type' = 'gallery')
            ) as obj
          from news n, today where n.status = 'published'
        ) t
        "#,
    )
    .bind(&st.cfg.site_tz)
    .fetch_one(&st.db)
    .await?;
    respond(v, q.lang.as_deref())
}

pub async fn news_item(State(st): State<AppState>, Path(slug): Path<String>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Option<Value> = sqlx::query_scalar(
        r#"
        select jsonb_build_object(
          'slug', n.slug, 'kind', n.kind, 'date', n.date, 'title', n.title, 'excerpt', n.excerpt, 'cover', n.cover,
          'registration', n.registration, 'upcoming', n.date >= (now() at time zone $2)::date,
          'blocks', n.blocks, 'seo', n.seo, 'updated_at', n.updated_at
        )
        from news n where n.slug = $1 and n.status = 'published'
        "#,
    )
    .bind(&slug)
    .bind(&st.cfg.site_tz)
    .fetch_optional(&st.db)
    .await?;
    respond(v.ok_or(ApiError::NotFound)?, q.lang.as_deref())
}

/// A page built from blocks in the admin panel.
pub async fn page(State(st): State<AppState>, Path(slug): Path<String>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Option<Value> = sqlx::query_scalar(
        r#"
        select jsonb_build_object('slug', p.slug, 'title', p.title, 'blocks', p.blocks, 'seo', p.seo, 'updated_at', p.updated_at)
        from pages p where p.slug = $1 and p.status = 'published'
        "#,
    )
    .bind(&slug)
    .fetch_optional(&st.db)
    .await?;
    respond(v.ok_or(ApiError::NotFound)?, q.lang.as_deref())
}

pub async fn reviews(State(st): State<AppState>, Query(q): Query<LangQuery>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        r#"
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', r.id, 'photo', r.photo, 'name', r.name, 'role', r.role, 'company', r.company, 'course', r.course, 'body', r.body
        ) order by r.position, r.created_at), '[]'::jsonb)
        from reviews r where r.visible
        "#,
    )
    .fetch_one(&st.db)
    .await?;
    respond(v, q.lang.as_deref())
}

/// Old-site addresses and where they lead now.
pub async fn redirects(State(st): State<AppState>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        "select coalesce(jsonb_agg(jsonb_build_object('from', from_path, 'to', to_path) order by from_path), '[]'::jsonb) from redirects",
    )
    .fetch_one(&st.db)
    .await?;
    Ok(Json(v))
}

/// Everything that belongs in sitemap.xml: indexable courses, news and pages.
pub async fn sitemap(State(st): State<AppState>) -> JsonResult {
    let v: Value = sqlx::query_scalar(
        r#"
        select jsonb_build_object(
          'courses', (select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'updated_at', c.updated_at) order by c.slug), '[]'::jsonb)
                      from courses c where course_public(c) and coalesce((c.seo->>'index')::boolean, true)),
          'news', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'updated_at', updated_at) order by date desc), '[]'::jsonb)
                   from news where status = 'published' and coalesce((seo->>'index')::boolean, true)),
          'pages', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'updated_at', updated_at) order by slug), '[]'::jsonb)
                    from pages where status = 'published' and coalesce((seo->>'index')::boolean, true))
        )
        "#,
    )
    .fetch_one(&st.db)
    .await?;
    Ok(Json(v))
}
