//! The media library: photo uploads (resized on the server), video links, where each file is used.

use std::io::Cursor;

use axum::{
    Json,
    extract::{Multipart, Path, State},
};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, codecs::jpeg::JpegEncoder, imageops::FilterType};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use super::auth::{Area, User};
use crate::{AppState, error::ApiError};

const MAX_SIDE: u32 = 1920;
const THUMB_SIDE: u32 = 480;

struct Processed {
    main: Vec<u8>,
    thumb: Vec<u8>,
    ext: &'static str,
    width: u32,
    height: u32,
}

fn encode(img: &DynamicImage, alpha: bool, quality: u8) -> image::ImageResult<Vec<u8>> {
    let mut out = Vec::new();
    if alpha {
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)?;
    } else {
        JpegEncoder::new_with_quality(&mut out, quality).encode_image(&img.to_rgb8())?;
    }
    Ok(out)
}

/// Decodes an upload, turns it upright (phone photos carry their rotation as metadata), scales it
/// down to a sensible size and re-encodes it: JPEG for photos, PNG when the picture is transparent.
fn process(bytes: &[u8]) -> image::ImageResult<Processed> {
    let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(12_000);
    limits.max_image_height = Some(12_000);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder()?;
    let orientation = decoder.orientation()?;
    let mut img = DynamicImage::from_decoder(decoder)?;
    img.apply_orientation(orientation);
    if img.width().max(img.height()) > MAX_SIDE {
        img = img.resize(MAX_SIDE, MAX_SIDE, FilterType::Lanczos3);
    }
    let alpha = img.color().has_alpha() && img.to_rgba8().pixels().any(|p| p.0[3] < 250);
    let thumb = img.thumbnail(THUMB_SIDE, THUMB_SIDE);
    Ok(Processed {
        main: encode(&img, alpha, 84)?,
        thumb: encode(&thumb, alpha, 76)?,
        ext: if alpha { "png" } else { "jpg" },
        width: img.width(),
        height: img.height(),
    })
}

/// Every library item with the places on the site that show it.
const LIST: &str = r#"
  select coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('used', case when m.path = '' then '[]'::jsonb else (
    select coalesce(jsonb_agg(u.what), '[]'::jsonb) from (
      select 'Курс ' || coalesce(nullif(c.code, ''), c.title->>'ru') as what from courses c where c.cover = m.path
      union all select 'Новость «' || left(n.title->>'ru', 40) || '»' from news n where n.cover = m.path or n.blocks::text like '%"' || m.path || '"%'
      union all select 'Страница «' || (p.title->>'ru') || '»' from pages p where p.blocks::text like '%"' || m.path || '"%'
      union all select 'Отзыв: ' || r.name from reviews r where r.photo = m.path
      union all select 'Главная страница' from settings s where s.key in ('slots', 'texts') and s.value::text like '%"' || m.path || '"%'
    ) u) end) order by m.created_at desc), '[]'::jsonb)
  from media m
"#;

pub async fn list(State(st): State<AppState>, _user: User) -> Result<Json<Value>, ApiError> {
    Ok(Json(sqlx::query_scalar(LIST).fetch_one(&st.db).await?))
}

/// `multipart/form-data` with one or more files in the field "file".
pub async fn upload(State(st): State<AppState>, user: User, mut form: Multipart) -> Result<Json<Value>, ApiError> {
    user.require(Area::Content)?;
    let mut saved = Vec::new();
    while let Some(field) = form.next_field().await.map_err(|_| ApiError::Invalid("upload".into()))? {
        if field.name() != Some("file") {
            continue;
        }
        let original = field.file_name().unwrap_or("").to_string();
        let bytes = field.bytes().await.map_err(|_| ApiError::Invalid("too_large".into()))?;
        if bytes.is_empty() {
            continue;
        }
        let done =
            tokio::task::spawn_blocking(move || process(&bytes)).await.map_err(|e| ApiError::Other(anyhow::anyhow!("image task: {e}")))?;
        let Ok(p) = done else { return Err(ApiError::Invalid("not_an_image".into())) };
        let id = Uuid::new_v4();
        let (file, thumb) = (format!("{id}.{}", p.ext), format!("{id}_sm.{}", p.ext));
        tokio::fs::create_dir_all(&st.cfg.media_dir).await.map_err(|e| ApiError::Other(e.into()))?;
        tokio::fs::write(st.cfg.media_dir.join(&file), &p.main).await.map_err(|e| ApiError::Other(e.into()))?;
        tokio::fs::write(st.cfg.media_dir.join(&thumb), &p.thumb).await.map_err(|e| ApiError::Other(e.into()))?;
        // "IMG_2041.jpeg" → "IMG 2041" as the first caption
        let stem = original.rsplit_once('.').map(|(s, _)| s).unwrap_or(&original);
        let name: String = stem.replace(['_', '-'], " ").chars().take(80).collect();
        let row: Value = sqlx::query_scalar(
            "insert into media (id, kind, path, thumb, name, width, height, bytes) values ($1, 'image', $2, $3, jsonb_build_object('ru', $4::text), $5, $6, $7) returning to_jsonb(media.*)",
        )
        .bind(id)
        .bind(format!("/media/{file}"))
        .bind(format!("/media/{thumb}"))
        .bind(if name.trim().is_empty() { "Фото" } else { name.trim() })
        .bind(p.width as i32)
        .bind(p.height as i32)
        .bind(p.main.len() as i64)
        .fetch_one(&st.db)
        .await?;
        saved.push(row);
    }
    if saved.is_empty() {
        return Err(ApiError::Invalid("no_file".into()));
    }
    Ok(Json(json!(saved)))
}

