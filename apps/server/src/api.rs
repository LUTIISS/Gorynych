//! The requests of the page. `docs/api.md` is their description.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::Context as _;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Extension, Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post, put};
use axum::{Json, Router};
use gorynych_core::before as files_before;
use gorynych_core::begun::{Late, NewBegun};
use gorynych_core::boards::{MayNotMove, TeamBoard};
use gorynych_core::bounds::{Bounds, Place};
use gorynych_core::brief::{Brief, Cause};
use gorynych_core::bring::{self, Bringing, TakenBack};
use gorynych_core::casting::Sketch;
use gorynych_core::changes::Outdated;
use gorynych_core::chronicle::Chronicle;
use gorynych_core::containers::{Containers, Turn};
use gorynych_core::context::ContextFolder;
use gorynych_core::core::{Beginning, Said};
use gorynych_core::digest::{Change, Digest};
use gorynych_core::folder::{Finds, Folders};
use gorynych_core::health::{Disk, Health, Mishap};
use gorynych_core::history::{History, HistoryChanges};
use gorynych_core::library::Changed;
use gorynych_core::line::LineChange;
use gorynych_core::log;
use gorynych_core::mind::{Had, MindChange};
use gorynych_core::model::{
    Answers, Begun, Chat, ChatChange, Device, Found, Login, Mode, NewMember, NewMessage, Passage, Project, Repeat,
    Role, Rule, Spent, Stops, Tunnel, View,
};
use gorynych_core::notes::NoteRow;
use gorynych_core::papers::Why;
use gorynych_core::program::LastWords;
use gorynych_core::provider::Provider;
use gorynych_core::reading::TaskText;
use gorynych_core::replies::{Learning, Reply};
use gorynych_core::room;
use gorynych_core::servers::Servers;
use gorynych_core::sessions::{OpenSession, Sessions};
use gorynych_core::skills::Skill;
use gorynych_core::sorting::{Move, Moves, Sorting};
use gorynych_core::tasks::Tasks;
use gorynych_core::traces::Traces;
use gorynych_core::trees::Tree;
use gorynych_core::worktrees::Worktrees;
use gorynych_core::{Fork, LONGEST_VOICE, Piece, Source, Taken, Voice};
use gorynych_core::{note, word};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::oneshot;
use tokio::task::JoinError;

use crate::before;
use crate::changes;
use crate::copies;
use crate::entrance;
use crate::face::BadKey;
use crate::files;
use crate::folders::{self, FolderList};
use crate::guard::{self, Visitor};
use crate::journal::Reason;
use crate::library;
use crate::mac;
use crate::misses::{Diary, Miss};
use crate::near::NearNow;
use crate::outside::Trial;
use crate::papers;
use crate::pauses::Pauses;
use crate::plain;
use crate::profile;
use crate::sent::Sent;
use crate::sites;
use crate::there;
use crate::trust;
use crate::visits::{self, not_for_a_guest};
use crate::{App, Facts, Outside, Server, SlateWish, Wish, push, stream};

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
        let is_foreign = self.0.is::<LastWords>();
        let words = if is_foreign { "a program has told why".to_owned() } else { format!("{:#}", self.0) };
        let reason = Reason { words, is_mistake: log::is_mistake(&self.0) };
        let mut response = self.answer();
        response.extensions_mut().insert(reason);
        response
    }
}

impl Refused {
    fn answer(self) -> Response {
        let problem = room::in_words(&self.0);
        if room::is_full(&self.0) {
            return refuse(StatusCode::INSUFFICIENT_STORAGE, "no_room", &problem);
        }
        if self.0.is::<Changed>() || self.0.is::<Outdated>() || self.0.is::<files_before::Outdated>() {
            return refuse(StatusCode::CONFLICT, "changed", &problem);
        }
        if let Some(late) = self.0.downcast_ref::<Late>() {
            return refuse(StatusCode::CONFLICT, late.code(), &problem);
        }
        if self.0.is::<BadKey>() {
            return refuse(StatusCode::UNPROCESSABLE_ENTITY, "bad_key", &problem);
        }
        if self.0.is::<MayNotMove>() {
            return refuse(StatusCode::UNPROCESSABLE_ENTITY, "may_not_move", &problem);
        }
        // Of a file that is not shown the page tells why, each reason with a way out of its own.
        if let Some(why) = self.0.downcast_ref::<Why>() {
            return refuse(StatusCode::UNPROCESSABLE_ENTITY, &why.code(), &problem);
        }
        refuse(StatusCode::UNPROCESSABLE_ENTITY, "refused", &problem)
    }
}

pub fn refuse(status: StatusCode, code: &str, problem: &str) -> Response {
    (status, Json(json!({ "code": code, "problem": problem }))).into_response()
}

pub async fn nothing_here() -> Response {
    refuse(StatusCode::NOT_FOUND, "not_found", word!("Такого запроса нет", "There is no such request"))
}

const MOST_FROM_A_STRANGER: usize = 32 * 1024;

