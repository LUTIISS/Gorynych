//! The requests of the page. `docs/api.md` is their description.

use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Extension, Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use shtab_core::model::{Answers, Chat, Device, Login, Member, Mode, NewMember, Project};
use shtab_core::provider::Provider;

use crate::folders::{self, FolderList};
use crate::guard::{self, ThisDevice};
use crate::{Server, stream};

type Shared = State<Arc<Server>>;

/// What went wrong, in words for the person. The core says it in Russian already.
pub struct Refused(anyhow::Error);

impl<E: Into<anyhow::Error>> From<E> for Refused {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

impl IntoResponse for Refused {
    fn into_response(self) -> Response {
        refuse(StatusCode::UNPROCESSABLE_ENTITY, "refused", &format!("{:#}", self.0))
    }
}

pub fn refuse(status: StatusCode, code: &str, problem: &str) -> Response {
    (status, Json(json!({ "code": code, "problem": problem }))).into_response()
}

pub async fn nothing_here() -> Response {
    refuse(StatusCode::NOT_FOUND, "not_found", "Такого запроса нет")
}

pub fn open_routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/hello", get(guard::hello))
        .route("/pair", post(guard::pair))
        .route("/face", post(guard::ask_face))
        .route("/face/done", post(guard::show_face))
        .route("/face/new", post(guard::ask_key))
        .route("/face/new/done", post(guard::keep_key))
}

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/state", get(state))
        .route("/stream", get(stream::stream))
        .route("/folders", get(folders))
        .route("/chats", post(create_chat))
        .route("/chats/{id}", patch(change_chat))
        .route("/chats/{id}/events", get(events))
        .route("/chats/{id}/messages", post(say))
        .route("/chats/{id}/members", post(add_member))
        .route("/members/{id}", patch(change_member).delete(remove_member))
        .route("/members/{id}/stop", post(stop))
        .route("/asks/{id}", post(answer))
        .route("/projects", post(add_project))
        .route("/projects/{id}", delete(remove_project))
        .route("/accounts", post(create_account))
        .route("/accounts/{id}", delete(remove_account))
        .route("/accounts/{id}/refresh", post(refresh_account))
        .route("/accounts/{id}/login", post(login))
        .route("/logins/{id}", delete(cancel_login))
        .route("/logins/{id}/code", post(give_code))
        .route("/devices", get(devices))
        .route("/devices/link", post(link))
        .route("/devices/{id}", delete(remove_device))
}

type Answer<T> = Result<Json<T>, Refused>;

fn done() -> Json<Value> {
    Json(json!({}))
}

async fn state(State(server): Shared) -> Answer<shtab_core::model::State> {
    Ok(Json(server.core.state()?))
}

#[derive(Deserialize)]
struct Page {
    before: Option<i64>,
    limit: Option<usize>,
}

async fn events(State(server): Shared, Path(id): Path<String>, Query(page): Query<Page>) -> Answer<Value> {
    let (events, more) = server.core.events(&id, page.before, page.limit.unwrap_or(100))?;
    Ok(Json(json!({ "events": events, "more": more })))
}

/// The stored answer of a request that must not be done twice is already JSON.
fn stored(answer: String) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], Body::from(answer)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateChat {
    key: String,
    project_id: String,
    members: Vec<NewMember>,
    text: Option<String>,
}

async fn create_chat(State(server): Shared, Json(new): Json<CreateChat>) -> Result<Response, Refused> {
    let core = &server.core;
    Ok(stored(core.once(&new.key, || core.create_chat(&new.project_id, &new.members, new.text.as_deref()))?))
}

#[derive(Deserialize)]
struct Say {
    key: String,
    text: String,
    to: Vec<String>,
}

async fn say(State(server): Shared, Path(id): Path<String>, Json(say): Json<Say>) -> Result<Response, Refused> {
    let core = &server.core;
    Ok(stored(core.once(&say.key, || Ok(json!({ "seq": core.say(&id, &say.text, &say.to)? })))?))
}

