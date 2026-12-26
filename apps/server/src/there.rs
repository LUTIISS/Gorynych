//! Another Gorynych in this one: the Mac at work, or another account of this Mac. This service comes in there like a device does
//! (`mac.rs` is that side of it), keeps a picture of its chats, and passes on what the person does with them. A page only ever
//! speaks with its own service, so nothing foreign gets into it, and no cookie leaves.
//!
//! What comes from there is foreign, and may be the words of somebody who has taken that Mac over. So it is read into our own
//! shapes, within limits, and gets a mark (`marks.rs`). It can show wrong words in its own chats, and nothing more.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, SystemTime};

use anyhow::{Context as _, Result, anyhow, bail, ensure};
use axum::body::Bytes;
use axum::extract::{Extension, Path, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{patch, post};
use axum::{Json, Router};
use gorynych_core::model::{Attachment, Body, Chat, ChatEvent, Extent, Live, LiveTool, MemberState, Passage, Push};
use gorynych_core::{kind_of_picture, note, say, word};
use http_body_util::BodyExt as _;
use jiff::{SignedDuration, Timestamp};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::broadcast;
use tokio::task::AbortHandle;
use tokio::time::{Instant, timeout};

use crate::api::{Refused, nothing_here, refuse};
use crate::files::{self, encoded};
use crate::guard::{Visitor, hash, secret};
use crate::mac::{self, Answer, Enter, Hello, Inside, Meet, Met, Named, Side, Told, Words};
use crate::marks::{self, Mark};
use crate::way::{self, Address, LARGEST_WORDS, Question, Refusal, Way};
use crate::{Server, face, papers};

/// Among what the service keeps for itself. No copy takes it along.
const KEPT: &str = "other macs";
/// Those that were disconnected here while they were away. They hear of it when they are back, and take this Mac off their list.
const LEFT: &str = "macs that do not know yet";
/// Before the name of a Mac: its chats as they were last. They stand here also when this app was closed while that Mac sleeps. What was
/// said in them is not written down.
const LAST: &str = "chats of another mac ";
/// So often at most, as long as it is there.
const WRITES: Duration = Duration::from_secs(5 * 60);
/// Those that were touched last. Everything else is there again when it is.
const WRITTEN_CHATS: usize = 300;
/// After that nobody waits for them any more.
const WAITS_FOR_THEM: SignedDuration = SignedDuration::from_hours(30 * 24);
/// Nobody has more, and each of them costs a connection.
const MOST_MACS: usize = 8;
/// So many connections are kept for the next question.
const MOST_FREE_WAYS: usize = 3;
/// It says something every 15 seconds (stream.rs).
const SILENCE: Duration = Duration::from_secs(40);
/// Whoever was heard so lately is there, as far as one can tell.
const LATELY: SignedDuration = SignedDuration::from_secs(20);
/// Until both have shown who they are,
const KNOCKS: Duration = Duration::from_secs(20);
/// and at each of the other ports of this Mac, where a program of somebody else may only listen.
const LOOKS: Duration = Duration::from_secs(3);
const PAUSES: [u64; 6] = [1, 2, 5, 15, 30, 60];
/// The longest of them for another account of this Mac.
const NEXT_DOOR: Duration = Duration::from_secs(5);
/// Nobody waits for a goodbye, and it is said for thirty days: a Mac that is gone for good must not be called every minute for so long.
const OF_A_GOODBYE: [u64; 10] = [1, 2, 5, 15, 30, 60, 5 * 60, 15 * 60, 30 * 60, 60 * 60];
const LOOKS_AT_THE_CLOCK: Duration = Duration::from_secs(5);
/// One that does not know this Mac any more is asked only now and then: the person has to do something first.
const STRANGE: Duration = Duration::from_secs(600);
/// So many of the last words of a chat are held, for so many chats: they can be read while that Mac sleeps.
const HELD_EVENTS: usize = 200;
const HELD_CHATS: usize = 30;
/// So much of one chat at most, as it is sent.
const HELD_BYTES: usize = 4 * 1024 * 1024;
/// So much of what waits in the lines of all its chats, and so much of what is being written there at the moment. Nobody has a tenth of it.
const HELD_WORDS: usize = 16 * 1024 * 1024;
/// A single piece of news that is longer is none: the longest message of a person has a tenth of that.
const LARGEST_NEWS: usize = 2 * 1024 * 1024;
/// A page is told again about everything when it has fallen behind by so many news.
const NEWS: usize = 1024;
/// The app takes one of these when the usual port belongs to another account of the Mac.
pub const PORTS: std::ops::RangeInclusive<u16> = crate::USUAL_PORT..=crate::USUAL_PORT + 9;

/// What is kept of another Mac.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Known {
    /// How it is called here, in the marks.
    id: String,
    name: String,
    address: Address,
    /// How this Mac is called there.
    device: String,
    /// Only the right one can answer to it.
    key: String,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
struct Left {
    known: Known,
    since: Timestamp,
}

/// How things are between the two.
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum How {
    #[default]
    Looking,
    Here,
    /// It sleeps, or is not in the net.
    Away {
        /// When it has last said something. Missing when that was never.
        #[serde(skip_serializing_if = "Option::is_none")]
        since: Option<String>,
        /// It is there, and somebody on the way opens the line to it. A page that does not know this yet takes it for asleep.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        opened: bool,
    },
    /// It does not know us any more: somebody has taken this Mac off its list.
    Strange,
}

/// As the pages see it.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub id: String,
    pub name: String,
    pub address: String,
    #[serde(flatten)]
    pub how: How,
    /// Grows when what a page has read of its chats does not count any more.
    pub rev: u64,
    pub projects: Vec<Named>,
    pub roles: Vec<Named>,
    pub chats: Vec<Chat>,
    pub live: Vec<Live>,
}

/// News of another Mac, for the pages.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Heard {
    /// Everything about it. It takes the place of whatever a page has held.
    Mac {
        mac: Box<Shown>,
    },
    MacGone {
        id: String,
    },
    /// One thing has changed there.
    There {
        mac: String,
        push: Box<Told>,
    },
}

#[derive(Default)]
struct Picture {
    how: How,
    /// So often it has told everything about itself since the app was started.
    meetings: u64,
    rev: u64,
    /// The last thing it has said, by its own count.
    last: Option<i64>,
    seen: Option<Timestamp>,
    projects: Vec<Named>,
    roles: Vec<Named>,
    chats: Vec<Chat>,
    live: HashMap<String, Live>,
    /// The end of the chats that were read last, the latest one first.
    read: Vec<Read>,
}

/// What is written down of it.
#[derive(Serialize, Deserialize)]
struct Last {
    at: Option<Timestamp>,
    projects: Vec<Named>,
    roles: Vec<Named>,
    #[serde(deserialize_with = "mac::readable")]
    chats: Vec<Chat>,
}

struct Read {
    chat: String,
    events: Vec<ChatEvent>,
    /// As they are sent, or more than that.
    bytes: usize,
}

pub struct Other {
    known: Mutex<Known>,
    mark: Mark,
    picture: Mutex<Picture>,
    /// Connections with nothing to do. While an answer takes its time the next question goes over another one.
    ways: Mutex<Vec<Way>>,
    work: Mutex<Option<AbortHandle>>,
    /// Somebody wants something of it, so it is looked for at once.
    wanted: tokio::sync::Notify,
}

pub struct Others {
    all: Mutex<Vec<Arc<Other>>>,
    heard: broadcast::Sender<Arc<Heard>>,
    /// Held while something about them is written down.
    writing: Mutex<()>,
}

impl Default for Others {
    fn default() -> Self {
        Self { all: Mutex::default(), heard: broadcast::channel(NEWS).0, writing: Mutex::default() }
    }
}

