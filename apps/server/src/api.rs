//! The requests of the page. `docs/api.md` is their description.

use std::path::PathBuf;
use std::sync::Arc;

use anyhow::Context as _;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Extension, Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use fugue_core::model::{Answers, Chat, Device, Found, Login, Member, Mode, NewMember, Project};
use fugue_core::provider::Provider;
use fugue_core::{LONGEST_VOICE, Source, Voice};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::oneshot;

use crate::folders::{self, FolderList};
use crate::guard::{self, Visitor};
use crate::{App, Facts, News, Outside, Server, Wish, home_address, push, stream};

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
        .route("/chats/{id}", patch(change_chat).delete(erase_chat))
        .route("/trash", delete(empty_trash))
        .route("/search", get(search))
        .route("/chats/{id}/look", post(look))
        .route("/settings", patch(set))
        .route("/voice", post(hear).layer(DefaultBodyLimit::max(LONGEST_VOICE)))
        .route("/voice/model", post(fetch_model))
        .route("/voice/ready", post(get_ready_to_hear))
        .route("/folders/find", get(find_folders))
        .route("/folders/choose", post(choose_folder))
        .route("/projects/{id}/reveal", post(reveal))
        .route("/app", get(facts).patch(set_up))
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
        .route("/push", get(push).post(take_push).delete(drop_push))
        .route("/outside", get(outside).post(open_outside).delete(forget_outside))
}

type Answer<T> = Result<Json<T>, Refused>;

fn done() -> Json<Value> {
    Json(json!({}))
}

async fn state(State(server): Shared) -> Answer<fugue_core::model::State> {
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
    deleted: Option<bool>,
}

async fn change_chat(State(server): Shared, Path(id): Path<String>, Json(new): Json<ChangeChat>) -> Answer<Chat> {
    Ok(Json(server.core.change_chat(&id, new.title.as_deref(), new.archived, new.deleted)?))
}

async fn erase_chat(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.erase_chat(&id)?;
    Ok(done())
}

async fn empty_trash(State(server): Shared) -> Answer<Value> {
    server.core.empty_trash()?;
    Ok(done())
}

#[derive(Deserialize)]
struct Search {
    q: String,
}