pub fn open_routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/hello", get(guard::hello))
        .route("/pair", post(guard::pair))
        .route("/mac/meet", post(mac::meet))
        .route("/mac/hello", post(mac::hello))
        .route("/mac/enter", post(mac::enter))
        .route("/face", post(guard::ask_face))
        .route("/face/done", post(guard::show_face))
        .route("/face/new", post(guard::ask_key))
        .route("/face/new/done", post(guard::keep_key))
        .merge(entrance::open_routes())
        // Anybody may ask these, and a key with all its papers is no larger than this.
        .layer(DefaultBodyLimit::max(MOST_FROM_A_STRANGER))
}

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/state", get(state))
        .route("/stream", get(stream::stream))
        .route("/mac/stream", get(stream::for_a_mac))
        .route("/mac/leave", post(mac::leave))
        .route("/folders", get(folders))
        .route("/chats", post(create_chat))
        .route("/chats/{id}", patch(change_chat).delete(erase_chat))
        .route("/trash", delete(empty_trash))
        .route("/search", get(search))
        .route("/chats/{id}/look", post(look))
        .route("/page", post(turn_page))
        .route("/left/{id}", delete(end_left))
        .route("/health", get(health))
        .route("/health/disk", get(disk))
        .route("/health/troubles", get(troubles))
        .route("/health/free", post(free))
        .route("/settings", patch(set))
        .route("/voice", post(hear).layer(DefaultBodyLimit::max(LONGEST_VOICE)))
        .route("/voice/model", post(fetch_model))
        .route("/voice/ready", post(get_ready_to_hear))
        .route("/voice/{id}", post(hear_on).delete(hear_no_more))
        .route("/folders/find", get(find_folders))
        .route("/folders/choose", post(choose_folder))
        .route("/folders/which", post(which_folder))
        .route("/projects/{id}/reveal", post(reveal))
        .route("/projects/{id}/skills", get(skills))
        .route("/projects/{id}/sources", put(set_sources))
        .route("/sources", put(set_shared_sources))
        .route("/bounds", put(set_bounds))
        .route("/net", post(switch_net))
        .route("/net/vpn", get(vpn_in_sight).put(stop_without_the_vpn))
        .route("/projects/{id}/bounds", put(set_bounds_of_project))
        .route("/chats/{id}/bounds", put(set_bounds_of_chat))
        .route("/context", get(context))
        .route("/projects/{id}/notes", get(notes))
        .route("/projects/{id}/notes/open", post(open_note))
        .route("/chats/move", post(move_chats))
        .route("/sorting", get(sorting))
        .route("/projects/{id}/files", post(files_of_project))
        .route("/projects/{id}/files/changed", get(changed_files))
        .route("/projects/{id}/files/find", get(find_files))
        .route("/projects/{id}/trees", get(trees).post(add_tree).delete(drop_tree))
        .route("/projects/{id}/worktrees", get(worktrees))
        .route("/projects/{id}/servers", get(servers))
        .route("/projects/{id}/servers/{server}", post(start_server).delete(end_server))
        .route("/projects/{id}/servers/{server}/log", get(server_log))
        .route("/projects/{id}/containers", get(containers).post(turn_containers))
        .route("/projects/{id}/containers/{container}/log", get(container_log))
        .route("/sites", post(sites::open))
        .route("/projects/{id}/tasks", get(tasks))
        .route("/projects/{id}/replies", get(first_replies))
        .route("/replies", get(learned).patch(change_learned))
        .route("/chronicle", get(chronicle))
        .route("/tasks", get(my_tasks))
        .route("/github/days", get(days))
        .route("/projects/{id}/history", get(history))
        .route("/projects/{id}/history/{hash}", get(history_step))
        .route("/projects/{id}/history/{hash}/change", get(history_change))
        .route("/tasks/login", post(login_for_tasks))
        .route("/tasks/text", get(task_text))
        .route("/tasks/picture", get(task_picture))
        .route("/tasks/mine", put(take_task))
        .route("/boards/{id}", get(team_board))
        .route("/boards/{id}/cards/{card}", patch(move_card))
        .route("/projects/{id}/digest", get(digest).post(make_digest).patch(change_digest))
        .route("/limits", get(spent))
        .route("/roles", post(add_role))
        .route("/roles/sketch", post(sketch_a_role))
        .route("/roles/ideas", post(think_of_roles))
        .route("/roles/{id}", put(change_role).delete(drop_role))
        .route("/repeats", post(add_repeat))
        .route("/repeats/{id}", put(change_repeat).delete(drop_repeat))
        .route("/repeats/{id}/now", post(repeat_now))
        .route("/app", get(facts).patch(set_up))
        .route("/app/update", post(renew))
        .route("/app/restart", post(restart))
        .route("/log/reveal", post(reveal_log))
        .route("/health/report", get(report))
        .route("/health/explain", post(explain_the_report))
        .route("/falls", get(falls))
        .route("/falls/seen", post(have_seen_the_falls))
        .route("/falls/explain", post(explain_the_fall))
        .route("/app/microphone", post(allow_microphone))
        .route("/app/print", post(print))
        .route("/app/slate", post(from_the_slate))
        .route("/trouble", post(trouble))
        .route("/chats/{id}/events", get(events))
        .route("/chats/{id}/messages", post(say))
        .route("/chats/{id}/ways/{way}", get(look_at_way).post(go_on_with_way))
        .route("/chats/{id}/branch", post(branch))
        .route("/begun/{id}", put(keep_begun).delete(end_begun))
        .route("/chats/{id}/replies", get(replies))
        .route("/chats/{id}/line", post(go_on))
        .route("/line/{id}", patch(change_waiting).delete(drop_waiting))
        .route("/line/{id}/first", post(begin_with))
        .route("/line/{id}/now", post(say_now))
        .route("/chats/{id}/brief", get(brief).patch(change_brief))
        .route("/chats/{id}/traces", get(traces))
        .route("/briefs", post(write_briefs))
        .route("/here", post(here))
        .route("/chats/{id}/members", post(add_member))
        .route("/members/{id}", patch(change_member).delete(remove_member))
        .route("/members/{id}/stop", post(stop))
        .route("/members/{id}/again", post(again))
        .route("/members/{id}/answer", post(answer_message))
        .route("/members/{id}/terminal", get(for_terminal))
        .route("/minds/others", get(other_minds))
        .route("/minds/everywhere", post(minds_everywhere))
        .route("/minds/back", post(minds_back))
        .route("/sessions", get(sessions))
        .route("/sessions/open", post(open_session))
        .route("/sessions/bring", post(bring).delete(stop_bringing))
        .route("/sessions/bring/undo", post(take_back))
        .route("/sessions/bring/seen", post(saw_bringing))
        .route("/asks/{id}", post(answer))
        .route("/refusals/{id}", post(let_through))
        .route("/projects", post(add_project))
        .route("/projects/{id}", delete(remove_project))
        .route("/accounts", post(create_account))
        .route("/accounts/{id}", delete(remove_account))
        .route("/accounts/{id}/refresh", post(refresh_account))
        .route("/accounts/{id}/login", post(login))
        .route("/logins/{id}", delete(cancel_login))
        .route("/logins/{id}/code", post(give_code))
        .route("/devices", get(devices))
        .route("/devices/link", post(link).patch(letters_bring))
        .route("/devices/{id}", delete(remove_device))
        .route("/push", get(push).post(take_push).delete(drop_push))
        .route("/push/phones", get(phones))
        .route("/push/try", post(try_push))
        .route("/outside", get(outside).post(open_outside).delete(forget_outside))
        .route("/outside/pauses", get(pauses))
        .route("/outside/misses", post(take_diary))
        .route("/outside/try", post(try_the_way))
        .route("/near", get(near).post(open_near).delete(forget_near))
        .route("/near/here", post(near_here))
        .route("/near/airdrop", post(near_airdrop))
        .merge(copies::routes())
        .merge(profile::routes())
        .merge(entrance::routes())
        .merge(files::routes())
        .merge(there::routes())
        .merge(library::routes())
        .merge(papers::routes())
        .merge(changes::routes())
        .merge(before::routes())
        .merge(trust::routes())
}