/// Everything else in a chat is cut to a size when it comes (marks.rs). A message that waits is there to be read and changed as a whole.
fn words_in_line(chat: &Chat) -> usize {
    chat.line.iter().map(|waiting| waiting.text.len()).sum()
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Picture {
    /// Gives what the pages hear of it. `None` for news about a chat or a member that nobody has told of. `bytes`: how long it was.
    /// Whatever comes, what is held of it has an end.
    fn hear(&mut self, told: Told, bytes: usize) -> Option<Told> {
        let knows = |chats: &[Chat], id: &str| chats.iter().any(|chat| chat.id == id);
        let is_in = |chats: &[Chat], id: &str, member: &str| {
            let chat = chats.iter().find(|chat| chat.id == id);
            chat.is_some_and(|chat| chat.members.iter().any(|known| known.id == member))
        };
        if bytes > LARGEST_NEWS && !matches!(told, Told::Whole { .. }) {
            return None;
        }
        match &told {
            Told::Whole { projects, roles, chats, live, last_seq, anew } => {
                (self.projects, self.roles, self.chats) = (projects.clone(), roles.clone(), chats.clone());
                self.live = live.iter().map(|live| (live.member_id.clone(), live.clone())).collect();
                // Its count has begun again, or more was missed than it tells one by one. Otherwise that comes right after this.
                if *anew || self.last.is_some_and(|last| last > *last_seq) {
                    self.last = None;
                    self.read.clear();
                    self.rev += 1;
                }
                self.last = Some(self.last.unwrap_or(*last_seq));
                self.read.retain(|read| knows(chats, &read.chat));
            }
            Told::Projects { projects } => self.projects.clone_from(projects),
            Told::Roles { roles } => self.roles.clone_from(roles),
            Told::Chat { chat } => {
                let others = self.chats.iter().filter(|known| known.id != chat.id);
                let in_line: usize = others.chain([&**chat]).map(words_in_line).sum();
                let is_full = self.chats.len() >= marks::MOST_CHATS;
                // Somebody has gone back in it, and what was read of it is not the chat any more.
                let turned = |known: &Chat| known.id == chat.id && known.turned != chat.turned;
                if self.chats.iter().any(turned) {
                    self.read.retain(|read| read.chat != chat.id);
                }
                match self.chats.iter_mut().find(|known| known.id == chat.id) {
                    _ if in_line > HELD_WORDS => return None,
                    Some(known) if known.rev >= chat.rev => return None,
                    Some(known) => (**chat).clone_into(known),
                    None if is_full => return None,
                    None => self.chats.push((**chat).clone()),
                }
            }
            Told::ChatGone { id } => {
                self.chats.retain(|chat| chat.id != *id);
                self.live.retain(|_, live| live.chat_id != *id);
                self.read.retain(|read| read.chat != *id);
            }
            Told::Event { event } => {
                self.last = self.last.max(Some(event.seq));
                if !knows(&self.chats, &event.chat_id) {
                    return None;
                }
                if let Some(read) = self.read.iter_mut().find(|read| read.chat == event.chat_id) {
                    read.add(event, bytes);
                }
                self.read.retain(|read| read.bytes <= HELD_BYTES);
                self.finish(event);
            }
            Told::Live { chat_id, member_id, block, at, text } => {
                if !is_in(&self.chats, chat_id, member_id) {
                    return None;
                }
                let fresh = || Live {
                    chat_id: chat_id.clone(),
                    member_id: member_id.clone(),
                    block: *block,
                    text: String::new(),
                    tool: None,
                };
                let written: usize = self.live.values().map(|live| live.text.len()).sum();
                let live = self.live.entry(member_id.clone()).or_insert_with(fresh);
                if live.block != *block {
                    (live.block, live.text) = (*block, String::new());
                }
                // By letters as a page counts them. A gap is told to the page as it is, and it asks for everything.
                if live.text.encode_utf16().count() == *at && written + text.len() <= HELD_WORDS {
                    live.text.push_str(text);
                }
            }
            Told::LiveTool { chat_id, member_id, tool } => {
                if !is_in(&self.chats, chat_id, member_id) {
                    return None;
                }
                self.set_tool(chat_id, member_id, tool.clone());
            }
            Told::Unknown => return None,
        }
        Some(told)
    }

    /// Of an answer that is written down nothing is being written any more.
    fn finish(&mut self, event: &ChatEvent) {
        let Some(member) = &event.member_id else { return };
        match &event.body {
            Body::Answer { .. } => {
                if let Some(live) = self.live.get_mut(member) {
                    (live.block, live.text) = (live.block.saturating_add(1), String::new());
                }
            }
            Body::Turn { .. } => drop(self.live.remove(member)),
            _ => {}
        }
    }

    fn set_tool(&mut self, chat: &str, member: &str, tool: Option<LiveTool>) {
        if let Some(live) = self.live.get_mut(member) {
            live.tool = tool;
        } else if tool.is_some() {
            let live =
                Live { chat_id: chat.to_owned(), member_id: member.to_owned(), block: 0, text: String::new(), tool };
            self.live.insert(member.to_owned(), live);
        }
    }

    /// Nobody can tell what goes on there now, so nobody seems to work or to ask. When it is back it tells everything anew.
    fn falls_quiet(&mut self) {
        self.live.clear();
        for member in self.chats.iter_mut().flat_map(|chat| &mut chat.members) {
            (member.state, member.queued) = (MemberState::Idle, 0);
        }
    }

    /// Whoever has taken this Mac off the list does not want to be read here any more, also not what was read before.
    fn is_taken_back(&mut self) {
        let Self { how, meetings, rev, .. } = std::mem::take(self);
        *self = Self { how, meetings, rev: rev + 1, ..Self::default() };
    }

    fn to_write_down(&self) -> Last {
        let mut chats = self.chats.clone();
        chats.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        chats.truncate(WRITTEN_CHATS);
        Last { at: self.seen, projects: self.projects.clone(), roles: self.roles.clone(), chats }
    }

    fn remember(&mut self, last: Last) {
        (self.seen, self.projects, self.roles, self.chats) = (last.at, last.projects, last.roles, last.chats);
        self.falls_quiet();
    }

    fn keep(&mut self, chat: &str, events: &[ChatEvent]) {
        self.read.retain(|read| read.chat != chat);
        let events = events[events.len().saturating_sub(HELD_EVENTS)..].to_vec();
        let bytes = bytes_of(&events);
        if bytes <= HELD_BYTES {
            self.read.insert(0, Read { chat: chat.to_owned(), events, bytes });
            self.read.truncate(HELD_CHATS);
        }
    }
}

impl Read {
    fn add(&mut self, event: &ChatEvent, bytes: usize) {
        if self.events.last().is_some_and(|last| last.seq >= event.seq) {
            return;
        }
        self.events.push(event.clone());
        self.events.drain(..self.events.len().saturating_sub(HELD_EVENTS));
        self.bytes += bytes;
        if self.bytes > HELD_BYTES {
            // Most of what was added is gone again.
            self.bytes = bytes_of(&self.events);
        }
    }
}

/// Another version may have written it. The chats of this Mac open without the other ones.
fn readable<T: serde::de::DeserializeOwned>(kept: &[u8]) -> Vec<T> {
    serde_json::from_slice(kept).unwrap_or_else(|problem| {
        note!("what was kept about other Macs cannot be read: {problem}");
        Vec::new()
    })
}

fn bytes_of(events: &[ChatEvent]) -> usize {
    serde_json::to_vec(events).map_or(usize::MAX, |said| said.len())
}

impl Other {
    fn new(known: Known) -> Self {
        let mark = Mark::of(&known.id);
        let (picture, ways, work, wanted) = Default::default();
        Self { known: Mutex::new(known), mark, picture, ways, work, wanted }
    }

    pub fn shown(&self) -> Shown {
        let Known { id, name, address, .. } = locked(&self.known).clone();
        let picture = locked(&self.picture);
        Shown {
            id,
            name,
            address: address.as_host(),
            how: picture.how.clone(),
            rev: picture.rev,
            projects: picture.projects.clone(),
            roles: picture.roles.clone(),
            chats: picture.chats.clone(),
            live: picture.live.values().cloned().collect(),
        }
    }

    fn name(&self) -> String {
        locked(&self.known).name.clone()
    }

    fn id(&self) -> String {
        locked(&self.known).id.clone()
    }

    fn last(&self) -> String {
        format!("{LAST}{}", self.id())
    }

    fn is_far(&self) -> bool {
        locked(&self.known).address.far
    }

    /// A connection on which both sides have shown who they are.
    async fn come_in(&self, server: &Server) -> Result<Way> {
        let known = locked(&self.known).clone();
        let mut ports = vec![known.address.port];
        if !known.address.far && PORTS.contains(&known.address.port) {
            // Which account of this Mac gets the usual port is a matter of who is first.
            ports.extend(PORTS.filter(|port| *port != known.address.port && *port != server.port));
        }
        let mut problem = None;
        for port in ports {
            let address = Address { port, ..known.address.clone() };
            let patience = if port == known.address.port { KNOCKS } else { LOOKS };
            match timeout(patience, knock(server, &known, &address)).await.context(Away).flatten() {
                Ok(way) => {
                    if port != known.address.port {
                        locked(&self.known).address.port = port;
                        server.keep_others()?;
                    }
                    return Ok(way);
                }
                // The first one is where it should be, so that is the answer that counts.
                Err(why) => problem = problem.or(Some(why)),
            }
        }
        Err(problem.context("there is no port to look at")?)
    }

    /// A file of a message goes there before the message does. Gives the name that it has there.
    async fn give_file(&self, server: &Server, id: &str) -> Result<String> {
        let (file, kept) = (server.core.attachment(id)?, server.core.kept_file(id, false)?);
        let mut path = format!("/api/files?name={}", encoded(&file.name));
        if let Some(Extent { width, height }) = file.picture {
            path += &format!("&width={width}&height={height}");
        }
        let body = tokio::fs::read(&kept.path).await?.into();
        let kind = "application/octet-stream";
        let question = Question { method: Method::POST, path: &path, kind, body, most: LARGEST_WORDS };
        let (_, given) = self.over(server, &question).await?;
        Ok(way::understood::<Attachment>(&given)?.id)
    }

    /// Whatever it is called there, a picture is what begins like one, and anything else is only handed over to be saved.
    async fn file(&self, server: &Server, id: &str, is_small: bool) -> Result<Response> {
        let path = format!("/api/files/{id}?small={is_small}");
        let (headers, bytes) = self.over(server, &Question::for_a_file(&path)).await?;
        let name = way::name_in(&headers).unwrap_or_else(|| word!("Файл", "File").to_owned());
        let picture = kind_of_picture(&bytes[..bytes.len().min(16)]);
        files::as_file(bytes, picture, &name)
    }

    /// A file that a chat over there speaks of. What may be looked at is decided there. How it is shown is decided here, and as
    /// strictly as for our own (papers.rs).
    async fn paper(&self, server: &Server, path: &str, what: &str, part: Option<&HeaderValue>) -> Result<Response> {
        if what == "file" {
            // It may be a film, so it has a line of its own until its end.
            let mut way = self.come_in(server).await.map_err(away)?;
            let answer = way.send(&Question::for_a_file(path), part).await.map_err(away)?;
            return way::hand_on(way, answer).await.map_err(away);
        }
        let (_, bytes) = self.over(server, &Question::for_a_file(path)).await?;
        if what == "locked" {
            return Ok(papers::in_a_frame(bytes));
        }
        let is_drawn = matches!(kind_of_picture(&bytes[..bytes.len().min(16)]), Some("image/png" | "image/jpeg"));
        ensure!(is_drawn, word!("Это не картинка", "This is no picture"));
        Ok(papers::as_drawing(bytes))
    }

    /// Whether this Mac is off its list now.
    async fn leave(&self, server: &Server) -> bool {
        match self.ask::<Value>(server, Method::POST, "/api/mac/leave", &Value::Null).await {
            Ok(_) => true,
            Err(why) => why.is::<Stranger>(),
        }
    }

    async fn was_seen(&self, server: &Server, chat: &str, seq: i64) -> Result<()> {
        let path = format!("/api/chats/{}/look", self.mark.off(chat)?);
        self.ask::<Value>(server, Method::POST, &path, &json!({ "seq": seq })).await.map(drop)
    }

    /// Words there and words back.
    async fn ask<T: serde::de::DeserializeOwned>(
        &self,
        server: &Server,
        method: Method,
        path: &str,
        said: &Value,
    ) -> Result<T> {
        let (_, answer) = self.over(server, &Question::in_words(method, path, said)?).await?;
        way::understood(&answer)
    }

    /// One question with its answer, over a line that has nothing to do or over a new one: whatever takes long holds nobody else up.
    async fn over(&self, server: &Server, question: &Question<'_>) -> Result<(HeaderMap, Bytes)> {
        let speaks = self.speaks();
        let held = {
            let mut ways = locked(&self.ways);
            ways.retain(|way| speaks && way.is_open());
            ways.pop()
        };
        if let Some(way) = held {
            match self.put(way, question).await {
                // It has died while it had nothing to do, or what we had been given there has run out.
                Err(why) if !is_a_no(&why) => {}
                done => return done,
            }
        }
        let way = self.come_in(server).await.map_err(away)?;
        self.put(way, question).await.map_err(away)
    }

    /// Otherwise its lines may be dead and look alive: after a sleep, or when a VPN has changed its server.
    fn speaks(&self) -> bool {
        locked(&self.picture).seen.is_some_and(|seen| Timestamp::now().duration_since(seen) < LATELY)
    }

    async fn put(&self, mut way: Way, question: &Question<'_>) -> Result<(HeaderMap, Bytes)> {
        let done = way.whole(question).await;
        if done.as_ref().err().is_none_or(is_a_no) {
            let mut ways = locked(&self.ways);
            if way.is_open() && ways.len() < MOST_FREE_WAYS {
                ways.push(way);
            }
        }
        done
    }
}

/// It has understood us and has said no. Not that it does not let us in with what we had.
fn is_a_no(why: &anyhow::Error) -> bool {
    why.downcast_ref::<Refusal>().is_some_and(|no| no.status != StatusCode::UNAUTHORIZED)
}

/// It has taken this Mac off its list.
#[derive(Debug)]
struct Stranger;

impl std::fmt::Display for Stranger {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(word!("Там этот Mac больше не подключён", "This Mac is not connected there any more"))
    }
}

