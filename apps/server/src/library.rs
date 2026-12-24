//! The library of skills, see docs/api.md. All of it reads and writes files, so none of it may hold up the answers of agents.

use std::sync::Arc;

use anyhow::Result;
use axum::extract::{Path, Query, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use gorynych_core::Core;
use gorynych_core::library::{Library, NewSkill, OldVersion, Opened, Page, Save};
use gorynych_core::provider::Provider;
use gorynych_core::say;
use jiff::Timestamp;
use jiff::tz::TimeZone;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::Server;
use crate::api::Refused;
use crate::files::attached;

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/library", get(all).post(add))
        .route("/library/backup", get(backup))
        .route("/library/{id}", get(open).put(save).delete(remove))
        .route("/library/{id}/file", get(page))
        .route("/library/{id}/versions/{version}", get(old))
        .route("/library/{id}/restore", post(restore))
        .route("/library/{id}/join", post(join))
        .route("/library/{id}/programs", put(give))
}

async fn aside<T: Send + 'static>(
    server: Arc<Server>,
    work: impl FnOnce(&Core) -> Result<T> + Send + 'static,
) -> Answer<T> {
    Ok(Json(tokio::task::spawn_blocking(move || work(&server.core)).await??))
}

async fn all(State(server): Shared) -> Answer<Library> {
    aside(server, |core| core.library()).await
}

async fn add(State(server): Shared, Json(new): Json<NewSkill>) -> Answer<Opened> {
    aside(server, move |core| core.new_skill(&new)).await
}

#[derive(Deserialize)]
struct At {
    place: Option<String>,
}

async fn open(State(server): Shared, Path(id): Path<String>, Query(at): Query<At>) -> Answer<Opened> {
    aside(server, move |core| core.open_skill(&id, at.place.as_deref())).await
}

#[derive(Deserialize)]
struct Which {
    path: String,
    place: Option<String>,
}

async fn page(State(server): Shared, Path(id): Path<String>, Query(which): Query<Which>) -> Answer<Page> {
    aside(server, move |core| core.skill_page(&id, &which.path, which.place.as_deref())).await
}

async fn old(State(server): Shared, Path((id, version)): Path<(String, String)>) -> Answer<OldVersion> {
    aside(server, move |core| core.old_skill(&id, &version)).await
}

async fn save(State(server): Shared, Path(id): Path<String>, Json(save): Json<Save>) -> Answer<Opened> {
    aside(server, move |core| core.save_skill(&id, &save)).await
}

#[derive(Deserialize)]
struct To {
    version: String,
}

async fn restore(State(server): Shared, Path(id): Path<String>, Json(to): Json<To>) -> Answer<Opened> {
    aside(server, move |core| core.restore_skill(&id, &to.version)).await
}

#[derive(Deserialize)]
struct By {
    place: String,
}

async fn join(State(server): Shared, Path(id): Path<String>, Json(by): Json<By>) -> Answer<Opened> {
    aside(server, move |core| core.join_skill(&id, &by.place)).await
}

#[derive(Deserialize)]
struct Whom {
    programs: Vec<Provider>,
}

async fn give(State(server): Shared, Path(id): Path<String>, Json(whom): Json<Whom>) -> Answer<Opened> {
    aside(server, move |core| core.give_skill_to(&id, &whom.programs)).await
}

async fn remove(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    aside(server, move |core| core.delete_skill(&id).map(|()| json!({}))).await
}

async fn backup(State(server): Shared) -> Result<Response, Refused> {
    let Json(packed) = aside(server, |core| core.library_backup()).await?;
    let mut answer = packed.into_response();
    let headers = answer.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"));
    let day = Timestamp::now().to_zoned_datetime(TimeZone::system()).date();
    headers.insert(header::CONTENT_DISPOSITION, attached(&say!("Скиллы {day}.zip", "Skills {day}.zip"))?);
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(answer)
}