/// What changes something goes on to its end, also when nobody waits for the answer any more: a phone in a train, a page that was closed.
/// Otherwise the work of a request ends where it is as soon as its line breaks, and that may be between two things that belong together. So no
/// request has to think of it.
pub async fn to_its_end(request: Request, next: Next) -> Response {
    // Whatever is only looked up may end. So may speech, where the page sends the same sound again.
    if request.method().is_safe() || request.uri().path().starts_with("/voice") {
        return next.run(request).await;
    }
    match tokio::spawn(async move { next.run(request).await }).await.map_err(JoinError::try_into_panic) {
        Ok(response) => response,
        // The line of whoever has asked ends with it, as without this.
        Err(Ok(fallen)) => std::panic::resume_unwind(fallen),
        Err(Err(_)) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

type Answer<T> = Result<Json<T>, Refused>;

fn done() -> Json<Value> {
    Json(json!({}))
}

async fn state(State(server): Shared) -> Answer<gorynych_core::model::State> {
    Ok(Json(server.core.state()?))
}

#[derive(Deserialize)]
struct Page {
    before: Option<i64>,
    around: Option<i64>,
    after: Option<i64>,
    limit: Option<usize>,
}

async fn events(State(server): Shared, Path(id): Path<String>, Query(page): Query<Page>) -> Answer<Passage> {
    let limit = page.limit.unwrap_or(100);
    // From the middle of a chat that is open already.
    if let Some(seq) = page.around {
        return Ok(Json(server.core.events_around(&id, seq, limit)?));
    }
    if let Some(seq) = page.after {
        return Ok(Json(server.core.events_after(&id, seq, limit)?));
    }
    if page.before.is_none() {
        // The first time this takes a moment, and never again.
        let (core, chat) = (server.core.clone(), id.clone());
        let read = move || {
            if let Err(problem) = core.learn_minds(&chat) {
                note!("it is not known what a chat goes on with: {problem:#}");
            }
            core.retell(&chat)
        };
        if let Ok(Err(problem)) = tokio::task::spawn_blocking(read).await {
            note!("the words of an agent about its commands did not come: {problem:#}");
        }
    }
    let (events, more) = server.core.events(&id, page.before, limit)?;
    if page.before.is_none() {
        // Somebody opens the chat. What was said in a terminal meanwhile comes a moment later, like everything new.
        let core = server.core.clone();
        tokio::spawn(async move {
            let (reads, chat) = (core.clone(), id.clone());
            let _ = tokio::task::spawn_blocking(move || reads.catch_up(&chat)).await;
            if let Err(problem) = core.follow_elsewhere(&id).await {
                note!("what was said elsewhere did not come: {problem:#}");
            }
        });
    }
    Ok(Json(Passage { events, more, later: None }))
}

/// The stored answer of a request that must not be done twice is already JSON.
pub(crate) fn stored(answer: String) -> Response {
    ([(header::CONTENT_TYPE, "application/json")], Body::from(answer)).into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateChat {
    key: String,
    project_id: String,
    members: Vec<NewMember>,
    text: Option<String>,
    #[serde(default)]
    files: Vec<String>,
    /// A working copy of the project.
    folder: Option<String>,
    /// What it was until now, and is over with it.
    begun: Option<String>,
    #[serde(default)]
    bounds: Bounds,
}

/// What lets agents do more from now on, and so wants a fresh face from a phone. Each of them can be turned around here and nowhere else.
const A_BOUNDARY_NEEDS_A_FACE: bool = true;
/// "Allow for good" under a question of an agent.
const FOR_GOOD_NEEDS_A_FACE: bool = true;
/// "In this chat" under something that was refused. It is pressed in the middle of an answer, and the chat is all that it holds for.
const IN_ONE_CHAT_NEEDS_A_FACE: bool = false;

/// More tools that nobody is asked about any more. The page only takes some of them away.
fn allows_for_good(server: &Server, changes: &serde_json::Map<String, Value>) -> bool {
    let named = |value: Option<&Value>| value.and_then(Value::as_array).cloned().unwrap_or_default();
    let now = named(server.core.setting("allowed").as_ref());
    FOR_GOOD_NEEDS_A_FACE && named(changes.get("allowed")).iter().any(|tool| !now.contains(tool))
}

/// Whether an agent would do everything without a question from now on. Nobody who has picked up an open phone may say that for the person.
/// Where new chats begin like this anyway, the person has said it for all of them.
fn stops_asking(server: &Server, modes: impl IntoIterator<Item = Mode>) -> bool {
    let usual = server.core.setting("mode").and_then(|mode| serde_json::from_value(mode).ok());
    usual != Some(Mode::Full) && modes.into_iter().any(|mode| mode == Mode::Full)
}

async fn create_chat(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(new): Json<CreateChat>,
) -> Result<Response, Refused> {
    let goes_further = A_BOUNDARY_NEEDS_A_FACE && server.core.lifts_in_a_new_chat(&new.project_id, &new.bounds)?;
    if (goes_further || stops_asking(&server, new.members.iter().map(|member| member.mode)))
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    let core = &server.core;
    let folder = match &new.folder {
        Some(folder) => core.is_tree(&new.project_id, folder).await?,
        None => None,
    };
    let CreateChat { key, project_id, members, text, files, bounds, begun, .. } = new;
    let with = Beginning { key: &key, folder: folder.as_deref(), text: text.as_deref(), files: &files, bounds };
    let make = || core.begin_chat(&project_id, &members, &with);
    let made = core.once(&key, make)?;
    core.has_come_of_begun(begun.as_deref(), &key);
    Ok(stored(made))
}

async fn keep_begun(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(new): Json<NewBegun>,
) -> Answer<Begun> {
    Ok(Json(server.core.keep_begun(&id, &new, &visitor.device)?))
}

async fn end_begun(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.end_begun(&id)?;
    Ok(done())
}

#[derive(Deserialize)]
struct Trouble {
    /// Which part of the page.
    #[serde(rename = "where")]
    place: String,
    what: String,
    #[serde(default)]
    trace: String,
    /// The one that was open.
    chat: Option<String>,
}

async fn trouble(headers: HeaderMap, Json(Trouble { place, what, trace, chat }): Json<Trouble>) -> Answer<Value> {
    let browser = headers.get(header::USER_AGENT).and_then(|name| name.to_str().ok()).unwrap_or_default();
    log::of_a_page(&place, &what, &trace, guard::without_the_key(browser), chat.as_deref());
    Ok(done())
}

async fn say(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(mut message): Json<NewMessage>,
) -> Answer<Value> {
    mac::only_says(visitor.is_a_mac, &mut message)?;
    let core = &server.core;
    core.bring_up_to_date(&id).await;
    let is_elsewhere = message.instead.is_some() || message.way.as_deref().is_some_and(|way| core.is_aside(way));
    let said = if is_elsewhere { core.say_there(&id, &message).await? } else { core.say_once(&id, &message)? };
    where_it_went(core, &id, said)
}

fn where_it_went(core: &gorynych_core::Core, chat: &str, said: Said) -> Answer<Value> {
    Ok(Json(match said {
        Said::Seq(seq) => json!({ "seq": seq }),
        // As the line is now: a page that has lost the first answer may ask much later.
        Said::Waits(name) => json!({ "waits": name, "chat": core.chat(chat)? }),
    }))
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct GoOn {
    /// Not at once, but when the limit is back.
    then: bool,
}

async fn go_on(State(server): Shared, Path(id): Path<String>, Json(how): Json<GoOn>) -> Answer<Chat> {
    if !how.then {
        // In a terminal the answer that has broken off may have gone on already.
        server.core.catch_up(&id);
        server.core.bring_up_to_date(&id).await;
    }
    Ok(Json(server.core.go_on_with_line(&id, how.then)?))
}

async fn change_waiting(State(server): Shared, Path(id): Path<String>, Json(change): Json<LineChange>) -> Answer<Chat> {
    Ok(Json(server.core.change_waiting(&id, &change)?))
}

async fn drop_waiting(State(server): Shared, Path(id): Path<String>) -> Answer<Chat> {
    Ok(Json(server.core.drop_waiting(&id)?))
}

async fn begin_with(State(server): Shared, Path(id): Path<String>) -> Answer<Chat> {
    Ok(Json(server.core.begin_with(&id)?))
}

async fn say_now(State(server): Shared, Path(id): Path<String>) -> Answer<Chat> {
    Ok(Json(server.core.say_now(&id)?))
}

async fn look_at_way(State(server): Shared, Path((id, way)): Path<(String, String)>) -> Answer<View> {
    Ok(Json(server.core.look_at_way(&id, &way)?))
}

async fn go_on_with_way(State(server): Shared, Path((id, way)): Path<(String, String)>) -> Answer<Value> {
    server.core.go_on_with_way(&id, &way).await?;
    Ok(done())
}

#[derive(Deserialize)]
struct NewBranch {
    key: String,
    seq: i64,
    /// With this message and the answers to it, not only with what stands before it.
    #[serde(default)]
    answers: bool,
    /// Only this member comes along.
    only: Option<String>,
    way: Option<String>,
}

async fn branch(
    State(server): Shared,
    Path(id): Path<String>,
    Json(new): Json<NewBranch>,
) -> Result<Response, Refused> {
    let from = Fork { way: new.way.as_deref(), seq: new.seq, with_answers: new.answers, only: new.only.as_deref() };
    Ok(stored(server.core.once(&new.key, || server.core.fork(&id, &from))?))
}

#[derive(Deserialize)]
struct AnswerIt {
    key: String,
    seq: i64,
    way: Option<String>,
}

/// Once more, or beside the others when this one was not asked.
async fn answer_message(
    State(server): Shared,
    Path(id): Path<String>,
    Json(it): Json<AnswerIt>,
) -> Result<Response, Refused> {
    let core = &server.core;
    let act = async {
        core.answer_message(&id, it.way.as_deref(), it.seq).await?;
        Ok(json!({}))
    };
    Ok(stored(core.once_done(&it.key, act).await?))
}

/// The first time after a start all chats of the last months are read, and nothing else may wait for that.
async fn at_leisure<T: Send + 'static>(
    server: &Server,
    ask: impl FnOnce(&gorynych_core::Core) -> anyhow::Result<T> + Send + 'static,
) -> Answer<T> {
    let core = server.core.clone();
    Ok(Json(tokio::task::spawn_blocking(move || ask(&core)).await??))
}

async fn replies(State(server): Shared, Path(id): Path<String>) -> Answer<Vec<Reply>> {
    at_leisure(&server, move |core| core.replies(&id)).await
}

async fn first_replies(State(server): Shared, Path(id): Path<String>) -> Answer<Vec<Reply>> {
    at_leisure(&server, move |core| core.first_replies(&id)).await
}

async fn chronicle(State(server): Shared) -> Answer<Chronicle> {
    at_leisure(&server, |core| core.chronicle()).await
}

async fn learned(State(server): Shared) -> Answer<Vec<Reply>> {
    at_leisure(&server, |core| core.learned()).await
}

async fn change_learned(State(server): Shared, Json(change): Json<Learning>) -> Answer<Vec<Reply>> {
    at_leisure(&server, |core| core.change_learned(change)).await
}

async fn change_chat(State(server): Shared, Path(id): Path<String>, Json(new): Json<ChatChange>) -> Answer<Chat> {
    Ok(Json(server.core.change_chat(&id, &new)?))
}

async fn erase_chat(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    tokio::task::spawn_blocking(move || server.core.erase_chat(&id)).await??;
    Ok(done())
}

async fn empty_trash(State(server): Shared) -> Answer<Value> {
    tokio::task::spawn_blocking(move || server.core.empty_trash()).await??;
    Ok(done())
}

#[derive(Deserialize)]
struct Of {
    project: Option<String>,
}

async fn sessions(State(server): Shared, Query(at): Query<Of>) -> Answer<Sessions> {
    Ok(Json(server.core.sessions(at.project.as_deref()).await?))
}

async fn open_session(State(server): Shared, Json(asked): Json<OpenSession>) -> Answer<Chat> {
    Ok(Json(server.core.open_session(&asked).await?))
}

#[derive(Deserialize)]
struct Bring {
    #[serde(flatten)]
    wish: bring::Wish,
    mode: Option<Mode>,
}

async fn bring(State(server): Shared, Json(asked): Json<Bring>) -> Answer<Bringing> {
    Ok(Json(server.core.bring(asked.wish, asked.mode.unwrap_or_default())?))
}

async fn stop_bringing(State(server): Shared) -> Answer<Value> {
    server.core.stop_bringing();
    Ok(done())
}

async fn take_back(State(server): Shared) -> Answer<TakenBack> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.take_back()).await??))
}