impl std::error::Error for Stranger {}

/// It sleeps, or is not in the net, or its app is closed. It may answer a moment later.
#[derive(Debug)]
struct Away;

impl std::fmt::Display for Away {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(word!("Тот Mac не отвечает", "That Mac does not answer"))
    }
}

/// Somebody opens the line on the way (`mac::is_opened`). Nothing goes over it then, and there is no button for that either.
#[derive(Debug)]
struct Opened;

impl std::fmt::Display for Opened {
    fn fmt(&self, out: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        out.write_str(mac::opened())
    }
}

impl std::error::Error for Opened {}

/// Everything but a clear no.
fn away(why: anyhow::Error) -> anyhow::Error {
    if why.is::<Refusal>() || why.is::<Stranger>() || why.is::<Opened>() { why } else { why.context(Away) }
}

fn somebody_else() -> &'static str {
    word!("По этому адресу отвечает кто-то другой", "Somebody else answers at that address")
}

/// First the other one shows who it is, and only then we do. So a program that waits at its port learns nothing.
async fn knock(server: &Server, known: &Known, address: &Address) -> Result<Way> {
    greet(server, known, address, Way::open(address).await?).await
}

async fn greet(server: &Server, known: &Known, address: &Address, mut way: Way) -> Result<Way> {
    let (id, asked) = (known.device.clone(), mac::with_seals(secret(), way.certificate()));
    let hello = json!(Hello { id: id.clone(), nonce: asked.clone() });
    let answer: Answer = way.ask_a_stranger("/api/mac/hello", &hello).await.map_err(stranger)?;
    let at = address.as_host();
    let words = Words { side: Side::There, at: &at, device: &id, asked: &asked, answered: &answer.nonce };
    ensure!(words.are_signed(&face::decode(&known.key)?, &answer.signature), somebody_else());
    // Before we show who we are: whoever sits on this line would be let in with that.
    ensure!(!mac::is_opened(&answer.nonce, way.certificate()), Opened);
    let words = Words { side: Side::Here, ..words };
    let signature = words.sign(&mac::own_key(server)?);
    let enter = json!(Enter { id, asked, nonce: answer.nonce, signature });
    let inside: Inside = way.ask_a_stranger("/api/mac/enter", &enter).await.map_err(stranger)?;
    way.comes_in(&inside.token)?;
    Ok(way)
}

/// Up to 0.13 nobody there knows this request, and its home door is shut for another account.
fn too_old(why: anyhow::Error) -> anyhow::Error {
    let is_old = |no: &Refusal| [StatusCode::NOT_FOUND, StatusCode::FORBIDDEN].contains(&no.status);
    if !why.downcast_ref::<Refusal>().is_some_and(is_old) {
        return why;
    }
    anyhow!(word!(
        "На том Mac старый Горыныч, он так ещё не умеет. Обнови его и создай новую ссылку",
        "That Mac has an older Gorynych, which cannot do this yet. Update it and make a new link"
    ))
}

/// Whoever is not on its list any more hears a plain no. Anybody at that address could say it, and could as well be silent.
fn stranger(why: anyhow::Error) -> anyhow::Error {
    let code = why.downcast_ref::<Refusal>().map(|no| no.code.as_str());
    match code {
        Some(mac::NOBODY) => Stranger.into(),
        Some(mac::OPENED) => Opened.into(),
        _ => why,
    }
}

/// Lines of the stream of another Mac, as they come.
struct Lines {
    body: hyper::body::Incoming,
    held: Vec<u8>,
    /// Up to here there is no end of a message.
    looked: usize,
}

impl Lines {
    /// What stands after `data:` in the next message. `None` at the end.
    async fn next(&mut self) -> Result<Option<Vec<u8>>> {
        loop {
            let from = self.looked.saturating_sub(1);
            if let Some(end) = self.held[from..].windows(2).position(|two| two == b"\n\n") {
                self.looked = 0;
                let message: Vec<u8> = self.held.drain(..from + end + 2).collect();
                let data = message.split(|one| *one == b'\n').find_map(|line| line.strip_prefix(b"data: "));
                return Ok(Some(data.unwrap_or_default().to_vec()));
            }
            self.looked = self.held.len();
            ensure!(self.held.len() <= LARGEST_WORDS, "one message is too long");
            let frame = timeout(SILENCE, self.body.frame()).await.context("it has said nothing for too long")?;
            let Some(frame) = frame else { return Ok(None) };
            if let Some(data) = frame?.data_ref() {
                self.held.extend_from_slice(data);
            }
        }
    }
}

impl Server {
    /// The other Macs of the person, as they were when the app was closed.
    pub fn meet_again(self: &Arc<Self>) -> Result<()> {
        for known in self.core.own(KEPT)?.map_or_else(Vec::new, |kept| readable::<Known>(&kept)) {
            let other = Other::new(known);
            // Without it they come when that Mac does.
            if let Some(last) = self.core.own(&other.last())?.and_then(|last| serde_json::from_slice(&last).ok()) {
                locked(&other.picture).remember(last);
            }
            self.follow_other(Arc::new(other));
        }
        for left in self.left()? {
            tokio::spawn(say_goodbye(Arc::downgrade(self), left));
        }
        Ok(())
    }

    fn left(&self) -> Result<Vec<Left>> {
        Ok(self.core.own(LEFT)?.map_or_else(Vec::new, |kept| readable(&kept)))
    }

    fn keep_left(&self, change: impl FnOnce(&mut Vec<Left>)) -> Result<()> {
        let _one = locked(&self.others.writing);
        let mut all = self.left()?;
        change(&mut all);
        self.core.keep_own(LEFT, &serde_json::to_vec(&all)?)
    }

    fn keep_others(&self) -> Result<()> {
        let all: Vec<Known> = locked(&self.others.all).iter().map(|other| locked(&other.known).clone()).collect();
        self.core.keep_own(KEPT, &serde_json::to_vec(&all)?)
    }

    /// Its chats as they are now, or nothing any more. Without that everything goes on, for example on a full disk.
    fn write_down(&self, other: &Arc<Other>, is_taken_back: bool) {
        let written = || -> Result<()> {
            if is_taken_back {
                return self.core.forget_own(&other.last());
            }
            let last = serde_json::to_vec(&locked(&other.picture).to_write_down())?;
            ensure!(last.len() <= HELD_BYTES, "that is too much");
            let _one = locked(&self.others.writing);
            // It may have been disconnected at this very moment, and then nothing of it stays.
            let is_known = locked(&self.others.all).iter().any(|one| Arc::ptr_eq(one, other));
            if is_known { self.core.keep_own(&other.last(), &last) } else { Ok(()) }
        };
        if let Err(problem) = written() {
            note!("the chats of another Mac were not written down: {problem:#}");
        }
    }

    pub fn others(&self) -> Vec<Heard> {
        let all = locked(&self.others.all);
        all.iter().map(|other| Heard::Mac { mac: Box::new(other.shown()) }).collect()
    }

    pub fn hear_others(&self) -> broadcast::Receiver<Arc<Heard>> {
        self.others.heard.subscribe()
    }

    fn other(&self, id: &str) -> Result<Arc<Other>> {
        let all = locked(&self.others.all);
        let other = all.iter().find(|other| locked(&other.known).id == id).cloned();
        other.context(word!("Этот Mac больше не подключён", "This Mac is not connected any more"))
    }

