//! What has changed in the folder of a chat, for a page: see "What has changed" in docs/api.md. Which lines, whose they are and
//! whether the person may write there is decided in the core.

use std::sync::Arc;

use axum::extract::{Path, Query, State};
use axum::routing::get;
use axum::{Json, Router};
use gorynych_core::changes::{Changes, Mended};
use serde::Deserialize;

use crate::Server;
use crate::api::Refused;

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new().route("/chats/{id}/changes", get(changes).patch(mend))
}

#[derive(Deserialize)]
struct Which {
    /// Only this file, and then all of it.
    path: Option<String>,
}

async fn changes(State(server): Shared, Path(chat): Path<String>, Query(which): Query<Which>) -> Answer<Changes> {
    Ok(Json(server.core.changes_of(&chat, which.path.as_deref()).await?))
}

#[derive(Deserialize)]
struct Lines {
    path: String,
    /// The file that the person has seen.
    version: String,
    /// The first line and the last, counted from 1. With `to` right before `from` nothing is taken away.
    from: usize,
    to: usize,
    lines: Vec<String>,
}

async fn mend(State(server): Shared, Path(chat): Path<String>, Json(new): Json<Lines>) -> Answer<Mended> {
    let Lines { path, version, from, to, lines } = new;
    Ok(Json(server.core.mend(&chat, &path, &version, from, to, lines).await?))
}