async fn saw_bringing(State(server): Shared) -> Answer<Value> {
    server.core.saw_bringing();
    Ok(done())
}

async fn for_terminal(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    let command = server.core.command_for_terminal(&id)?;
    Ok(Json(command.map_or(json!({}), |command| json!({ "command": command }))))
}

#[derive(Deserialize)]
struct Search {
    q: String,
    chat: Option<String>,
}

async fn search(State(server): Shared, Query(Search { q, chat }): Query<Search>) -> Answer<Found> {
    let find = move || match chat {
        Some(chat) => server.core.find_in_chat(&chat, &q),
        None => server.core.find(&q),
    };
    Ok(Json(tokio::task::spawn_blocking(find).await??))
}

async fn add_member(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(new): Json<NewMember>,
) -> Result<Response, Refused> {
    if stops_asking(&server, [new.mode])
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    Ok(Json(server.core.add_member(&id, &new)?).into_response())
}

#[derive(Deserialize)]
struct ChangeMember {
    model: Option<String>,
    effort: Option<String>,
    mode: Option<Mode>,
    role: Option<String>,
}

async fn change_member(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(new): Json<ChangeMember>,
) -> Result<Response, Refused> {
    let now = server.core.mode_of(&id)?;
    if stops_asking(&server, new.mode.filter(|mode| *mode != now))
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    if let Some(role) = &new.role {
        // An empty one ends the part.
        server.core.play_role(&id, Some(role.as_str()).filter(|role| !role.is_empty()))?;
    }
    if new.model.is_some() || new.effort.is_some() {
        // Empty is as usual.
        server.core.change_mind(&id, &MindChange { model: new.model.map(Some), effort: new.effort.map(Some) })?;
    }
    Ok(Json(server.core.change_member(&id, None, new.mode)?).into_response())
}

#[derive(Deserialize)]
struct Whose {
    provider: Provider,
}

/// Who does something else than usual. It may look into conversations that nobody has opened for long.
async fn other_minds(State(server): Shared, Query(of): Query<Whose>) -> Answer<Vec<Had>> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.others(of.provider)).await??))
}

/// Everybody of this program does as usual from now on. The answer is what they had, for whoever wants it back.
async fn minds_everywhere(State(server): Shared, Json(of): Json<Whose>) -> Answer<Vec<Had>> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.all_as_usual(of.provider)).await??))
}

async fn minds_back(State(server): Shared, Json(had): Json<Vec<Had>>) -> Answer<Value> {
    tokio::task::spawn_blocking(move || server.core.as_they_were(&had)).await??;
    Ok(done())
}

async fn skills(State(server): Shared, Path(id): Path<String>) -> Answer<Vec<Skill>> {
    Ok(Json(server.core.skills(&id).await?))
}

#[derive(Deserialize)]
struct NewRole {
    name: String,
    words: String,
    mode: Option<Mode>,
}

async fn add_role(State(server): Shared, Json(new): Json<NewRole>) -> Answer<Role> {
    Ok(Json(server.core.keep_role(None, &new.name, &new.words, new.mode)?))
}

#[derive(Deserialize)]
struct Needed {
    wish: String,
    now: Option<Sketch>,
}

/// Neither of the two keeps anything.
async fn sketch_a_role(State(server): Shared, Json(Needed { wish, now }): Json<Needed>) -> Answer<Sketch> {
    Ok(Json(server.core.sketch_a_role(&wish, now.as_ref()).await?))
}

async fn think_of_roles(State(server): Shared) -> Answer<Vec<Sketch>> {
    Ok(Json(server.core.think_of_roles().await?))
}

async fn change_role(State(server): Shared, Path(id): Path<String>, Json(new): Json<NewRole>) -> Answer<Role> {
    Ok(Json(server.core.keep_role(Some(&id), &new.name, &new.words, new.mode)?))
}

async fn drop_role(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.drop_role(&id)?;
    Ok(done())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewRepeat {
    chat_id: String,
    text: String,
    to: Vec<String>,
    rule: Rule,
    #[serde(default = "yes")]
    on: bool,
}

fn yes() -> bool {
    true
}

async fn add_repeat(State(server): Shared, Json(new): Json<NewRepeat>) -> Answer<Repeat> {
    Ok(Json(server.core.keep_repeat(None, &new.chat_id, &new.text, &new.to, new.rule, new.on)?))
}

async fn change_repeat(State(server): Shared, Path(id): Path<String>, Json(new): Json<NewRepeat>) -> Answer<Repeat> {
    Ok(Json(server.core.keep_repeat(Some(&id), &new.chat_id, &new.text, &new.to, new.rule, new.on)?))
}

#[derive(Deserialize)]
struct Once {
    key: String,
}

async fn repeat_now(State(server): Shared, Path(id): Path<String>, Json(Once { key }): Json<Once>) -> Answer<Value> {
    let (chat, said) = server.core.repeat_now(&id, &key)?;
    where_it_went(&server.core, &chat, said)
}

async fn drop_repeat(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.drop_repeat(&id)?;
    Ok(done())
}

/// Only what has been changed.
#[derive(Deserialize)]
struct Sources {
    paths: Option<Vec<String>>,
    unwanted: Option<Vec<String>>,
}

async fn set_sources(State(server): Shared, Path(id): Path<String>, Json(new): Json<Sources>) -> Answer<Value> {
    if let Some(paths) = &new.paths {
        server.core.set_sources(&id, paths)?;
    }
    if let Some(unwanted) = &new.unwanted {
        server.core.set_unwanted(&id, unwanted)?;
    }
    Ok(done())
}

#[derive(Deserialize)]
struct SharedSources {
    paths: Vec<String>,
}

async fn set_shared_sources(State(server): Shared, Json(new): Json<SharedSources>) -> Answer<Value> {
    server.core.set_shared_sources(&new.paths)?;
    Ok(done())
}

/// A line can be drawn from anywhere. To take one away needs a face.
fn bound(server: &Server, visitor: &Visitor, place: Place, new: &Bounds) -> Result<Response, Refused> {
    if A_BOUNDARY_NEEDS_A_FACE
        && server.core.lifts(place, new)?
        && let Some(first) = visitor.is_held_back(server)
    {
        return Ok(first);
    }
    server.core.set_bounds(place, new)?;
    Ok(done().into_response())
}

#[derive(Deserialize)]
struct Switch {
    cut: bool,
}

async fn switch_net(State(server): Shared, Json(Switch { cut }): Json<Switch>) -> Answer<Value> {
    server.core.switch_net(cut)?;
    Ok(done())
}

#[derive(Serialize)]
struct InSight {
    #[serde(skip_serializing_if = "Option::is_none")]
    sees: Option<Tunnel>,
}

async fn vpn_in_sight(State(server): Shared) -> Json<InSight> {
    Json(InSight { sees: server.core.sees_a_vpn() })
}

#[derive(Deserialize)]
struct WithoutVpn {
    stops: Stops,
}

/// What macOS itself keeps wants the password of this Mac, and only whoever sits there sees the window that asks for it.
async fn stop_without_the_vpn(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(WithoutVpn { stops }): Json<WithoutVpn>,
) -> Answer<Value> {
    let is_locked = server.core.has_a_lock();
    if is_locked || matches!(stops, Stops::Sites | Stops::Everything) {
        on_this_mac(&visitor)?;
    }
    // It goes on when the page is gone: whoever has given the password means it.
    let core = server.core.clone();
    let is_done = tokio::spawn(async move { core.stop_without_the_vpn(stops).await }).await??;
    Ok(Json(json!({ "done": is_done })))
}

async fn set_bounds(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(new): Json<Bounds>,
) -> Result<Response, Refused> {
    bound(&server, &visitor, Place::Everywhere, &new)
}

async fn set_bounds_of_project(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(new): Json<Bounds>,
) -> Result<Response, Refused> {
    bound(&server, &visitor, Place::Project(&id), &new)
}

async fn set_bounds_of_chat(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(new): Json<Bounds>,
) -> Result<Response, Refused> {
    bound(&server, &visitor, Place::Chat(&id), &new)
}

#[derive(Deserialize)]
struct OfProject {
    project: Option<String>,
}

async fn context(State(server): Shared, Query(of): Query<OfProject>) -> Answer<Vec<ContextFolder>> {
    Ok(Json(server.core.context(of.project.as_deref()).await?))
}

#[derive(Deserialize)]
struct Asked {
    #[serde(default)]
    q: String,
}

async fn notes(State(server): Shared, Path(id): Path<String>, Query(asked): Query<Asked>) -> Answer<Vec<NoteRow>> {
    Ok(Json(server.core.notes(&id, &asked.q).await?))
}

#[derive(Deserialize)]
struct File {
    path: String,
}

async fn open_note(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(file): Json<File>,
) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    // Only a note of this project, and not any file that a page can name.
    app(Wish::Open(server.core.is_note(&id, &file.path).await?));
    Ok(done())
}