    fn tell_of(&self, other: &Other) {
        let _ = self.others.heard.send(Arc::new(Heard::Mac { mac: Box::new(other.shown()) }));
    }

    fn follow_other(self: &Arc<Self>, other: Arc<Other>) {
        let (server, followed) = (Arc::downgrade(self), other.clone());
        let work = tokio::spawn(async move { follow(server, followed).await });
        *locked(&other.work) = Some(work.abort_handle());
        locked(&self.others.all).push(other.clone());
        self.tell_of(&other);
    }

    /// With the link of a new device, which was made there.
    async fn add_other(self: &Arc<Self>, link: &str) -> Result<Arc<Other>> {
        let (address, code) = Address::of_link(link).context(word!(
            "Это не ссылка Горыныча. На том Mac открой в настройках «Телефон и доступ» и создай новую",
            "This is no link of Gorynych. Open “Phone and access” in the settings of that Mac and make a new one"
        ))?;
        let known = locked(&self.others.all).len();
        ensure!(
            known < MOST_MACS,
            word!("Больше восьми Mac сразу не бывает", "More than eight Macs at once are too many")
        );
        // The usual slip: a link that was made for a browser on that computer means the Mac on which it is opened.
        let only_there = || {
            word!(
                "Эта ссылка работает только на том Mac, где её создали. Если это другой компьютер, включи на нём «Доступ снаружи» и создай новую",
                "This link only works on the Mac where it was made. If that is another computer, turn on “Access from anywhere” there and make a new one"
            )
        };
        ensure!(address.far || address.port != self.port, only_there());
        let key = face::encode(&mac::open_part(&mac::own_key(self)?));
        let way = Way::open(&address).await;
        let mut way = if address.far { way? } else { way.context(only_there())? };
        let (code, at, nonce) = (hash(&code), address.as_host(), mac::with_seals(secret(), way.certificate()));
        let name = mac::name_of_this_mac(address.far).await;
        let proof = mac::prove(Side::Here, &code, &at, &[&nonce, &key, &name]);
        let meet = json!(Meet { name, key, nonce: nonce.clone(), proof });
        let met: Met = way.ask_a_stranger("/api/mac/meet", &meet).await.map_err(stranger).map_err(too_old)?;
        let is_it = mac::is_proven(Side::There, &code, &at, &[&nonce, &met.key, &met.id, &met.name], &met.proof);
        ensure!(is_it, somebody_else());
        // It was disconnected while it was away, and has not heard so yet. Now that would send this Mac away again.
        self.keep_left(|all| all.retain(|one| one.known.key != met.key))?;
        let is_known = locked(&self.others.all).iter().find(|other| locked(&other.known).key == met.key).cloned();
        if let Some(again) = is_known {
            // Connected once more, maybe because it had taken us off its list. How the person has called it stays, and what was
            // begun in its chats. But a link can claim to be of any Mac, so the key is shown at the new address before the old one goes.
            let claimed = Known { address: address.clone(), device: met.id.clone(), ..locked(&again.known).clone() };
            let shown = timeout(KNOCKS, knock(self, &claimed, &address)).await.context(Away).flatten();
            ensure!(shown.is_ok(), somebody_else());
            {
                let mut known = locked(&again.known);
                (known.address, known.device) = (address, met.id);
            }
            self.keep_others()?;
            again.wanted.notify_one();
            return Ok(again);
        }
        let name: String = met.name.trim().chars().take(60).collect();
        let name = if name.is_empty() { "Mac".to_owned() } else { name };
        let id = secret()[..6].to_owned();
        let other = Arc::new(Other::new(Known { id, name, address, device: met.id, key: met.key }));
        self.follow_other(other.clone());
        self.keep_others()?;
        Ok(other)
    }

    /// Everything of it goes at once. It is told, now or when it is back, and takes this Mac off its list.
    async fn forget_other(self: &Arc<Self>, other: &Arc<Other>) -> Result<()> {
        // Before anything of it goes: this app may be closed before the other one has heard it.
        let left = Left { known: locked(&other.known).clone(), since: Timestamp::now() };
        self.keep_left(|all| all.push(left.clone()))?;
        if let Some(work) = locked(&other.work).take() {
            work.abort();
        }
        {
            let _one = locked(&self.others.writing);
            locked(&self.others.all).retain(|one| !Arc::ptr_eq(one, other));
            self.keep_others()?;
            self.core.forget_own(&other.last())?;
        }
        let _ = self.others.heard.send(Arc::new(Heard::MacGone { id: other.id() }));
        self.core.end_begun_elsewhere(|chat| other.mark.off(chat).is_ok())?;
        // Mostly it hears it at once, and then it is over on both sides when the person has an answer.
        let _ = timeout(Duration::from_secs(4), tokio::spawn(say_goodbye(Arc::downgrade(self), left))).await;
        Ok(())
    }
}

/// Until it has heard it, or does not know this Mac any more anyway, or was connected once more meanwhile.
async fn say_goodbye(server: Weak<Server>, left: Left) {
    let other = Other::new(left.known.clone());
    for tries in 0.. {
        let Some(at_work) = server.upgrade() else { return };
        if at_work.left().is_ok_and(|all| !all.contains(&left)) {
            return;
        }
        if other.leave(&at_work).await || Timestamp::now().duration_since(left.since) > WAITS_FOR_THEM {
            if let Err(problem) = at_work.keep_left(|all| all.retain(|one| *one != left)) {
                note!("a goodbye was not forgotten: {problem:#}");
            }
            return;
        }
        drop(at_work);
        tokio::time::sleep(Duration::from_secs(OF_A_GOODBYE[tries.min(OF_A_GOODBYE.len() - 1)])).await;
    }
}

impl Server {
    /// Somebody has seen a chat up to this event, wherever it lives. Another Mac hears of it a moment later.
    pub fn saw(self: &Arc<Self>, chat: String, seq: i64) -> Result<()> {
        let Some((mac, _)) = marks::split(&chat) else { return self.core.saw(&chat, seq) };
        let (server, other) = (self.clone(), self.other(mac)?);
        tokio::spawn(async move {
            let Err(why) = other.was_seen(&server, &chat, seq).await else { return };
            if let Some(no) = why.downcast_ref::<Refusal>() {
                note!("a chat of another Mac was not taken for read: {}", no.without_words());
            }
        });
        Ok(())
    }
}

/// Whether this is about a chat of another Mac.
pub fn is_there(id: &str) -> bool {
    marks::split(id).is_some()
}

/// What the person does with a notice of a chat over there, or with what the companion says of it, without opening that chat.
impl Server {
    fn whose(&self, id: &str) -> Result<Arc<Other>> {
        self.other(marks::split(id).map_or("", |(mac, _)| mac))
    }

    pub async fn answer_there(&self, ask: &str, yes: bool) -> Result<()> {
        let other = self.whose(ask)?;
        let (path, said) = (format!("/api/asks/{}", other.mark.off(ask)?), json!({ "allow": yes, "answers": {} }));
        let done = other.ask::<Value>(self, Method::POST, &path, &said).await;
        done.map(drop).map_err(|why| anyhow!(in_words(&other, &why)))
    }

    /// To whoever was spoken to last, as `say_again` in the core.
    pub async fn say_there(&self, chat: &str, text: &str) -> Result<()> {
        let other = self.whose(chat)?;
        self.say_again_there(&other, chat, text).await.map_err(|why| anyhow!(in_words(&other, &why)))
    }

    async fn say_again_there(&self, other: &Other, chat: &str, text: &str) -> Result<()> {
        let path = format!("/api/chats/{}", other.mark.off(chat)?);
        let recent = format!("{path}/events?limit=200");
        let Events { events, .. } = other.ask(self, Method::GET, &recent, &Value::Null).await?;
        let last = events.into_iter().rev().find_map(|event| match event.body {
            Body::User { to, .. } => Some(to),
            _ => None,
        });
        let known = locked(&other.picture).chats.iter().find(|one| one.id == chat).map(|chat| chat.members.clone());
        let all: Vec<String> =
            known.into_iter().flatten().map(|member| other.mark.off(&member.id)).collect::<Result<_>>()?;
        let heard: Vec<_> = all.iter().filter(|id| last.as_ref().is_some_and(|last| last.contains(id))).collect();
        let to = if heard.is_empty() { json!(all) } else { json!(heard) };
        let said = json!({ "key": secret(), "text": text, "to": to });
        other.ask::<Value>(self, Method::POST, &format!("{path}/messages"), &said).await.map(drop)
    }
}

/// For as long as the app runs and the person wants it.
async fn follow(server: Weak<Server>, other: Arc<Other>) {
    let mut failures = 0;
    loop {
        let Some(at_work) = server.upgrade() else { return };
        let before = locked(&other.picture).meetings;
        let why = tokio::select! {
            why = listen(&at_work, &other) => why,
            () = woken(SystemTime::now) => Err(anyhow!("this Mac has slept")),
        };
        // The other lines have most likely gone the same way, and would only keep the next question waiting.
        locked(&other.ways).clear();
        let is_because = |of: fn(&anyhow::Error) -> bool| why.as_ref().is_err_and(of);
        let (is_strange, opened) = (is_because(|why| why.is::<Stranger>()), is_because(|why| why.is::<Opened>()));
        let has_met = locked(&other.picture).meetings != before;
        if has_met {
            failures = 0;
        }
        let is_news = {
            let mut picture = locked(&other.picture);
            let how = match &picture.how {
                _ if is_strange => How::Strange,
                // An app that is closed and opened again, or a net that has blinked, is no news for anybody.
                How::Here if failures < 2 && !opened => How::Here,
                _ => How::Away { since: picture.seen.map(|at| at.to_string()), opened },
            };
            let is_news = picture.how != how;
            if is_news {
                picture.how = how;
                if is_strange { picture.is_taken_back() } else { picture.falls_quiet() }
            }
            is_news
        };
        if is_news {
            at_work.tell_of(&other);
        }
        if has_met || (is_news && is_strange) {
            at_work.write_down(&other, is_strange);
        }
        drop(at_work);
        let pause = Duration::from_secs(PAUSES[failures.min(PAUSES.len() - 1)]);
        failures += 1;
        tokio::select! {
            () = tokio::time::sleep(match other.is_far() {
                // To look at a port of this very Mac costs nothing, and a no from there may come from a program that only sits at it.
                false => pause.min(NEXT_DOOR),
                true if is_strange => STRANGE,
                true => pause,
            }) => {}
            () = other.wanted.notified() => {}
            () = woken(SystemTime::now) => failures = 0,
        }
    }
}