async fn search(State(server): Shared, Query(search): Query<Search>) -> Answer<Found> {
    Ok(Json(server.core.find(&search.q)?))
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

async fn create_account(State(server): Shared, Json(new): Json<CreateAccount>) -> Answer<fugue_core::model::Account> {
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

async fn devices(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Vec<Device>> {
    Ok(Json(server.core.devices(&visitor.device)?))
}

#[derive(Deserialize)]
struct Where {
    /// For a browser on this Mac, though there is a public address.
    #[serde(default)]
    here: bool,
}

async fn link(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Query(place): Query<Where>,
) -> Answer<Value> {
    let keep = |code: &str, ends| server.core.add_link(code, ends, Some(&visitor.device));
    let address = if place.here { home_address(server.port) } else { server.address() };
    let (url, expires_at) = guard::new_link(&address, keep)?;
    Ok(Json(json!({ "url": url, "expiresAt": expires_at })))
}

async fn remove_device(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    for gone in server.core.remove_device(&id)? {
        let _ = server.cut.send(gone);
    }
    server.tell(News::Devices);
    Ok(done())
}

/// Whether news come to this device, and the key that its browser wants to know first.
async fn push(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let on = server.core.pushes()?.iter().any(|(device, _)| *device == visitor.device);
    Ok(Json(json!({ "key": push::public_key(&server)?, "on": on })))
}

/// As browsers write it.
#[derive(Deserialize)]
struct Subscription {
    endpoint: String,
    keys: SubscriptionKeys,
}

#[derive(Deserialize)]
struct SubscriptionKeys {
    p256dh: String,
    auth: String,
}

async fn take_push(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(new): Json<Subscription>,
) -> Answer<Value> {
    let to = push::read(new.endpoint, &new.keys.p256dh, &new.keys.auth)?;
    server.core.set_push(&visitor.device, Some(&to))?;
    Ok(done())
}

async fn drop_push(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    server.core.set_push(&visitor.device, None)?;
    Ok(done())
}

async fn outside(State(server): Shared) -> Json<Outside> {
    Json(server.outside())
}

#[derive(Deserialize)]
struct Open {
    on: bool,
}

/// Only on the Mac itself. A phone would saw off the branch it sits on, and a stolen one must not open the way again.
fn on_this_mac(visitor: &Visitor) -> anyhow::Result<()> {
    anyhow::ensure!(visitor.is_on_this_mac(), "Это можно только на самом Mac");
    Ok(())
}

async fn open_outside(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(open): Json<Open>,
) -> Answer<Outside> {
    on_this_mac(&visitor)?;
    if open.on { server.open_outside() } else { server.close_outside(false) }?;
    Ok(Json(server.outside()))
}

async fn forget_outside(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Outside> {
    on_this_mac(&visitor)?;
    server.close_outside(true)?;
    Ok(Json(server.outside()))
}

#[derive(Deserialize)]
struct Folder {
    path: Option<PathBuf>,
}

#[derive(Deserialize)]
struct Look {
    seq: i64,
}

async fn look(State(server): Shared, Path(id): Path<String>, Json(look): Json<Look>) -> Answer<Value> {
    server.core.saw(&id, look.seq)?;
    Ok(done())
}

async fn set(State(server): Shared, Json(changes): Json<serde_json::Map<String, Value>>) -> Answer<Value> {
    server.core.set(&changes)?;
    Ok(done())
}

#[derive(Deserialize)]
struct Speech {
    language: Option<String>,
    words: Option<String>,
}

async fn hear(State(server): Shared, Query(speech): Query<Speech>, sound: Bytes) -> Answer<Value> {
    let language = speech.language.as_deref().unwrap_or("ru");
    let text = server.core.hear(&sound, language, speech.words.as_deref().unwrap_or_default()).await?;
    Ok(Json(json!({ "text": text })))
}

async fn get_ready_to_hear(State(server): Shared) -> Answer<Value> {
    server.core.get_ready_to_hear().await?;
    Ok(done())
}

async fn fetch_model(State(server): Shared) -> Answer<Voice> {
    Ok(Json(server.core.fetch_model(Source::default())))
}

async fn find_folders(Query(search): Query<Search>) -> Answer<FolderList> {
    Ok(Json(tokio::task::spawn_blocking(move || folders::find(&search.q)).await??))
}

/// The app, if the request comes from one of its own windows.
fn app<'a>(server: &'a Server, visitor: &Visitor) -> anyhow::Result<&'a App> {
    server.app.get().filter(|_| visitor.is_the_window()).context("Это можно только в окне приложения на самом Mac")
}

async fn choose_folder(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let (chosen, answer) = oneshot::channel();
    app(&server, &visitor)?(Wish::Folder(chosen));
    Ok(Json(json!({ "path": answer.await.ok().flatten() })))
}

async fn reveal(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    let project = server.core.state()?.projects.into_iter().find(|project| project.id == id);
    app(Wish::Reveal(project.context("Такого проекта нет")?.path.into()));
    Ok(done())
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Setup {
    at_login: Option<bool>,
}

async fn facts(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let version = env!("CARGO_PKG_VERSION");
    Ok(Json(match app(&server, &visitor) {
        Ok(app) => json!({ "version": version, "window": ask(app, None).await? }),
        Err(_) => json!({ "version": version }),
    }))
}

async fn set_up(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(setup): Json<Setup>,
) -> Answer<Facts> {
    Ok(Json(ask(app(&server, &visitor)?, setup.at_login).await?))
}

async fn ask(app: &App, at_login: Option<bool>) -> anyhow::Result<Facts> {
    let (tell, answer) = oneshot::channel();
    app(Wish::Facts { at_login, tell });
    answer.await.context("Приложение закрывается")?
}

async fn folders(Query(folder): Query<Folder>) -> Answer<FolderList> {
    // A drive that sleeps, or a question of macOS to the person, can take its time.
    Ok(Json(tokio::task::spawn_blocking(move || folders::list(folder.path.as_deref())).await??))
}