#[derive(Deserialize)]
struct Many {
    moves: Vec<Move>,
}

async fn move_chats(State(server): Shared, Json(many): Json<Many>) -> Answer<Moves> {
    Ok(Json(server.core.move_chats(&many.moves).await?))
}

async fn sorting(State(server): Shared) -> Answer<Vec<Sorting>> {
    Ok(Json(server.core.sorting().await?))
}

/// Folders of a project that somebody has open in the tree, all in one question.
#[derive(Deserialize)]
struct OpenFolders {
    /// A working copy. Without it the folder of the project.
    at: Option<String>,
    #[serde(default)]
    open: Vec<String>,
    /// The version that the page has.
    known: Option<String>,
}

async fn files_of_project(
    State(server): Shared,
    Path(id): Path<String>,
    Json(asked): Json<OpenFolders>,
) -> Answer<Folders> {
    Ok(Json(server.core.folders(&id, asked.at.as_deref(), &asked.open, asked.known.as_deref()).await?))
}

#[derive(Deserialize)]
struct Below {
    at: Option<String>,
    #[serde(default)]
    q: String,
}

async fn changed_files(State(server): Shared, Path(id): Path<String>, Query(asked): Query<Below>) -> Answer<Finds> {
    Ok(Json(server.core.changed_files(&id, asked.at.as_deref()).await?))
}

async fn find_files(State(server): Shared, Path(id): Path<String>, Query(asked): Query<Below>) -> Answer<Finds> {
    Ok(Json(server.core.find_files(&id, asked.at.as_deref(), &asked.q).await?))
}

async fn trees(State(server): Shared, Path(id): Path<String>) -> Answer<Vec<Tree>> {
    Ok(Json(server.core.trees(&id).await?))
}

#[derive(Deserialize)]
struct NewTree {
    branch: String,
}

async fn add_tree(State(server): Shared, Path(id): Path<String>, Json(new): Json<NewTree>) -> Answer<Tree> {
    Ok(Json(server.core.add_tree(&id, &new.branch).await?))
}

/// What goes with a copy because git leaves it out, as far as the person has seen it by name.
#[derive(Deserialize, Default)]
struct Lost {
    #[serde(default)]
    lose: Vec<String>,
}

async fn drop_tree(
    State(server): Shared,
    Path(id): Path<String>,
    Query(tree): Query<File>,
    lost: Option<Json<Lost>>,
) -> Answer<Value> {
    let Json(Lost { lose }) = lost.unwrap_or_default();
    server.core.drop_tree(&id, &tree.path, &lose).await?;
    Ok(done())
}

async fn worktrees(State(server): Shared, Path(id): Path<String>) -> Answer<Worktrees> {
    Ok(Json(server.core.worktrees(&id).await?))
}

#[derive(Deserialize)]
struct Anew {
    #[serde(default)]
    anew: bool,
}

async fn tasks(State(server): Shared, Path(id): Path<String>, Query(how): Query<Anew>) -> Answer<Tasks> {
    Ok(Json(server.core.tasks(&id, how.anew).await?))
}

#[derive(Deserialize)]
struct WhichHistory {
    most: Option<usize>,
    /// With the branches that are only on a server.
    #[serde(default)]
    everybody: bool,
}

async fn history(State(server): Shared, Path(id): Path<String>, Query(which): Query<WhichHistory>) -> Answer<History> {
    Ok(Json(server.core.history(&id, which.most.unwrap_or(100), which.everybody).await?))
}

async fn history_step(State(server): Shared, Path((id, hash)): Path<(String, String)>) -> Answer<HistoryChanges> {
    Ok(Json(server.core.history_step(&id, &hash).await?))
}

#[derive(Deserialize)]
struct WhichFile {
    path: String,
}

async fn history_change(
    State(server): Shared,
    Path((id, hash)): Path<(String, String)>,
    Query(WhichFile { path }): Query<WhichFile>,
) -> Answer<Value> {
    Ok(Json(json!({ "change": server.core.history_change(&id, &hash, &path).await? })))
}

async fn days(State(server): Shared, Query(how): Query<Anew>) -> Answer<gorynych_core::days::GithubDays> {
    Ok(Json(server.core.days(how.anew).await?))
}

async fn my_tasks(State(server): Shared, Query(how): Query<Anew>) -> Answer<Tasks> {
    Ok(Json(server.core.my_tasks(how.anew).await?))
}

#[derive(Deserialize)]
struct Signing {
    /// To put cards into other columns, and not only to see them.
    #[serde(default)]
    moves: bool,
}

async fn login_for_tasks(State(server): Shared, Query(how): Query<Signing>) -> Answer<Login> {
    Ok(Json(server.core.start_task_login(how.moves)?))
}

#[derive(Deserialize)]
struct Reading {
    url: String,
    #[serde(default)]
    anew: bool,
}

async fn task_text(State(server): Shared, Query(what): Query<Reading>) -> Answer<TaskText> {
    Ok(Json(server.core.read_task(&what.url, what.anew).await?))
}

#[derive(Deserialize)]
struct Taking {
    url: String,
    mine: bool,
}

async fn take_task(State(server): Shared, Json(what): Json<Taking>) -> Answer<Value> {
    server.core.take_task(&what.url, what.mine).await?;
    Ok(done())
}

async fn task_picture(State(server): Shared, Query(what): Query<Reading>) -> Result<Response, Refused> {
    let (bytes, media) = server.core.task_picture(&what.url).await?;
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static(media)),
        // Under one address it never changes, but a phone that is lost should not keep it for long.
        (header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=3600")),
    ];
    Ok((headers, Body::from(bytes)).into_response())
}

#[derive(Deserialize)]
struct Drawing {
    /// One of the views of the team, and without it the first one.
    #[serde(default)]
    view: String,
    #[serde(default)]
    all: bool,
    #[serde(default)]
    anew: bool,
}

async fn team_board(State(server): Shared, Path(id): Path<String>, Query(how): Query<Drawing>) -> Answer<TeamBoard> {
    Ok(Json(server.core.team_board(&id, &how.view, how.all, how.anew).await?))
}

#[derive(Deserialize)]
struct MovingCard {
    /// The one that the column belongs to.
    #[serde(default)]
    view: String,
    column: Option<String>,
}

async fn move_card(
    State(server): Shared,
    Path((board, card)): Path<(String, String)>,
    Json(to): Json<MovingCard>,
) -> Answer<Value> {
    server.core.move_card(&board, &to.view, &card, to.column.as_deref()).await?;
    Ok(done())
}