/// Ends when this Mac has slept and is awake again: the clock on the wall has gone on meanwhile, and ours has not. A line to another Mac
/// does not live that long, and nobody would notice for a while.
async fn woken(clock: impl Fn() -> SystemTime) {
    loop {
        let (on_the_wall, ours) = (clock(), Instant::now());
        tokio::time::sleep(LOOKS_AT_THE_CLOCK).await;
        let passed = clock().duration_since(on_the_wall).unwrap_or_default();
        if passed.saturating_sub(ours.elapsed()) > LOOKS_AT_THE_CLOCK {
            return;
        }
    }
}

/// One connection, until it ends.
async fn listen(server: &Arc<Server>, other: &Arc<Other>) -> Result<()> {
    let mut way = other.come_in(server).await?;
    let last = locked(&other.picture).last;
    let path = last.map_or_else(|| "/api/mac/stream".to_owned(), |last| format!("/api/mac/stream?after={last}"));
    let answer = way.send(&Question::in_words(Method::GET, &path, &Value::Null)?, None).await?;
    ensure!(answer.status().is_success(), "it does not tell us anything");
    let mut lines = Lines { body: answer.into_body(), held: Vec::new(), looked: 0 };
    let (mut pace, mut written) = (Pace(Instant::now()), None::<Instant>);
    while let Some(data) = lines.next().await? {
        locked(&other.picture).seen = Some(Timestamp::now());
        // "-" says only that the line is not dead.
        let Some(told) = serde_json::from_slice::<Told>(&data).ok().and_then(|told| other.mark.told(told)) else {
            continue;
        };
        let is_whole = matches!(told, Told::Whole { .. });
        let is_listed = is_whole || matches!(told, Told::Chat { .. } | Told::ChatGone { .. });
        let heard = {
            let mut picture = locked(&other.picture);
            if is_whole {
                (picture.how, picture.meetings) = (How::Here, picture.meetings + 1);
            }
            picture.hear(told, data.len())
        };
        if is_whole {
            server.tell_of(other);
        } else if let Some(push) = heard {
            let _ = server.others.heard.send(Arc::new(Heard::There { mac: other.id(), push: Box::new(push) }));
        }
        if is_listed && written.is_none_or(|at| at.elapsed() > WRITES) {
            server.write_down(other, false);
            written = Some(Instant::now());
        }
        pace.after(data.len()).await;
    }
    Ok(())
}

/// One that talks without end does not keep this Mac busy: what comes too fast has to wait, and the line over there fills up.
struct Pace(Instant);

impl Pace {
    /// So many words, or so many bytes, a second. Ten agents who write at the same time need half of that.
    const WORDS: f64 = 400.0;
    const BYTES: f64 = 4.0 * 1024.0 * 1024.0;
    /// What comes at the beginning, all at once, may be so much ahead.
    const AHEAD: Duration = Duration::from_secs(5);

    async fn after(&mut self, bytes: usize) {
        let takes = 1.0 / Self::WORDS + bytes as f64 / Self::BYTES;
        self.0 = self.0.max(Instant::now()) + Duration::from_secs_f64(takes);
        if let Some(until) = self.0.checked_sub(Self::AHEAD) {
            tokio::time::sleep_until(until).await;
        }
    }
}

/// Everything that happens in the chats that stand here, those of this Mac and those of the others, for whoever tells the person
/// about it (`news.rs`). What comes from another one has the name of its Mac behind the title.
pub struct Everything {
    server: Weak<Server>,
    ours: broadcast::Receiver<Arc<Push>>,
    others: broadcast::Receiver<Arc<Heard>>,
    waiting: VecDeque<Push>,
    known: HashMap<String, Neighbour>,
    /// The last event of this Mac that was handed on.
    last: i64,
    /// Chats of this Mac of which there is still something to tell: somebody works there, or the person has not seen what has come of it.
    open: HashSet<String>,
}

/// Another Mac, as far as notices need it.
#[derive(Default)]
struct Neighbour {
    name: String,
    /// The chats that were told of.
    chats: HashSet<String>,
    /// When it has last had news.
    lately: VecDeque<Instant>,
}

impl Neighbour {
    /// Nobody reads more than that, and one that is broken or was taken over would ring the phone without end.
    const MOST_IN_A_MINUTE: usize = 20;

    fn has_news(&mut self, now: Instant) -> bool {
        self.lately.retain(|at| now.duration_since(*at) < Duration::from_secs(60));
        let is_heard = self.lately.len() < Self::MOST_IN_A_MINUTE;
        if is_heard {
            self.lately.push_back(now);
        }
        is_heard
    }
}

/// A notice has one line, and which Mac asks must not fall off its end behind a long title.
fn titled(title: &str, mac: &str) -> String {
    const ROOM: usize = 36;
    if title.chars().count() <= ROOM {
        return format!("{title}, {mac}");
    }
    let cut: String = title.chars().take(ROOM - 1).collect();
    format!("{}…, {mac}", cut.trim_end())
}

impl Everything {
    /// The same as from the core itself (`subscribe`), and nothing is missed, however much happens at once: of a notice that was not told
    /// nobody would ever know. There is only one mistake, that the core is gone.
    pub async fn recv(&mut self) -> Result<Arc<Push>, broadcast::error::RecvError> {
        use broadcast::error::RecvError::{Closed, Lagged};
        loop {
            if let Some(push) = self.waiting.pop_front() {
                self.has_heard(&push);
                return Ok(Arc::new(push));
            }
            tokio::select! {
                push = self.ours.recv() => match push {
                    Ok(push) => {
                        self.has_heard(&push);
                        return Ok(push);
                    }
                    Err(Lagged(_)) => self.catch_up().map_err(|_| Closed)?,
                    Err(Closed) => return Err(Closed),
                },
                heard = self.others.recv() => match heard {
                    Ok(heard) => self.take(&heard),
                    Err(Lagged(_)) => {
                        let server = self.server.upgrade().ok_or(Closed)?;
                        server.others().iter().for_each(|heard| self.take(heard));
                    }
                    Err(Closed) => return Err(Closed),
                },
            }
        }
    }

    fn has_heard(&mut self, push: &Push) {
        match push {
            Push::Event { event } if !is_there(&event.chat_id) => self.last = self.last.max(event.seq),
            Push::Chat { chat } if !is_there(&chat.id) => self.note(chat),
            Push::ChatGone { id } => _ = self.open.remove(id),
            _ => {}
        }
    }

    fn note(&mut self, chat: &Chat) {
        if chat.unread || chat.members.iter().any(|member| member.state != MemberState::Idle || member.queued > 0) {
            self.open.insert(chat.id.clone());
        } else {
            self.open.remove(&chat.id);
        }
    }

    /// As a page does it that comes back: how everything is now, then every event since the last one, and then the chats that they were in. Only
    /// with these the end of an answer becomes news (`news.rs`).
    fn catch_up(&mut self) -> Result<()> {
        let server = self.server.upgrade().context("the service is gone")?;
        let (first, ours) = server.core.subscribe_again(self.last)?;
        self.ours = ours;
        let mut touched = std::mem::take(&mut self.open);
        let (mut chats, mut settings, mut answered) = (Vec::new(), None, HashSet::new());
        for push in &first {
            match push {
                Push::Snapshot { state, .. } => {
                    chats.clone_from(&state.chats);
                    settings = Some(Push::Settings { settings: state.settings.clone(), language: state.language });
                }
                Push::Event { event } => {
                    touched.insert(event.chat_id.clone());
                    if let Body::AskDone { id, .. } = &event.body {
                        answered.insert(id.clone());
                    }
                }
                _ => {}
            }
        }
        // Whoever has got an answer meanwhile does not ask any more.
        let is_past = |body: &Body| matches!(body, Body::Ask { id, .. } if answered.contains(id));
        let is_news = |push: &Push| !matches!(push, Push::Event { event } if is_past(&event.body));
        self.waiting.extend(first.into_iter().filter(is_news));
        chats.iter().for_each(|chat| self.note(chat));
        for id in touched {
            let now = chats.iter().find(|chat| chat.id == id).cloned();
            self.waiting.push_back(now.map_or(Push::ChatGone { id }, |chat| Push::Chat { chat }));
        }
        // How everything is here says nothing of the other Macs.
        server.others().iter().for_each(|heard| self.take(heard));
        // The app takes its look and its language out of these alone.
        self.waiting.extend(settings);
        Ok(())
    }

