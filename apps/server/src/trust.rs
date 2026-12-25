//! What a folder brings that runs by itself, and what the person says to it. See "What a folder brings" in docs/api.md. Whether
//! anything of it runs is decided in the core.

use std::sync::Arc;

use axum::extract::{Path, State};
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::trust::{Brought, Trusted};
use serde::Deserialize;

use crate::Server;
use crate::api::Refused;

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

/// The folders may lie on a drive that sleeps, and nothing else waits for that.
async fn here(State(server): Shared, Path(chat): Path<String>) -> Answer<Brought> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.brought_to(&chat)).await??))
}

async fn answer(State(server): Shared, Path(chat): Path<String>, Json(word): Json<Word>) -> Answer<Brought> {
    let answer = move || server.core.answer_what_was_brought(&chat, &word.version, word.allow);
    Ok(Json(tokio::task::spawn_blocking(answer).await??))
}

async fn everywhere(State(server): Shared) -> Answer<Vec<Trusted>> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.trusted()).await??))
}

/// `null` when there is nothing left to be said about it.
async fn answer_for_project(
    State(server): Shared,
    Path(project): Path<String>,
    Json(word): Json<Word>,
) -> Answer<Option<Trusted>> {
    let answer = move || server.core.answer_for_project(&project, &word.version, word.allow);
    Ok(Json(tokio::task::spawn_blocking(answer).await??))
}
