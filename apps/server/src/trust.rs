//! What a folder brings that runs by itself, and what the person says to it. See "What a folder brings" in docs/api.md. Whether
//! anything of it runs is decided in the core.

use std::sync::Arc;

use axum::extract::{Extension, Path, State};
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::trust::{Brought, Trusted};
use serde::Deserialize;

use crate::Server;
use crate::api::Refused;
use crate::guard::Visitor;

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/trust", get(everywhere))
        .route("/chats/{id}/trust", get(here).post(answer))
        .route("/projects/{id}/trust", post(answer_for_project))
}

#[derive(Deserialize)]
struct Word {
    /// What the person has seen.
    version: String,
    allow: bool,
}

impl Word {
    /// What runs by itself does so from then on, and nobody is asked again. So from afar a yes needs a face, as a yes for good to an agent does.
    fn is_held_back(&self, server: &Server, visitor: &Visitor) -> Option<Response> {
        if self.allow { visitor.is_held_back(server) } else { None }
    }
}

/// The folders may lie on a drive that sleeps, and nothing else waits for that.
async fn here(State(server): Shared, Path(chat): Path<String>) -> Answer<Brought> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.brought_to(&chat)).await??))
}

async fn answer(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(chat): Path<String>,
    Json(word): Json<Word>,
) -> Result<Response, Refused> {
    if let Some(first) = word.is_held_back(&server, &visitor) {
        return Ok(first);
    }
    let answer = move || server.core.answer_what_was_brought(&chat, &word.version, word.allow);
    Ok(Json(tokio::task::spawn_blocking(answer).await??).into_response())
}

async fn everywhere(State(server): Shared) -> Answer<Vec<Trusted>> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.trusted()).await??))
}

/// `null` when there is nothing left to be said about it.
async fn answer_for_project(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(project): Path<String>,
    Json(word): Json<Word>,
) -> Result<Response, Refused> {
    if let Some(first) = word.is_held_back(&server, &visitor) {
        return Ok(first);
    }
    let answer = move || server.core.answer_for_project(&project, &word.version, word.allow);
    Ok(Json(tokio::task::spawn_blocking(answer).await??).into_response())
}