    fn take(&mut self, heard: &Heard) {
        let mut tell = |push: Push| self.waiting.push_back(push);
        let named = |chat: &Chat, name: &str| Chat { title: titled(&chat.title, name), ..chat.clone() };
        match heard {
            Heard::Mac { mac } => {
                let now: HashSet<String> = mac.chats.iter().map(|chat| chat.id.clone()).collect();
                let known = self.known.entry(mac.id.clone()).or_default();
                known.name.clone_from(&mac.name);
                let before = std::mem::replace(&mut known.chats, now);
                before.difference(&known.chats).for_each(|id| tell(Push::ChatGone { id: id.clone() }));
                mac.chats.iter().for_each(|chat| tell(Push::Chat { chat: named(chat, &mac.name) }));
            }
            Heard::MacGone { id } => {
                let gone = self.known.remove(id).unwrap_or_default();
                gone.chats.into_iter().for_each(|id| tell(Push::ChatGone { id }));
            }
            Heard::There { mac, push } => {
                let Some(known) = self.known.get_mut(mac) else { return };
                match &**push {
                    Told::Chat { chat } => {
                        known.chats.insert(chat.id.clone());
                        tell(Push::Chat { chat: named(chat, &known.name) });
                    }
                    Told::ChatGone { id } => {
                        known.chats.remove(id);
                        tell(Push::ChatGone { id: id.clone() });
                    }
                    Told::Event { event } => {
                        let is_news = matches!(event.body, Body::Ask { .. } | Body::Turn { .. });
                        if !is_news || known.has_news(Instant::now()) {
                            tell(Push::Event { event: event.clone() });
                        }
                    }
                    _ => {}
                }
            }
        }
    }
}

impl Server {
    /// First how everything is, and then what happens.
    pub fn everything(self: &Arc<Self>) -> Result<(Vec<Push>, Everything)> {
        let (mut first, ours) = self.core.subscribe(None)?;
        let (waiting, known, open) = Default::default();
        let (server, others) = (Arc::downgrade(self), self.hear_others());
        let mut all = Everything { server, ours, others, waiting, known, last: 0, open };
        if let Some(Push::Snapshot { state, last_seq, .. }) = first.first() {
            all.last = *last_seq;
            state.chats.iter().for_each(|chat| all.note(chat));
        }
        self.others().iter().for_each(|heard| all.take(heard));
        first.extend(all.waiting.drain(..));
        Ok((first, all))
    }
}

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/macs", post(add))
        // Only how it is called here.
        .route("/macs/{id}", patch(rename).delete(forget))
}

type Shared = State<Arc<Server>>;

#[derive(Deserialize)]
struct Add {
    link: String,
}

async fn add(State(server): Shared, Json(new): Json<Add>) -> Result<Json<Shown>, Refused> {
    Ok(Json(server.add_other(&new.link).await?.shown()))
}

#[derive(Deserialize)]
struct Rename {
    name: String,
}

async fn rename(
    State(server): Shared,
    Path(id): Path<String>,
    Json(new): Json<Rename>,
) -> Result<Json<Shown>, Refused> {
    let name: String = new.name.trim().chars().take(60).collect();
    if name.is_empty() {
        return Err(anyhow!(word!("Назови его как-нибудь", "Give it a name")).into());
    }
    let other = server.other(&id)?;
    locked(&other.known).name = name;
    server.keep_others()?;
    server.tell_of(&other);
    Ok(Json(other.shown()))
}

async fn forget(State(server): Shared, Path(id): Path<String>) -> Result<Json<Value>, Refused> {
    let other = server.other(&id)?;
    server.forget_other(&other).await?;
    Ok(Json(json!({})))
}

/// Before the requests of this Mac: what is about something on another one goes there. Whatever is not named here stays there.
pub async fn pass_on(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Response {
    let path = request.uri().path().trim_start_matches("/api").trim_start_matches('/').to_owned();
    let parts: Vec<String> = path.split('/').map(|part| way::decoded(part).unwrap_or_default()).collect();
    let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
    let Some((mac, _)) = parts.iter().find_map(|part| marks::split(part)) else {
        // A mark with something strange behind it leads nowhere, and is no name of ours either.
        let is_strange = parts.iter().any(|part| marks::has_one(part));
        return if is_strange { nothing_here().await } else { next.run(request).await };
    };
    // One Mac is not a way to a third one: whoever comes in here speaks for itself.
    if visitor.is_a_mac {
        return mac::not_from_there();
    }
    let other = match server.other(mac) {
        Ok(other) => other,
        Err(why) => return Refused::from(why).into_response(),
    };
    if locked(&other.picture).how != How::Here {
        other.wanted.notify_one();
    }
    let query = request.uri().query().map(str::to_owned);
    let (method, headers) = (request.method().clone(), request.headers().clone());
    let body = match axum::body::to_bytes(request.into_body(), LARGEST_WORDS).await {
        Ok(body) => body,
        Err(why) => return Refused::from(why).into_response(),
    };
    let asked = Asked { method: &method, parts: &parts, query: query.as_deref(), headers: &headers, body: &body };
    match hand_over(&server, &other, &visitor, asked).await {
        Ok(answer) => answer,
        Err(why) => no(&other, why, parts.contains(&"papers")),
    }
}

/// A no from there is said as it was said, with the name of the Mac. One that does not answer is away.
fn in_words(other: &Other, why: &anyhow::Error) -> String {
    let name = other.name();
    if why.is::<Away>() {
        return say!(
            "{name} сейчас не отвечает: спит или без сети",
            "{name} does not answer now: it sleeps or is offline"
        );
    }
    why.downcast_ref::<Refusal>().map_or_else(|| format!("{why:#}"), |no| format!("{name}: {no}"))
}

fn no(other: &Other, why: anyhow::Error, is_about_files: bool) -> Response {
    let words = in_words(other, &why);
    if why.is::<Away>() || why.is::<Opened>() {
        return refuse(StatusCode::SERVICE_UNAVAILABLE, "away", &words);
    }
    match why.downcast_ref::<Refusal>() {
        // Of a file the page says itself why it is not shown.
        Some(no) if is_about_files => refuse(StatusCode::UNPROCESSABLE_ENTITY, &no.code, &no.to_string()),
        Some(_) => refuse(StatusCode::UNPROCESSABLE_ENTITY, "refused_there", &words),
        None => Refused::from(why).into_response(),
    }
}

#[derive(Deserialize)]
struct Events {
    #[serde(deserialize_with = "mac::readable")]
    events: Vec<ChatEvent>,
    more: bool,
    /// Missing from a Mac whose Gorynych is older and gives only the end of a chat.
    later: Option<bool>,
}

/// What a page wants there.
struct Asked<'a> {
    method: &'a Method,
    parts: &'a [&'a str],
    query: Option<&'a str>,
    headers: &'a HeaderMap,
    body: &'a Bytes,
}

async fn hand_over(
    server: &Arc<Server>,
    other: &Arc<Other>,
    visitor: &Visitor,
    Asked { method, parts, query, headers, body }: Asked<'_>,
) -> Result<Response> {
    let said = || -> Result<Value> { Ok(if body.is_empty() { Value::Null } else { serde_json::from_slice(body)? }) };
    let off = |id: &str| other.mark.off(id);
    // The answer to most requests is the chat as it is then.
    let a_chat = async |method: Method, path: String, said: Value| -> Result<Response> {
        let chat: Chat = other.ask(server, method, &path, &said).await?;
        Ok(Json(other.mark.chat(chat).context("a chat without a name")?).into_response())
    };
    let nothing = async |path: String, said: Value| -> Result<Response> {
        let _: Value = other.ask(server, Method::POST, &path, &said).await?;
        Ok(Json(json!({})).into_response())
    };
    match (method, parts) {
        (&Method::GET, ["chats", chat, "events"]) => {
            let limit = number(query, "limit").unwrap_or(100).clamp(1, 500);
            let from = ["before", "around", "after"].iter().find_map(|name| Some((name, number(query, name)?)));
            let path = format!("/api/chats/{}/events?limit={limit}", off(chat)?);
            let path = from.map_or(path.clone(), |(name, seq)| format!("{path}&{name}={seq}"));
            match other.ask::<Events>(server, Method::GET, &path, &Value::Null).await {
                Ok(Events { events, more, later }) => {
                    let events: Vec<_> = events.into_iter().filter_map(|event| other.mark.event(event)).collect();
                    if from.is_none() {
                        locked(&other.picture).keep(chat, &events);
                    }
                    Ok(Json(Passage { events, more, later }).into_response())
                }
                // What was read last can still be read while it sleeps.
                Err(why) if from.is_none() && why.is::<Away>() => {
                    let picture = locked(&other.picture);
                    let read = picture.read.iter().find(|read| read.chat == **chat).ok_or(why)?;
                    Ok(Json(json!({ "events": read.events, "more": false })).into_response())
                }
                Err(why) => Err(why),
            }
        }
        (&Method::POST, ["chats", chat, "messages"]) => {
            let mut said = said()?;
            take_marks(&mut said["to"], other)?;
            // They lie here until the message goes, and that Mac needs them for its agents.
            for id in said["files"].as_array_mut().into_iter().flatten() {
                *id = json!(other.give_file(server, id.as_str().unwrap_or_default()).await?);
            }
            without_nothing(&mut said);
            let begun = said.as_object_mut().and_then(|said| said.remove("begun"));
            let answer: Value =
                other.ask(server, Method::POST, &format!("/api/chats/{}/messages", off(chat)?), &said).await?;
            // It has waited here until now, as a draft or because it did not arrive the first time, so here it is over.
            for name in [begun.as_ref(), said.get("key")].into_iter().flatten().filter_map(Value::as_str) {
                server.core.end_begun(name)?;
            }
            Ok(Json(match (answer["seq"].as_i64(), answer["waits"].as_str()) {
                (Some(seq), _) => json!({ "seq": seq }),
                (None, Some(waits)) => {
                    let chat = serde_json::from_value(answer["chat"].clone())?;
                    let chat = other.mark.chat(chat).context("a chat without a name")?;
                    // Under this name it stands in the line of that chat, unless its turn has come already.
                    let waits = other.mark.on(waits).context("a message that waits nowhere")?;
                    json!({ "waits": waits, "chat": chat })
                }
                _ => bail!("a message that is neither here nor there"),
            })
            .into_response())
        }
        (&Method::POST, ["chats", chat, "look"]) => {
            // A page knows the numbers of that Mac only from what it has read of this chat. Without one it means all there is.
            let last = locked(&other.picture).last.unwrap_or_default();
            let seq = said()?["seq"].as_i64().map_or(last, |seq| seq.min(last));
            if visitor.is_on_this_mac() {
                server.lies_open((*chat).to_owned(), seq)?;
            } else {
                other.was_seen(server, chat, seq).await?;
            }
            Ok(Json(json!({})).into_response())
        }
        (&Method::POST, ["chats", chat, "line"]) => {
            a_chat(Method::POST, format!("/api/chats/{}/line", off(chat)?), said()?).await
        }
        (&Method::PATCH, ["line", id]) => {
            let mut said = said()?;
            take_marks(&mut said["to"], other)?;
            if let Some(before) = said["before"].as_str().filter(|before| !before.is_empty()) {
                said["before"] = json!(off(before)?);
            }
            without_nothing(&mut said);
            a_chat(Method::PATCH, format!("/api/line/{}", off(id)?), said).await
        }
        (&Method::DELETE, ["line", id]) => a_chat(Method::DELETE, format!("/api/line/{}", off(id)?), Value::Null).await,
        (&Method::POST, ["line", id, what @ ("first" | "now")]) => {
            a_chat(Method::POST, format!("/api/line/{}/{what}", off(id)?), json!({})).await
        }
        (&Method::POST, ["members", id, what @ ("stop" | "again")]) => {
            nothing(format!("/api/members/{}/{what}", off(id)?), json!({})).await
        }
        (&Method::POST, ["asks", id]) => nothing(format!("/api/asks/{}", off(id)?), said()?).await,
        (&Method::POST, ["chats", chat, "papers"]) => {
            let mut told: Value =
                other.ask(server, Method::POST, &format!("/api/chats/{}/papers", off(chat)?), &said()?).await?;
            other.mark.makers(&mut told);
            Ok(Json(told).into_response())
        }
        (&Method::GET, ["chats", chat, "papers", what @ ..])
            if matches!(what, [] | ["look" | "text" | "table" | "inside"]) =>
        {
            let path = with_query(&[&["chats", &off(chat)?, "papers"], what].concat(), query);
            let mut told: Value = other.ask(server, Method::GET, &path, &Value::Null).await?;
            other.mark.makers(&mut told);
            Ok(Json(told).into_response())
        }
        (&Method::GET, ["chats", chat, "papers", what @ ("page" | "file" | "locked")]) => {
            let path = with_query(&["chats", &off(chat)?, "papers", what], query);
            other.paper(server, &path, what, headers.get(header::RANGE)).await
        }
        (&Method::GET, ["files", id]) => {
            let is_small = query.is_some_and(|query| query.split('&').any(|part| part == "small=true"));
            other.file(server, &off(id)?, is_small).await
        }
        // Whoever looks for more of it than its words gets nothing, and the page shows none.
        (&Method::GET, ["chats", _, "replies"]) => Ok(Json(json!([])).into_response()),
        _ => {
            let name = other.name();
            let words = say!("Это можно сделать только на самом {name}", "This can only be done on {name} itself");
            Ok(refuse(StatusCode::FORBIDDEN, "stays_there", &words))
        }
    }
}