#[derive(Deserialize)]
struct ChangeChat {
    title: Option<String>,
    archived: Option<bool>,
}

async fn change_chat(State(server): Shared, Path(id): Path<String>, Json(new): Json<ChangeChat>) -> Answer<Chat> {
    Ok(Json(server.core.change_chat(&id, new.title.as_deref(), new.archived)?))
}

async fn add_member(State(server): Shared, Path(id): Path<String>, Json(new): Json<NewMember>) -> Answer<Member> {
    Ok(Json(server.core.add_member(&id, &new)?))
}

#[derive(Deserialize)]
struct ChangeMember {
    model: Option<String>,
    mode: Option<Mode>,
}

async fn change_member(State(server): Shared, Path(id): Path<String>, Json(new): Json<ChangeMember>) -> Answer<Member> {
    // An empty model means the program's own choice.
    Ok(Json(server.core.change_member(&id, new.model.map(Some), new.mode)?))
}

async fn remove_member(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.remove_member(&id)?;
    Ok(done())
}

async fn stop(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.stop(&id)?;
    Ok(done())
}

#[derive(Deserialize)]
struct GiveAnswer {
    allow: bool,
    note: Option<String>,
    #[serde(default)]
    answers: Answers,
}

async fn answer(State(server): Shared, Path(id): Path<String>, Json(given): Json<GiveAnswer>) -> Answer<Value> {
    server.core.answer(&id, given.allow, given.note, given.answers)?;
    Ok(done())
}

#[derive(Deserialize)]
struct AddProject {
    path: String,
}

async fn add_project(State(server): Shared, Json(new): Json<AddProject>) -> Answer<Project> {
    Ok(Json(server.core.add_project(&new.path)?))
}

async fn remove_project(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.remove_project(&id)?;
    Ok(done())
}

#[derive(Deserialize)]
struct CreateAccount {
    provider: Provider,
    name: String,
}

async fn create_account(State(server): Shared, Json(new): Json<CreateAccount>) -> Answer<shtab_core::model::Account> {
    Ok(Json(server.core.create_account(new.provider, &new.name)?))
}

async fn remove_account(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.remove_account(&id)?;
    Ok(done())
}

async fn refresh_account(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.refresh_account(&id)?;
    Ok(done())
}

async fn login(State(server): Shared, Path(id): Path<String>) -> Answer<Login> {
    Ok(Json(server.core.start_login(&id)?))
}

async fn cancel_login(State(server): Shared, Path(id): Path<String>) -> Json<Value> {
    server.core.cancel_login(&id);
    done()
}

#[derive(Deserialize)]
struct Code {
    code: String,
}

async fn give_code(State(server): Shared, Path(id): Path<String>, Json(given): Json<Code>) -> Answer<Login> {
    Ok(Json(server.core.give_code(&id, &given.code)?))
}

async fn devices(State(server): Shared, Extension(ThisDevice(device)): Extension<ThisDevice>) -> Answer<Vec<Device>> {
    Ok(Json(server.core.devices(&device)?))
}

async fn link(State(server): Shared, headers: HeaderMap) -> Answer<Value> {
    let host = headers.get(header::HOST).and_then(|value| value.to_str().ok()).unwrap_or_default();
    let address = server.place.as_ref().map_or_else(|| format!("http://{host}"), |place| place.origin.clone());
    let (url, expires_at) = guard::new_link(&address, |code, ends| server.core.add_link(code, ends))?;
    Ok(Json(json!({ "url": url, "expiresAt": expires_at })))
}

async fn remove_device(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    for gone in server.core.remove_device(&id)? {
        let _ = server.cut.send(gone);
    }
    Ok(done())
}

#[derive(Deserialize)]
struct Folder {
    path: Option<PathBuf>,
}

async fn folders(Query(folder): Query<Folder>) -> Answer<FolderList> {
    // A drive that sleeps, or a question of macOS to the person, can take its time.
    Ok(Json(tokio::task::spawn_blocking(move || folders::list(folder.path.as_deref())).await??))
}
