//! Files that go back to how they were before a message, for a page: see "Files that go back" in docs/api.md. Whose a file is and what
//! can come back is decided in the core. Together with a message they go by the request that says it.

use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::before::{FilesBefore, Point, Wish};
use gorynych_core::to_the_end;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::Server;
use crate::api::{Refused, stored};

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/chats/{id}/before", get(list).post(take_back))
        .route("/chats/{id}/before/undo", post(undo))
        .route("/before", get(size).delete(forget))
}

/// Before the message `seq`, or, with a version alone, how the files were when that was left.
#[derive(Deserialize)]
struct Place {
    seq: Option<i64>,
    way: Option<String>,
}

impl Place {
    fn point(&self) -> Point<'_> {
        Point { seq: self.seq, way: self.way.as_deref(), moment: None }
    }
}

async fn list(State(server): Shared, Path(chat): Path<String>, Query(place): Query<Place>) -> Answer<FilesBefore> {
    Ok(Json(server.core.files_before(&chat, place.point()).await?))
}

#[derive(Deserialize)]
struct Wanted {
    key: String,
    #[serde(flatten)]
    place: Place,
    #[serde(flatten)]
    wish: Wish,
}

async fn take_back(
    State(server): Shared,
    Path(chat): Path<String>,
    Json(Wanted { key, place, wish }): Json<Wanted>,
) -> Result<Response, Refused> {
    let core = server.core.clone();
    let work = async move { core.once_done(&key, core.return_files(&chat, place.point(), &wish)).await };
    Ok(stored(to_the_end(work).await?))
}

#[derive(Deserialize)]
struct Undo {
    key: String,
    moment: String,
}

async fn undo(
    State(server): Shared,
    Path(chat): Path<String>,
    Json(Undo { key, moment }): Json<Undo>,
) -> Result<Response, Refused> {
    let (core, moment) = (server.core.clone(), moment.parse()?);
    let work = async move { core.once_done(&key, core.undo_files(&chat, moment)).await };
    Ok(stored(to_the_end(work).await?))
}

async fn size(State(server): Shared) -> Answer<Value> {
    let core = server.core.clone();
    let bytes = tokio::task::spawn_blocking(move || core.size_of_files()).await??;
    Ok(Json(json!({ "bytes": bytes })))
}

async fn forget(State(server): Shared) -> Answer<Value> {
    let core = server.core.clone();
    tokio::task::spawn_blocking(move || core.forget_files_before()).await??;
    Ok(Json(json!({})))
}