#[derive(Deserialize)]
pub struct Video {
    url: String,
    #[serde(default)]
    name: String,
}

pub async fn add_video(State(st): State<AppState>, user: User, Json(input): Json<Video>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Content)?;
    let url = input.url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.len() > 500 {
        return Err(ApiError::Validation(vec![("url", "invalid")]));
    }
    let name: String = input.name.trim().chars().take(80).collect();
    let row: Value = sqlx::query_scalar(
        "insert into media (kind, url, name) values ('video', $1, jsonb_build_object('ru', $2::text)) returning to_jsonb(media.*)",
    )
    .bind(url)
    .bind(if name.is_empty() { "Видео" } else { &name })
    .fetch_one(&st.db)
    .await?;
    Ok(Json(row))
}

#[derive(Deserialize)]
pub struct Rename {
    name: Value,
}

pub async fn rename(
    State(st): State<AppState>,
    user: User,
    Path(id): Path<Uuid>,
    Json(input): Json<Rename>,
) -> Result<Json<Value>, ApiError> {
    user.require(Area::Content)?;
    if !input.name.is_object() {
        return Err(ApiError::Validation(vec![("name", "invalid")]));
    }
    let row: Option<Value> = sqlx::query_scalar("update media set name = $2 where id = $1 returning to_jsonb(media.*)")
        .bind(id)
        .bind(&input.name)
        .fetch_optional(&st.db)
        .await?;
    Ok(Json(row.ok_or(ApiError::NotFound)?))
}

/// A photo that is shown somewhere cannot be deleted: replace it there first.
pub async fn delete(State(st): State<AppState>, user: User, Path(id): Path<Uuid>) -> Result<Json<Value>, ApiError> {
    user.require(Area::Content)?;
    let all: Value = sqlx::query_scalar(LIST).fetch_one(&st.db).await?;
    let id_text = id.to_string();
    let item = all.as_array().into_iter().flatten().find(|m| m["id"] == id_text.as_str()).ok_or(ApiError::NotFound)?;
    if item["used"].as_array().is_some_and(|u| !u.is_empty()) {
        return Err(ApiError::Conflict("in_use".into()));
    }
    sqlx::query("delete from media where id = $1").bind(id).execute(&st.db).await?;
    for key in ["path", "thumb"] {
        // Only files inside the media folder, and never anything with a path in its name
        if let Some(file) =
            item[key].as_str().and_then(|p| p.strip_prefix("/media/")).filter(|f| !f.is_empty() && !f.contains('/') && !f.contains(".."))
        {
            tokio::fs::remove_file(st.cfg.media_dir.join(file)).await.ok();
        }
    }
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photos_are_scaled_down_and_get_a_thumbnail() {
        let big = DynamicImage::new_rgb8(3000, 1500);
        let mut png = Vec::new();
        big.write_to(&mut Cursor::new(&mut png), ImageFormat::Png).unwrap();
        let p = process(&png).unwrap();
        assert_eq!((p.width, p.height, p.ext), (1920, 960, "jpg"));
        let thumb = image::load_from_memory(&p.thumb).unwrap();
        assert_eq!((thumb.width(), thumb.height()), (480, 240));
        assert!(process(b"this is not a picture").is_err());
    }

    #[test]
    fn transparent_pictures_stay_png() {
        let mut logo = image::RgbaImage::new(64, 64);
        logo.put_pixel(1, 1, image::Rgba([10, 200, 10, 255]));
        let mut png = Vec::new();
        DynamicImage::ImageRgba8(logo).write_to(&mut Cursor::new(&mut png), ImageFormat::Png).unwrap();
        assert_eq!(process(&png).unwrap().ext, "png");
    }
}
