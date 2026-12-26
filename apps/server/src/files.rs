//! Files beside the words of a message: the way in from a page, and back to it. See "Pictures and files" in docs/api.md.

use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::model::{Attachment, Extent};
use gorynych_core::{LARGEST_COPY, LARGEST_FILE};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::Server;
use crate::api::Refused;

type Shared = State<Arc<Server>>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        // A little more than is allowed, so that the refusal is ours and in words.
        .route("/files", post(keep).layer(DefaultBodyLimit::max(LARGEST_FILE + 1024 * 1024)))
        .route("/files/{id}", get(show).delete(drop_file))
        .route("/files/{id}/copy", post(keep_copy).layer(DefaultBodyLimit::max(LARGEST_COPY + 1024 * 1024)))
}

#[derive(Deserialize)]
struct New {
    name: String,
    width: Option<u32>,
    height: Option<u32>,
}

async fn keep(State(server): Shared, Query(new): Query<New>, bytes: Bytes) -> Result<Json<Attachment>, Refused> {
    let picture = new.width.zip(new.height).map(|(width, height)| Extent { width, height });
    let keep = move || server.core.keep_file(&new.name, &bytes, picture);
    Ok(Json(tokio::task::spawn_blocking(keep).await??))
}

async fn keep_copy(
    State(server): Shared,
    Path(id): Path<String>,
    Query(extent): Query<Extent>,
    bytes: Bytes,
) -> Result<Json<Attachment>, Refused> {
    let keep = move || server.core.keep_copy(&id, &bytes, extent);
    Ok(Json(tokio::task::spawn_blocking(keep).await??))
}

async fn drop_file(State(server): Shared, Path(id): Path<String>) -> Result<Json<Value>, Refused> {
    server.core.drop_file(&id)?;
    Ok(Json(json!({})))
}

#[derive(Deserialize)]
struct How {
    #[serde(default)]
    small: bool,
}

/// A picture is shown. Anything else is only handed over to be saved: a page that somebody has sent to the person would run
/// here as one of ours.
async fn show(State(server): Shared, Path(id): Path<String>, Query(how): Query<How>) -> Result<Response, Refused> {
    let kept = server.core.kept_file(&id, how.small)?;
    let bytes = tokio::fs::read(&kept.path).await?;
    Ok(as_file(bytes.into(), kept.media, &kept.name)?)
}

/// `media`: of a picture that every browser shows.
pub fn as_file(bytes: Bytes, media: Option<&'static str>, name: &str) -> anyhow::Result<Response> {
    let mut answer = Body::from(bytes).into_response();
    let headers = answer.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(media.unwrap_or("application/octet-stream")));
    headers.insert(header::CONTENT_DISPOSITION, named(if media.is_some() { "inline" } else { "attachment" }, name)?);
    // It never changes, but a phone that is lost should not keep it for long.
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=3600"));
    Ok(answer)
}

/// To be shown, and saved under this name if somebody wants it.
pub fn shown(name: &str) -> anyhow::Result<HeaderValue> {
    named("inline", name)
}

/// To be saved under this name.
pub fn attached(name: &str) -> anyhow::Result<HeaderValue> {
    named("attachment", name)
}

fn named(way: &str, name: &str) -> anyhow::Result<HeaderValue> {
    Ok(HeaderValue::from_str(&format!("{way}; filename*=UTF-8''{}", encoded(name)))?)
}

pub fn encoded(name: &str) -> String {
    let is_plain = |byte: u8| byte.is_ascii_alphanumeric() || b"-._~".contains(&byte);
    name.bytes()
        .map(|byte| if is_plain(byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") })
        .collect()
}
