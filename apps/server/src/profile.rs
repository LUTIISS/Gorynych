//! The profile of the person as a file, and what comes from one. See "The profile" in docs/api.md.

use std::collections::BTreeSet;
use std::sync::Arc;

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Query, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Extension, Json, Router};
use gorynych_core::profile::{self, Inside, Part, Profile, PutBack, Take};
use gorynych_core::word;
use serde::Deserialize;
use serde_json::Value;

use crate::Server;
use crate::api::Refused;
use crate::files::attached;
use crate::guard::Visitor;

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/profile", get(mirror))
        .route("/profile/file", get(file))
        .route("/profile/look", post(look).layer(DefaultBodyLimit::max(profile::LARGEST)))
        .route("/profile/take", post(take))
        .route("/profile/back", post(put_back))
}

/// All chats of the last months are read for it, and nothing else may wait for that.
async fn mirror(State(server): Shared) -> Answer<Profile> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.profile()).await??))
}

#[derive(Deserialize)]
struct Without {
    /// Parts that stay out, with commas between them.
    #[serde(default)]
    without: String,
}

async fn file(State(server): Shared, Query(asked): Query<Without>) -> Result<Response, Refused> {
    let without: BTreeSet<Part> =
        asked.without.split(',').filter_map(|part| serde_json::from_value(Value::from(part)).ok()).collect();
    let packed = tokio::task::spawn_blocking(move || server.core.profile_file(&without)).await??;
    let mut answer = packed.into_response();
    let headers = answer.headers_mut();
    let name = format!("{}.{}", word!("Мой Горыныч", "My Gorynych"), profile::ENDING);
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/octet-stream"));
    headers.insert(header::CONTENT_DISPOSITION, attached(&name)?);
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(answer)
}

/// The bytes of a file. It is only looked into.
async fn look(State(server): Shared, bytes: Bytes) -> Answer<Inside> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.look_into_profile(&bytes)).await??))
}

async fn take(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(take): Json<Take>,
) -> Result<Response, Refused> {
    // Skills are commands for agents, and a rule or a mode lets them do more.
    if server.core.opens_a_door(&take)
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    let taken = tokio::task::spawn_blocking(move || server.core.take_profile(&take)).await??;
    Ok(Json(taken).into_response())
}

async fn put_back(State(server): Shared) -> Answer<PutBack> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.put_profile_back()).await??))
}