async fn digest(State(server): Shared, Path(id): Path<String>) -> Answer<Digest> {
    Ok(Json(server.core.digest(&id)?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Make {
    /// Only when something has happened since the last one, and that is not fresh.
    #[serde(default)]
    if_old: bool,
}

async fn make_digest(State(server): Shared, Path(id): Path<String>, Json(make): Json<Make>) -> Answer<Digest> {
    Ok(Json(server.core.make_digest(&id, make.if_old)?))
}

async fn change_digest(State(server): Shared, Path(id): Path<String>, Json(change): Json<Change>) -> Answer<Digest> {
    Ok(Json(server.core.change_digest(&id, change)?))
}

async fn brief(State(server): Shared, Path(id): Path<String>) -> Answer<Brief> {
    Ok(Json(server.core.brief(&id)?))
}

async fn change_brief(State(server): Shared, Path(id): Path<String>, Json(change): Json<Change>) -> Answer<Brief> {
    Ok(Json(server.core.change_brief(&id, change)?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Seen {
    chats: Vec<String>,
    #[serde(default)]
    if_old: bool,
}

async fn write_briefs(State(server): Shared, Json(seen): Json<Seen>) -> Answer<Value> {
    server.core.write_briefs(&seen.chats, if seen.if_old { Cause::Seen } else { Cause::Asked })?;
    Ok(done())
}

/// Somebody does something on a page.
async fn here(State(server): Shared) -> Answer<Value> {
    Ok(Json(server.core.here()?.map_or(json!({}), |away| json!(away))))
}

async fn traces(State(server): Shared, Path(id): Path<String>) -> Answer<Traces> {
    Ok(Json(server.core.traces(&id).await?))
}

#[derive(Deserialize)]
struct Days {
    #[serde(default = "a_week")]
    days: u32,
}

fn a_week() -> u32 {
    7
}

async fn spent(State(server): Shared, Query(over): Query<Days>) -> Answer<Vec<Spent>> {
    Ok(Json(server.core.spent(over.days)?))
}

async fn remove_member(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.remove_member(&id)?;
    Ok(done())
}

async fn stop(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.stop(&id)?;
    Ok(done())
}

async fn again(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.bring_member_up_to_date(&id).await;
    server.core.again(&id)?;
    Ok(done())
}

#[derive(Deserialize)]
struct GiveAnswer {
    allow: bool,
    note: Option<String>,
    #[serde(default)]
    answers: Answers,
    /// With a yes: from now on nobody is asked about this tool.
    #[serde(default)]
    always: bool,
}

async fn answer(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(given): Json<GiveAnswer>,
) -> Result<Response, Refused> {
    mac::nothing_for_good(visitor.is_a_mac, given.always)?;
    if given.allow && given.always {
        if FOR_GOOD_NEEDS_A_FACE && let Some(first) = visitor.is_held_back(&server) {
            return Ok(first);
        }
        server.core.allow_for_good(&id)?;
    } else {
        server.core.answer(&id, given.allow, given.note, given.answers)?;
    }
    Ok(done().into_response())
}

#[derive(Deserialize)]
struct LetThrough {
    /// In this chat from now on, and not only once.
    #[serde(default)]
    always: bool,
}

async fn let_through(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(how): Json<LetThrough>,
) -> Result<Response, Refused> {
    // A guest may say yes, but nothing of his stays when he has gone.
    if how.always
        && (IN_ONE_CHAT_NEEDS_A_FACE || visitor.visit.is_some())
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    server.core.let_through(&id, how.always)?;
    Ok(done().into_response())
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

async fn create_account(
    State(server): Shared,
    Json(new): Json<CreateAccount>,
) -> Answer<gorynych_core::model::Account> {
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

/// Guests come first: whoever looks for somebody who should not be there finds him at the top.
async fn devices(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Vec<Device>> {
    let guests = server.visits.all().into_iter().map(|visit| visit.as_device(&visitor.device));
    Ok(Json(guests.chain(server.core.devices(&visitor.device)?).collect()))
}

#[derive(Deserialize)]
struct Where {
    /// For a browser on this Mac, though there is a public address.
    #[serde(default)]
    here: bool,
    /// For a device in the network at home.
    #[serde(default)]
    near: bool,
}

async fn link(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Query(place): Query<Where>,
) -> Answer<Value> {
    let keep = |code: &str, ends| server.core.add_link(code, ends, Some(&visitor.device));
    let address = match place {
        Where { here: true, .. } => server.home(),
        Where { near: true, .. } => server.near_address()?,
        Where { .. } => server.address(),
    };
    let (url, expires_at) = guard::new_link(&address, keep)?;
    let mut said = json!({ "url": url, "expiresAt": expires_at });
    // For a computer that cannot see the code on this screen. On this Mac nobody has to type anything.
    if let Some((_, code)) = url.split_once('#').filter(|_| !url.starts_with("http://")) {
        // Somebody on the Mac connects what is his. Far away he may sit at the computer of somebody else.
        let guest = !visitor.is_on_this_mac();
        let (letters, until) = server.entrance.letters_for(code, &visitor.device, guest);
        (said["letters"], said["lettersUntil"], said["guest"]) = (letters.into(), until.into(), guest.into());
    }
    Ok(Json(said))
}

#[derive(Deserialize)]
struct LettersBring {
    guest: bool,
}

/// What the letters beside the last link of this device bring: an hour, or somebody who stays.
async fn letters_bring(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(LettersBring { guest }): Json<LettersBring>,
) -> Response {
    if server.entrance.letters_bring(&visitor.device, guest) {
        return done().into_response();
    }
    let words = word!(
        "Буквы больше не действуют. Сделай новую ссылку, и появятся новые",
        "The letters work no more. Make a new link, and new ones come with it"
    );
    refuse(StatusCode::GONE, "over", words)
}

async fn remove_device(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
) -> Result<Response, Refused> {
    if visitor.visit.is_some_and(|visit| !visit.may_take_off(&id)) {
        return Ok(not_for_a_guest());
    }
    server.disconnect(&id)?;
    Ok(done().into_response())
}

/// Whether news come to this device, and the key that its browser wants to know first.
#[derive(Serialize)]
struct NewsHere {
    key: String,
    on: bool,
    /// The person does not want them there, and has said so.
    refused: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    last: Option<Sent>,
}

async fn push(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<NewsHere> {
    let device = &visitor.device;
    Ok(Json(NewsHere {
        key: push::public_key(&server)?,
        on: server.core.pushes()?.iter().any(|(one, _)| one == device),
        refused: refusing(&server).contains(device),
        last: server.last_sent(device),
    }))
}

/// The devices whose owner does not want news there. It is a setting like the others, and the page writes it too (web/src/news/news-offer.tsx).
const NO_NEWS_ON: &str = "noNewsOn";

fn refusing(server: &Server) -> Vec<String> {
    let list = server.core.setting(NO_NEWS_ON).and_then(|list| serde_json::from_value(list).ok());
    list.unwrap_or_default()
}

/// iOS takes an address back without a word now and then, and the page asks for another one. Not where the person has said no.
fn say_no(server: &Server, device: &str, is_no: bool) -> anyhow::Result<()> {
    let known: Vec<String> = server.core.devices(device)?.into_iter().map(|device| device.id).collect();
    let mut list = refusing(server);
    let before = list.clone();
    list.retain(|one| one != device && known.contains(one));
    list.extend(is_no.then(|| device.to_owned()));
    if list != before {
        let changes = [(NO_NEWS_ON.to_owned(), if list.is_empty() { Value::Null } else { json!(list) })];
        server.core.set(&changes.into_iter().collect())?;
    }
    Ok(())
}

/// Another device, as this Mac sees it.
#[derive(Serialize)]
struct PhoneNews {
    id: String,
    name: String,
    on: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    last: Option<Sent>,
}

/// Those that get news, or have got some. Whoever has never asked for any is not there.
async fn phones(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Vec<PhoneNews>> {
    let pushes = server.core.pushes()?;
    let all = server.core.devices(&visitor.device)?.into_iter().map(|device| PhoneNews {
        on: pushes.iter().any(|(one, _)| *one == device.id),
        last: server.last_sent(&device.id),
        id: device.id,
        name: device.name,
    });
    Ok(Json(all.filter(|phone| phone.on || phone.last.is_some()).collect()))
}

#[derive(Deserialize)]
struct Try {
    /// Missing on the device itself.
    device: Option<String>,
}

/// One to look at. On the phone itself there is time to put Gorynych away first, as it is when a real one comes.
async fn try_push(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(wanted): Json<Try>,
) -> Answer<Sent> {
    const TO_PUT_IT_AWAY: Duration = Duration::from_secs(5);
    let device = wanted.device.unwrap_or_else(|| visitor.device.clone());
    let is_here = device == visitor.device;
    if !is_here {
        on_this_mac(&visitor)?;
    }
    // iOS stops the page that has asked as soon as it is out of sight, and the push has to go out all the same.
    let work = tokio::spawn(async move {
        if is_here {
            tokio::time::sleep(TO_PUT_IT_AWAY).await;
        }
        push::try_it(&server, &device).await
    });
    Ok(Json(work.await.map_err(anyhow::Error::from)??))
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
    server.has_its_page_near(&visitor.device, visitor.is_near())?;
    say_no(&server, &visitor.device, false)?;
    Ok(done())
}

async fn drop_push(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    server.core.set_push(&visitor.device, None)?;
    say_no(&server, &visitor.device, true)?;
    Ok(done())
}

async fn outside(State(server): Shared) -> Json<Outside> {
    Json(server.outside())
}

/// Both sides of what went wrong on the way: what this Mac has noticed, and what phones have written down.
#[derive(Serialize)]
struct BothSides {
    #[serde(flatten)]
    here: Pauses,
    misses: Vec<Told>,
}

#[derive(Serialize)]
struct Told {
    #[serde(flatten)]
    miss: Miss,
    /// Missing when the device is not connected any more.
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
}

async fn pauses(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<BothSides> {
    let devices = server.core.devices(&visitor.device)?;
    let named = |miss: Miss| {
        let name = devices.iter().find(|device| device.id == miss.device).map(|device| device.name.clone());
        Told { miss, name }
    };
    Ok(Json(BothSides { here: server.pauses(), misses: server.misses().into_iter().map(named).collect() }))
}

/// Only from outside. On this Mac nobody has a way to lose.
async fn take_diary(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(diary): Json<Diary>,
) -> Answer<Value> {
    if !visitor.is_on_this_mac() {
        server.take_diary(diary, &visitor.device);
    }
    Ok(done())
}

#[derive(Deserialize)]
struct Open {
    on: bool,
}

/// Only on the Mac itself. A phone would saw off the branch it sits on, and a stolen one must not open the way again.
fn on_this_mac(visitor: &Visitor) -> anyhow::Result<()> {
    anyhow::ensure!(
        visitor.is_on_this_mac(),
        word!("Это можно только на самом Mac", "This can only be done on the Mac itself")
    );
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

async fn near(State(server): Shared) -> Json<NearNow> {
    Json(server.near_now())
}

async fn open_near(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(open): Json<Open>,
) -> Answer<NearNow> {
    on_this_mac(&visitor)?;
    if open.on {
        server.open_near()?
    } else {
        server.close_near(false).await?
    }
    Ok(Json(server.near_now()))
}

/// The network of this moment is a home as well.
async fn near_here(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<NearNow> {
    on_this_mac(&visitor)?;
    server.is_at_home_here().await?;
    Ok(Json(server.near_now()))
}

/// The profile goes to a device nearby. There Apple vouches for who is who, and nobody in the same network can put another one in its place.
async fn near_airdrop(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    app(Wish::AirDrop(server.profile_for_a_device()?));
    Ok(done())
}

async fn forget_near(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<NearNow> {
    on_this_mac(&visitor)?;
    server.close_near(true).await?;
    Ok(Json(server.near_now()))
}

async fn try_the_way(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Trial> {
    on_this_mac(&visitor)?;
    Ok(Json(server.try_the_way().await?))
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

/// A window that shows the end of a chat. On this Mac it may do that for hours while nobody is there.
async fn look(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Json(look): Json<Look>,
) -> Answer<Value> {
    if visitor.is_on_this_mac() { server.lies_open(id, look.seq) } else { server.core.saw(&id, look.seq) }?;
    Ok(done())
}

#[derive(Deserialize)]
struct Turned {
    page: String,
    seen: bool,
}

async fn turn_page(State(server): Shared, Json(Turned { page, seen }): Json<Turned>) -> Json<Value> {
    server.core.page_is_seen(&page, seen);
    done()
}

/// Every program of this person is looked at, which takes some milliseconds.
async fn health(State(server): Shared) -> Answer<Health> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.health()).await?))
}

async fn disk(State(server): Shared) -> Answer<Disk> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.disk()).await?))
}

async fn troubles(State(server): Shared) -> Answer<Vec<Mishap>> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.troubles()).await??))
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Free {
    /// The programs that only wait.
    Memory,
    /// What comes back by itself.
    Disk,
}

#[derive(Deserialize)]
struct Freed {
    what: Free,
}

async fn free(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(Freed { what }): Json<Freed>,
) -> Answer<Value> {
    on_this_mac(&visitor)?;
    match what {
        Free::Memory => server.core.let_all_rest(),
        Free::Disk => tokio::task::spawn_blocking(move || server.core.free_the_disk()).await??,
    }
    Ok(done())
}

async fn servers(State(server): Shared, Path(project): Path<String>) -> Answer<Servers> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.servers(&project)).await??))
}

#[derive(Deserialize)]
struct Start {
    /// The person has seen the whole command, and has said yes to it.
    #[serde(default)]
    agreed: bool,
    /// It runs, and is ended first. The name is that of the running one then.
    #[serde(default)]
    again: bool,
}

async fn start_server(
    State(server): Shared,
    Path((project, name)): Path<(String, String)>,
    Json(Start { agreed, again }): Json<Start>,
) -> Answer<Value> {
    // To its end, also when nobody waits for it any more: an ended one that nobody has started again would be the worst of both.
    let core = server.core.clone();
    let start = async move {
        if again {
            core.restart_server(&project, &name, agreed).await
        } else {
            core.start_server(&project, &name, agreed).await
        }
    };
    tokio::spawn(start).await??;
    Ok(done())
}

#[derive(Deserialize)]
struct Forget {
    #[serde(default)]
    forget: bool,
}

/// It takes up to three seconds, and nobody else is to wait for it.
async fn end_server(
    State(server): Shared,
    Path((project, name)): Path<(String, String)>,
    Query(Forget { forget }): Query<Forget>,
) -> Answer<Value> {
    let end = move || {
        if forget { server.core.forget_server(&project, &name) } else { server.core.end_server(&project, &name) }
    };
    tokio::task::spawn_blocking(end).await??;
    Ok(done())
}

async fn server_log(State(server): Shared, Path((project, name)): Path<(String, String)>) -> Answer<Value> {
    let said = tokio::task::spawn_blocking(move || server.core.server_log(&project, &name)).await??;
    Ok(Json(json!({ "said": said })))
}

async fn containers(State(server): Shared, Path(project): Path<String>) -> Answer<Containers> {
    Ok(Json(server.core.containers(&project).await?))
}

#[derive(Deserialize)]
struct TurnedContainers {
    ids: Vec<String>,
    on: bool,
    /// Those that run already are stopped first.
    #[serde(default)]
    again: bool,
}

async fn turn_containers(
    State(server): Shared,
    Path(project): Path<String>,
    Json(TurnedContainers { ids, on, again }): Json<TurnedContainers>,
) -> Answer<Value> {
    let core = server.core.clone();
    let turn = if again {
        Turn::Restart
    } else if on {
        Turn::Start
    } else {
        Turn::Stop
    };
    tokio::spawn(async move { core.turn_containers(&project, &ids, turn).await }).await??;
    Ok(done())
}

async fn container_log(State(server): Shared, Path((project, container)): Path<(String, String)>) -> Answer<Value> {
    Ok(Json(json!({ "said": server.core.container_log(&project, &container).await? })))
}

/// It takes up to three seconds, and nobody else is to wait for it.
async fn end_left(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    tokio::task::spawn_blocking(move || server.core.end_left(&id)).await??;
    Ok(done())
}

async fn set(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(changes): Json<serde_json::Map<String, Value>>,
) -> Result<Response, Refused> {
    if visitor.visit.is_some() && !changes.keys().all(|name| visits::may_set(name)) {
        return Ok(not_for_a_guest());
    }
    // From then on conversations bring their projects along, as if somebody had added all of them.
    let brings = changes.get(bring::SETTING).is_some_and(|since| !since.is_null());
    let mode: Option<Mode> = changes.get("mode").and_then(|mode| serde_json::from_value(mode.clone()).ok());
    if (brings || stops_asking(&server, mode) || allows_for_good(&server, &changes))
        && let Some(first) = visitor.is_held_back(&server)
    {
        return Ok(first);
    }
    server.core.set(&changes)?;
    if changes.contains_key("awake") {
        server.keep_awake();
    }
    Ok(done().into_response())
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

#[derive(Deserialize)]
struct Spoken {
    /// Which sample of the dictation it begins with.
    at: usize,
    #[serde(default)]
    last: bool,
    #[serde(default)]
    small: bool,
    /// Which text the page has.
    seen: Option<u32>,
    language: Option<String>,
    words: Option<String>,
}

async fn hear_on(
    State(server): Shared,
    Path(id): Path<String>,
    Query(spoken): Query<Spoken>,
    sound: Bytes,
) -> Answer<Taken> {
    let piece = Piece {
        at: spoken.at,
        sound: Piece::samples(&sound, spoken.small)?,
        is_last: spoken.last,
        seen: spoken.seen,
        language: spoken.language.unwrap_or_else(|| "ru".into()),
        words: spoken.words.unwrap_or_default(),
    };
    Ok(Json(server.core.hear_on(&id, piece).await?))
}

async fn hear_no_more(State(server): Shared, Path(id): Path<String>) -> Answer<Value> {
    server.core.hear_no_more(&id);
    Ok(done())
}

async fn get_ready_to_hear(State(server): Shared) -> Answer<Value> {
    server.core.get_ready_to_hear().await?;
    Ok(done())
}

async fn fetch_model(State(server): Shared) -> Answer<Voice> {
    Ok(Json(server.core.fetch_model(Source::default())))
}

#[derive(Deserialize)]
struct Dropped {
    name: String,
    #[serde(default)]
    inside: Vec<String>,
}

async fn which_folder(Json(dropped): Json<Dropped>) -> Answer<Value> {
    let look = move || folders::which(&dropped.name, &dropped.inside);
    Ok(Json(json!({ "paths": tokio::task::spawn_blocking(look).await?? })))
}

async fn find_folders(Query(search): Query<Search>) -> Answer<FolderList> {
    Ok(Json(tokio::task::spawn_blocking(move || folders::find(&search.q)).await??))
}

/// The app, if the request comes from one of its own windows.
pub fn app<'a>(server: &'a Server, visitor: &Visitor) -> anyhow::Result<&'a App> {
    server.app.get().filter(|_| visitor.is_the_window()).context(word!(
        "Это можно только в окне приложения на самом Mac",
        "This can only be done in the window of the app on the Mac itself"
    ))
}

async fn choose_folder(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let (chosen, answer) = oneshot::channel();
    app(&server, &visitor)?(Wish::Folder(chosen));
    Ok(Json(json!({ "path": answer.await.ok().flatten() })))
}

#[derive(Deserialize)]
struct Which {
    /// One of the working copies of the project.
    path: Option<String>,
}

async fn reveal(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Path(id): Path<String>,
    Query(which): Query<Which>,
) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    let project = server.core.state()?.projects.into_iter().find(|project| project.id == id);
    let project = project.context(word!("Такого проекта нет", "There is no such project"))?.path;
    let copy = match which.path {
        Some(path) => server.core.is_tree(&id, &path).await?,
        None => None,
    };
    app(Wish::Reveal(copy.unwrap_or(project).into()));
    Ok(done())
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Setup {
    at_login: Option<bool>,
}

async fn facts(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let mut said = json!({ "version": env!("CARGO_PKG_VERSION") });
    if let Some(update) = server.update() {
        said["update"] = json!(update);
    }
    if let Ok(app) = app(&server, &visitor) {
        said["window"] = json!(ask(app, None).await?);
    }
    Ok(Json(said))
}

/// The answer may not arrive: the app is about to close.
async fn renew(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    if server.update().is_none_or(|update| update.problem.is_some()) {
        return Err(anyhow::anyhow!(word!("Новой версии нет", "There is no newer version")).into());
    }
    app(Wish::Renew);
    Ok(done())
}

async fn restart(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    app(&server, &visitor)?(Wish::Restart);
    Ok(done())
}

async fn reveal_log(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    let log = log::last_file().context(word!("Журнал пока пуст", "The log is still empty"))?;
    app(&server, &visitor)?(Wish::Reveal(log));
    Ok(done())
}

#[derive(Deserialize)]
struct Wanted {
    /// The fall it is about.
    fall: Option<String>,
    /// With the command at which it was. That one is a word of the chat, so only when the person says so.
    #[serde(default)]
    whole: bool,
}

/// The same as on the page for when this one does not open.
async fn report(State(server): Shared, Query(wanted): Query<Wanted>) -> Answer<Value> {
    let way = plain::step(&server.outside());
    let falls = server.core.falls()?;
    let fall = wanted.fall.and_then(|at| falls.into_iter().find(|fall| fall.at == at));
    let write = move || {
        let rest = server.core.report(Some((&server.core.health(), &server.core.disk())), way);
        fall.map_or(rest.clone(), |fall| format!("{}\n\n{rest}", fall.in_short(wanted.whole)))
    };
    Ok(Json(json!({ "report": tokio::task::spawn_blocking(write).await? })))
}

/// The same report, read by a model of the person because they have pressed.
async fn explain_the_report(State(server): Shared) -> Answer<Value> {
    let (way, core) = (plain::step(&server.outside()), server.core.clone());
    let write = move || core.report(Some((&core.health(), &core.disk())), way);
    let report = tokio::task::spawn_blocking(write).await?;
    Ok(Json(json!({ "explained": server.core.explain_the_report(&report).await? })))
}

async fn falls(State(server): Shared) -> Answer<Value> {
    Ok(Json(json!({ "falls": server.core.falls()? })))
}

async fn have_seen_the_falls(State(server): Shared) -> Answer<Value> {
    server.core.have_seen_the_falls()?;
    Ok(done())
}

#[derive(Deserialize)]
struct WhichFall {
    at: String,
}

/// A model is asked, and only because the person has pressed.
async fn explain_the_fall(State(server): Shared, Json(WhichFall { at }): Json<WhichFall>) -> Answer<Value> {
    Ok(Json(json!({ "explained": server.core.explain_the_fall(&at).await? })))
}

/// A page in a window of the app has no printer. It shows what is to be printed, and nothing else, for as long as that takes.
async fn print(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    app(&server, &visitor)?(Wish::Print);
    Ok(done())
}

/// After a no macOS never asks again: it can only be allowed in its settings, and a page cannot open them.
async fn allow_microphone(State(server): Shared, Extension(visitor): Extension<Visitor>) -> Answer<Value> {
    app(&server, &visitor)?(Wish::Microphone);
    Ok(done())
}

#[derive(Deserialize)]
struct FromTheSlate {
    wish: SlateWish,
}

/// The slate on the desktop is a page like the others, and has no way into the app either.
async fn from_the_slate(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Json(FromTheSlate { wish }): Json<FromTheSlate>,
) -> Answer<Value> {
    app(&server, &visitor)?(Wish::Slate(wish));
    Ok(done())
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
    answer.await.context(word!("Приложение закрывается", "The app is closing"))?
}

async fn folders(Query(folder): Query<Folder>) -> Answer<FolderList> {
    // A drive that sleeps, or a question of macOS to the person, can take its time.
    Ok(Json(tokio::task::spawn_blocking(move || folders::list(folder.path.as_deref())).await??))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_full_disk_has_a_code_of_its_own() {
        const NO_SPACE_LEFT: i32 = 28;
        let full = Refused::from(std::io::Error::from_raw_os_error(NO_SPACE_LEFT)).into_response();
        let other = Refused::from(std::io::Error::other("something else")).into_response();
        assert_eq!((full.status().as_u16(), other.status().as_u16()), (507, 422));
    }

    #[tokio::test]
    async fn what_a_program_has_said_is_told_to_the_person_and_not_to_the_log() {
        let said = Refused::from(LastWords("It ended at once: the password is hunter2".into())).into_response();
        assert_eq!(said.extensions().get::<Reason>().unwrap().words, "a program has told why");
        let body = axum::body::to_bytes(said.into_body(), 1 << 10).await.unwrap();
        assert!(String::from_utf8_lossy(&body).contains("hunter2"));
    }
}