/// What a page of ours has asked for goes on as it is: which file, which page of it, how wide.
fn with_query(parts: &[&str], query: Option<&str>) -> String {
    let path = format!("/api/{}", parts.join("/"));
    query.map_or(path.clone(), |query| format!("{path}?{query}"))
}

fn number(query: Option<&str>, name: &str) -> Option<i64> {
    query?.split('&').find_map(|part| part.strip_prefix(name)?.strip_prefix('='))?.parse().ok()
}

/// Names in a list lose their mark. All of them have to be of this very Mac.
fn take_marks(ids: &mut Value, other: &Other) -> Result<()> {
    for id in ids.as_array_mut().into_iter().flatten() {
        *id = json!(other.mark.off(id.as_str().unwrap_or_default())?);
    }
    Ok(())
}

/// To look at a field that is missing makes it `null`, and that means something else.
fn without_nothing(said: &mut Value) {
    if let Some(said) = said.as_object_mut() {
        said.retain(|_, value| !value.is_null());
    }
}

#[cfg(test)]
mod tests {
    use gorynych_core::model::Member;

    use super::*;

    fn chat(id: &str) -> Chat {
        let member = json!({ "id": "a", "chatId": id, "accountId": "claude", "provider": "claude", "accountName": "", "mode": "auto",
            "state": "idle", "queued": 0 });
        let day = "2026-12-24T10:00:00Z";
        let chat = json!({ "id": id, "projectId": "p", "title": id, "createdAt": day, "updatedAt": day, "archived": false,
            "members": [member], "unread": false, "rev": 1 });
        serde_json::from_value(chat).unwrap()
    }

    fn event(seq: i64, text: &str) -> ChatEvent {
        let event = json!({ "seq": seq, "chatId": "c0", "memberId": "a", "at": "", "body": { "kind": "answer", "text": text } });
        serde_json::from_value(event).unwrap()
    }

    /// Two of them that know each other. The one that is called is reached from outside, as its tunnel hands on what comes.
    struct Two {
        here: Arc<Server>,
        there: Arc<Server>,
        known: Known,
        door: std::net::SocketAddr,
        _dirs: [tempfile::TempDir; 2],
    }

    impl Two {
        async fn new() -> Self {
            let dirs = [(); 2].map(|()| tempfile::tempdir().unwrap());
            let [here, there] = [0, 1].map(|n| {
                let core = gorynych_core::Core::open(&gorynych_core::Paths::new(dirs[n].path().join("data"))).unwrap();
                Server::new(core, 8800, Some("https://mac.example"))
            });
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let door = listener.local_addr().unwrap();
            let router = crate::router(there.clone(), crate::Door::Outside);
            tokio::spawn(async move { axum::serve(listener, router).await });
            there.core.add_link("link", crate::guard::seconds() + 60, None).unwrap();
            let key = |server: &Arc<Server>| mac::open_part(&mac::own_key(server).unwrap());
            let device = there.core.connect_mac("link", "Mac", &key(&here)).unwrap().unwrap();
            let address = Address { far: true, host: "mac.example".into(), port: 443 };
            let known = Known { id: "m".into(), name: "Mac".into(), address, device, key: face::encode(&key(&there)) };
            Self { here, there, known, door, _dirs: dirs }
        }

        /// `shown`: which certificate this side has seen on the line. An older one does not say.
        async fn way(&self, shown: Option<&str>) -> Way {
            let line = tokio::net::TcpStream::connect(self.door).await.unwrap();
            Way::over(line, &self.known.address, shown.map(str::to_owned)).await.unwrap()
        }

        async fn meets(&self, shown: Option<&str>) -> Result<(), bool> {
            let met = greet(&self.here, &self.known, &self.known.address, self.way(shown).await).await;
            met.map(drop).map_err(|why| why.is::<Opened>())
        }
    }

    #[tokio::test]
    async fn two_macs_notice_whoever_opens_the_line_between_them() {
        let two = Two::new().await;
        // That Mac is older, or its tunnel has not said anything yet.
        assert_eq!(two.meets(Some("ours")).await, Ok(()));
        two.there.has_a_certificate("ours".into());
        assert_eq!(two.meets(Some("ours")).await, Ok(()));
        assert_eq!(two.meets(None).await, Ok(()), "this one is older");
        assert_eq!(two.meets(Some("theirs")).await, Err(true));
        // A new certificate, while a line is still open under the one before.
        two.there.has_a_certificate("next".into());
        for shown in ["ours", "next"] {
            assert_eq!(two.meets(Some(shown)).await, Ok(()), "{shown}");
        }
        two.there.has_a_certificate("the one after".into());
        assert_eq!(two.meets(Some("ours")).await, Err(true), "it is long over");
    }

