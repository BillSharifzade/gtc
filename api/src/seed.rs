//! `gtc-api seed` — fills an empty database with the starting content from `seed/*.json`
//! and copies the starting photos into the media directory.

use std::path::Path;

use anyhow::{Context, Result, bail};
use chrono::{Datelike, Days, NaiveDate};
use serde_json::Value;
use sqlx::PgPool;

use crate::config::Config;

/// Tables in the order they must be filled (parents first).
const TABLES: &[&str] = &[
    "settings",
    "vendors",
    "vendor_categories",
    "directions",
    "offices",
    "courses",
    "course_sessions",
    "reviews",
    "news",
    "pages",
    "redirects",
    "media",
];

fn is_ident(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

/// Demo dates are stored as offsets from today, so a fresh install always shows a future schedule:
/// `starts_in_days` becomes `starts_on` (moved forward to a Monday), `date_in_days` becomes `date`.
fn resolve_dates(row: &mut Value, today: NaiveDate) {
    let Some(obj) = row.as_object_mut() else { return };
    if let Some(n) = obj.remove("starts_in_days").and_then(|v| v.as_i64()) {
        let mut d = today + Days::new(n.max(0) as u64);
        while d.weekday() != chrono::Weekday::Mon {
            d = d + Days::new(1);
        }
        obj.insert("starts_on".into(), d.to_string().into());
    }
    if let Some(n) = obj.remove("date_in_days").and_then(|v| v.as_i64()) {
        let d = if n >= 0 { today + Days::new(n as u64) } else { today - Days::new(n.unsigned_abs()) };
        obj.insert("date".into(), d.to_string().into());
    }
}

async fn copy_media(cfg: &Config) -> Result<usize> {
    let from = cfg.seed_dir.join("media");
    tokio::fs::create_dir_all(&cfg.media_dir).await.with_context(|| format!("create {}", cfg.media_dir.display()))?;
    let mut copied = 0;
    let Ok(mut dir) = tokio::fs::read_dir(&from).await else { return Ok(0) };
    while let Some(entry) = dir.next_entry().await? {
        let target = cfg.media_dir.join(entry.file_name());
        if entry.file_type().await?.is_file() && !tokio::fs::try_exists(&target).await? {
            tokio::fs::copy(entry.path(), &target).await?;
            copied += 1;
        }
    }
    Ok(copied)
}

async fn load(dir: &Path, table: &str) -> Result<Vec<Value>> {
    let path = dir.join(format!("{table}.json"));
    let text = tokio::fs::read_to_string(&path).await.with_context(|| format!("read {}", path.display()))?;
    serde_json::from_str(&text).with_context(|| format!("parse {}", path.display()))
}

pub async fn run(db: &PgPool, cfg: &Config, reset: bool) -> Result<()> {
    let existing: i64 = sqlx::query_scalar("select count(*) from courses").fetch_one(db).await?;
    if existing > 0 && !reset {
        bail!(
            "the database already has {existing} courses; run `gtc-api seed --reset` to replace the content (applications and users are kept)"
        );
    }
    let today: NaiveDate = sqlx::query_scalar("select (now() at time zone $1)::date").bind(&cfg.site_tz).fetch_one(db).await?;

    let mut tx = db.begin().await?;
    if reset {
        // Children first. Applications stay: their links to courses and sessions become empty.
        for table in TABLES.iter().rev() {
            sqlx::query(&format!("delete from {table}")).execute(&mut *tx).await?;
        }
    }
    for table in TABLES {
        let mut rows = load(&cfg.seed_dir, table).await?;
        rows.iter_mut().for_each(|r| resolve_dates(r, today));
        let Some(first) = rows.first().and_then(Value::as_object) else { continue };
        let columns: Vec<&str> = first.keys().map(String::as_str).collect();
        if !columns.iter().all(|c| is_ident(c)) {
            bail!("{table}.json: unexpected column name");
        }
        // Columns come from the file, types from the table; columns the file omits keep their defaults.
        let list = columns.join(", ");
        let sql = format!("insert into {table} ({list}) select {list} from jsonb_populate_recordset(null::{table}, $1)");
        let done =
            sqlx::query(&sql).bind(Value::Array(rows.clone())).execute(&mut *tx).await.with_context(|| format!("insert into {table}"))?;
        tracing::info!(table, rows = done.rows_affected(), "seeded");
    }
    tx.commit().await?;

    let copied = copy_media(cfg).await?;
    tracing::info!(copied, dir = %cfg.media_dir.display(), "media copied");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn relative_dates_become_real_ones() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 8).unwrap(); // a Tuesday
        let mut s = json!({ "starts_in_days": 3, "seats": 12 });
        resolve_dates(&mut s, today);
        assert_eq!(s, json!({ "starts_on": "2026-12-14", "seats": 12 }));
        let mut n = json!({ "date_in_days": -6 });
        resolve_dates(&mut n, today);
        assert_eq!(n, json!({ "date": "2026-12-02" }));
    }

    #[test]
    fn only_plain_column_names() {
        assert!(is_ident("show_catalog"));
        assert!(!is_ident("x; drop table users"));
        assert!(!is_ident(""));
    }
}