    /// With what stands in the next question whoever sits on the line would be let in over there.
    #[tokio::test]
    async fn over_an_opened_line_this_mac_does_not_show_who_it_is() {
        use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
        let mut two = Two::new().await;
        let key = mac::own_key(&two.there).unwrap();
        let greets = async move |Json(Hello { id, nonce: asked }): Json<Hello>| {
            let nonce = mac::with_seals("a question".to_owned(), [&"ours".to_owned()]);
            let words = Words { side: Side::There, at: "mac.example", device: &id, asked: &asked, answered: &nonce };
            let signature = words.sign(&key);
            Json(Answer { nonce, signature })
        };
        // This one lets everybody in, and only counts them.
        let came = Arc::new(AtomicUsize::new(0));
        let count = came.clone();
        let lets_in = async move |Json(_): Json<Enter>| {
            count.fetch_add(1, SeqCst);
            Json(Inside { token: "token".into() })
        };
        let [hello, enter] = ["/api/mac/hello", "/api/mac/enter"];
        let router = Router::new().route(hello, post(greets)).route(enter, post(lets_in));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        two.door = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, router).await });
        assert_eq!((two.meets(Some("theirs")).await, came.load(SeqCst)), (Err(true), 0));
        assert_eq!((two.meets(Some("ours")).await, came.load(SeqCst)), (Ok(()), 1));
    }

    /// The other side looks by itself, so it is enough when one of the two does.
    #[tokio::test]
    async fn the_mac_that_is_called_lets_nobody_in_over_an_opened_line_and_the_link_stays_good() {
        let two = Two::new().await;
        two.there.has_a_certificate("ours".into());
        let mut way = two.way(None).await;
        let asked = mac::with_seals(secret(), [&"theirs".to_owned()]);
        let hello = json!(Hello { id: two.known.device.clone(), nonce: asked.clone() });
        let answer: Answer = way.ask_a_stranger("/api/mac/hello", &hello).await.unwrap();
        let (id, at) = (two.known.device.clone(), two.known.address.as_host());
        let words = Words { side: Side::Here, at: &at, device: &id, asked: &asked, answered: &answer.nonce };
        let signature = words.sign(&mac::own_key(&two.here).unwrap());
        // Nobody on the way can take out what stands behind the nonce.
        let bare = answer.nonce.split('.').next().unwrap();
        let there = face::decode(&two.known.key).unwrap();
        assert!(Words { side: Side::There, ..words }.are_signed(&there, &answer.signature) && bare != answer.nonce);
        assert!(!Words { side: Side::There, answered: bare, ..words }.are_signed(&there, &answer.signature));
        let enter = json!(Enter { id: id.clone(), asked: asked.clone(), nonce: answer.nonce.clone(), signature });
        let refused = way.ask_a_stranger::<Inside>("/api/mac/enter", &enter).await.err().unwrap();
        assert!(stranger(refused).is::<Opened>());

        let code = hash(&secret());
        two.there.core.add_link(&code, crate::guard::seconds() + 60, None).unwrap();
        let meets = |nonce: String| {
            let key = face::encode(&mac::open_part(&mac::own_key(&two.here).unwrap()));
            let proof = mac::prove(Side::Here, &code, &at, &[&nonce, &key, "Mac"]);
            json!(Meet { name: "Mac".into(), key, nonce, proof })
        };
        let refused = way.ask_a_stranger::<Met>("/api/mac/meet", &meets(asked)).await.err().unwrap();
        assert!(stranger(refused).is::<Opened>());
        let nonce = mac::with_seals(secret(), [&"ours".to_owned()]);
        way.ask_a_stranger::<Met>("/api/mac/meet", &meets(nonce)).await.expect("the link was used up");
    }

    #[test]
    fn a_page_that_does_not_know_it_yet_takes_an_opened_line_for_a_mac_that_sleeps() {
        assert_eq!(json!(How::Away { since: None, opened: true }), json!({ "state": "away", "opened": true }));
        assert_eq!(json!(How::Away { since: None, opened: false }), json!({ "state": "away" }));
    }

    #[tokio::test(start_paused = true)]
    async fn one_that_talks_without_end_has_to_wait_and_an_honest_one_does_not() {
        let mut pace = Pace(Instant::now());
        let begun = Instant::now();
        // Everything about itself, and all that was missed.
        pace.after(8 * 1024 * 1024).await;
        for _ in 0..500 {
            pace.after(300).await;
        }
        assert_eq!(begun.elapsed(), Duration::ZERO);
        for _ in 0..40_000 {
            pace.after(300).await;
        }
        assert!(begun.elapsed() > Duration::from_secs(90), "{:?}", begun.elapsed());
    }

    #[test]
    fn a_long_title_leaves_room_for_the_name_of_the_mac_that_asks() {
        assert_eq!(titled("Корзина теряет товары", "Mac mini"), "Корзина теряет товары, Mac mini");
        let long = titled("Почему корзина теряет товары после обновления страницы у гостя", "Mac mini");
        assert_eq!(long, "Почему корзина теряет товары после…, Mac mini");
    }

    #[tokio::test(start_paused = true)]
    async fn a_mac_that_has_slept_notices_it_and_one_that_was_awake_does_not() {
        let begun = Instant::now();
        let clock = move |slept: Duration| SystemTime::UNIX_EPOCH + begun.elapsed() + slept;
        let day = Duration::from_secs(24 * 60 * 60);
        assert!(timeout(day, woken(|| clock(Duration::ZERO))).await.is_err());
        let falls_asleep = Instant::now() + Duration::from_secs(100);
        let hour = Duration::from_secs(60 * 60);
        let sleeps = woken(|| clock(if Instant::now() > falls_asleep { hour } else { Duration::ZERO }));
        timeout(day, sleeps).await.expect("nobody has noticed it");
        let after = falls_asleep.elapsed();
        assert!(after <= LOOKS_AT_THE_CLOCK && !after.is_zero(), "{after:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn one_mac_rings_no_more_than_twenty_times_a_minute() {
        let mut mac = Neighbour::default();
        let heard = |mac: &mut Neighbour| (0..100).filter(|_| mac.has_news(Instant::now())).count();
        assert_eq!((heard(&mut mac), heard(&mut mac)), (20, 0));
        tokio::time::advance(Duration::from_secs(61)).await;
        assert_eq!(heard(&mut mac), 20);
    }

    #[test]
    fn a_line_is_only_taken_again_while_the_mac_at_its_end_speaks() {
        let address = Address { far: true, host: "gorynych.tail1.ts.net".into(), port: 443 };
        let [id, name, device, key] = ["m", "Mac mini", "d", ""].map(str::to_owned);
        let other = Other::new(Known { id, name, address, device, key });
        assert!(!other.speaks());
        for (seconds, speaks) in [(0, true), (16, true), (30, false), (3600, false)] {
            locked(&other.picture).seen = Some(Timestamp::now() - SignedDuration::from_secs(seconds));
            assert_eq!(other.speaks(), speaks, "{seconds}");
        }
    }

    #[test]
    fn what_is_written_down_of_another_mac_are_the_chats_that_were_touched_last_and_nothing_that_was_said() {
        let mut picture = Picture { seen: Some(Timestamp::UNIX_EPOCH), ..Picture::default() };
        for n in 0..WRITTEN_CHATS + 20 {
            let touched =
                Chat { updated_at: format!("2026-12-24T10:{:02}:{:02}Z", n / 60, n % 60), ..chat(&format!("c{n}")) };
            picture.hear(Told::Chat { chat: Box::new(touched) }, 300);
        }
        let works = Chat { rev: 2, ..chat("c319") };
        let works = Chat { members: vec![Member { state: MemberState::Working, ..works.members[0].clone() }], ..works };
        picture.hear(Told::Chat { chat: Box::new(Chat { updated_at: "2026-12-24T11:00:00Z".into(), ..works }) }, 300);
        picture.keep("c319", &[event(1, "a word that was said")]);
        let last = serde_json::to_string(&picture.to_write_down()).unwrap();
        assert!(!last.contains("a word that was said"));

        let mut again = Picture::default();
        again.remember(serde_json::from_str(&last).unwrap());
        let all: Vec<&str> = again.chats.iter().map(|chat| chat.id.as_str()).collect();
        assert_eq!((all.len(), all[0], all[1], all[299]), (WRITTEN_CHATS, "c319", "c318", "c20"));
        assert_eq!((again.seen, again.chats[0].members[0].state), (picture.seen, MemberState::Idle));
    }

    #[test]
    fn what_was_read_is_asked_for_again_when_somebody_has_gone_back_in_that_chat() {
        let mut picture = Picture::default();
        let hears = |picture: &mut Picture, turned: i64, rev: u64| {
            picture.hear(Told::Chat { chat: Box::new(Chat { turned, rev, ..chat("c0") }) }, 300);
        };
        hears(&mut picture, 0, 1);
        picture.keep("c0", &[event(1, "x")]);
        hears(&mut picture, 0, 2);
        assert_eq!(picture.read.len(), 1);
        hears(&mut picture, 7, 3);
        assert!(picture.read.is_empty());
    }

    #[test]
    fn whatever_another_mac_says_what_is_held_of_it_has_an_end() {
        let mut picture = Picture::default();
        for n in 0..2 * marks::MOST_CHATS {
            picture.hear(Told::Chat { chat: Box::new(chat(&format!("c{n}"))) }, 300);
        }
        assert_eq!(picture.chats.len(), marks::MOST_CHATS);
        let live = |chat: &str, member: &str| Told::Live {
            chat_id: chat.into(),
            member_id: member.into(),
            block: 0,
            at: 0,
            text: "x".into(),
        };
        assert!(picture.hear(live("c0", "b"), 90).is_none() && picture.hear(live("c1", "a"), 90).is_some());
        assert_eq!(picture.live.len(), 1, "of those who are in no chat nothing is held");

        // One that writes a block without an end, and one that lets messages wait in every chat.
        let piece = "x".repeat(LARGEST_NEWS - 1000);
        for n in 0..40 {
            let at = picture.live.values().next().unwrap().text.len();
            let more = Told::Live { chat_id: "c1".into(), member_id: "a".into(), block: 0, at, text: piece.clone() };
            picture.hear(more, piece.len());
            let line = vec![serde_json::from_value(json!({ "id": "w", "text": piece, "to": [], "at": "" })).unwrap()];
            picture.hear(Told::Chat { chat: Box::new(Chat { line, rev: 2, ..chat(&format!("c{n}")) }) }, piece.len());
        }
        let written: usize = picture.live.values().map(|live| live.text.len()).sum();
        let waits: usize = picture.chats.iter().map(words_in_line).sum();
        assert!((1..=HELD_WORDS).contains(&written) && (1..=HELD_WORDS).contains(&waits), "{written} {waits}");

        let says = |picture: &mut Picture, seq: i64, text: &str, bytes: usize| {
            picture.hear(Told::Event { event: event(seq, text) }, bytes).is_some()
        };
        assert!(!says(&mut picture, 1, "x", LARGEST_NEWS + 1));
        // However many short ones there were, the last of them can be read.
        picture.keep("c0", &[event(1, "x")]);
        for seq in 2..=1000 {
            assert!(says(&mut picture, seq, "x", HELD_BYTES / 50));
        }
        assert_eq!((picture.read[0].events.len(), picture.read[0].events[0].seq), (HELD_EVENTS, 801));
        let long = "x".repeat(LARGEST_NEWS - 1000);
        (1001..=1003).for_each(|seq| assert!(says(&mut picture, seq, &long, long.len())));
        assert!(picture.read.is_empty(), "that is asked for again");
    }
}
