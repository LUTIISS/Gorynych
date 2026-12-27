//! Another Gorynych comes in: the one on the Mac at work, or in another account of this Mac. It has no face to show, and does
//! not pretend to one. It has a pair of keys instead. Both sides sign when they meet, so each knows the other again, and a
//! program that waits at our port meanwhile gets nothing. What it may do here is a short list (`MAY`), and nothing on it opens
//! a door: no project, no subscription, no setting, no rule. The way there is in `there.rs`.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use anyhow::{Context as _, Result, anyhow, ensure};
use axum::Json;
use axum::extract::{Extension, State};
use axum::http::{HeaderMap, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use gorynych_core::model::{Chat, ChatEvent, Live, LiveTool, NewMessage, Push};
use gorynych_core::word;
use hmac::{Hmac, Mac};
use p256::ecdsa::signature::{Signer as _, Verifier as _};
use p256::ecdsa::{Signature, SigningKey, VerifyingKey};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use sha2::Sha256;

use crate::api::{Refused, refuse};
use crate::entrance::Came;
use crate::guard::{Visitor, hash, seconds, secret};
use crate::way::decoded;
use crate::{Door, NAME, News, Server, face, push};

/// Our own pair of keys, among what the service keeps for itself. No copy takes it along.
const KEY: &str = "the key of this Mac";
/// Before the key that another one is given when it comes in.
pub const SAYS: &str = "Gorynych ";
/// So long it is good without a word, and at most.
const IDLE: i64 = 60 * 60;
const DAY: i64 = 24 * 60 * 60;
/// So many lines of one Mac are let in at a time. A chat full of pictures needs half of that.
const MOST_AT_ONCE: usize = 32;
/// Whoever guesses gets so many answers in a second and no more.
const FOR_A_STRANGER: Duration = Duration::from_millis(400);

/// What another Mac may ask for, `*` for a name. Whoever adds a line here thinks of a Mac that somebody has taken over.
const MAY: &[(Method, &str)] = &[
    (Method::GET, "/mac/stream"),
    (Method::POST, "/mac/leave"),
    (Method::GET, "/chats/*/events"),
    (Method::POST, "/chats/*/messages"),
    (Method::POST, "/chats/*/look"),
    (Method::POST, "/chats/*/line"),
    (Method::GET, "/chats/*/replies"),
    (Method::GET, "/chats/*/papers"),
    (Method::POST, "/chats/*/papers"),
    (Method::GET, "/chats/*/papers/look"),
    (Method::GET, "/chats/*/papers/page"),
    (Method::GET, "/chats/*/papers/text"),
    (Method::GET, "/chats/*/papers/table"),
    (Method::GET, "/chats/*/papers/inside"),
    (Method::GET, "/chats/*/papers/locked"),
    (Method::GET, "/chats/*/papers/file"),
    (Method::PATCH, "/line/*"),
    (Method::DELETE, "/line/*"),
    (Method::POST, "/line/*/first"),
    (Method::POST, "/line/*/now"),
    (Method::POST, "/members/*/stop"),
    (Method::POST, "/members/*/again"),
    (Method::POST, "/asks/*"),
    (Method::POST, "/files"),
    (Method::GET, "/files/*"),
    (Method::DELETE, "/files/*"),
];

/// How two Macs find out who they are. Anybody may ask for these, and gets nothing without a link or a key.
const TO_COME_IN: [&str; 3] = ["/api/mac/meet", "/api/mac/hello", "/api/mac/enter"];

/// Another account of this Mac may have a Gorynych of its own, which comes to the home door although it is no program of this account
/// (`whose.rs`). It may show who it is, and with the key that it has got for that it is let in like from anywhere else. No cookie counts.
pub fn comes_by_itself(server: &Server, path: &str, headers: &HeaderMap) -> bool {
    TO_COME_IN.contains(&path) || server.guests.who(headers).is_some()
}

/// Whether this Mac tells of the chat that a request is about. One that was put away has gone from the list over there, and whoever still
/// knows its name gets nothing of it.
pub fn is_about_a_told_one(server: &Server, path: &str) -> bool {
    let Some(rest) = path.trim_start_matches("/api").strip_prefix("/chats/") else { return true };
    // As whoever answers will read it: `%63` is a `c` there, and here it would be a chat that nobody knows.
    let Some(id) = rest.split('/').next().and_then(decoded) else { return false };
    server.core.chat(&id).ok().is_none_or(|chat| is_told(&chat))
}

pub fn may(method: &Method, path: &str) -> bool {
    MAY.iter().any(|(one, wanted)| one == method && is_path(wanted, path))
}

/// `wanted` has `*` for a name, and `path` is that of a request.
pub fn is_path(wanted: &str, path: &str) -> bool {
    let path: Vec<&str> = path.trim_start_matches("/api").split('/').collect();
    let wanted: Vec<&str> = wanted.split('/').collect();
    let same = |(wanted, part): (&&str, &&str)| if *wanted == "*" { !part.is_empty() } else { wanted == part };
    wanted.len() == path.len() && wanted.iter().zip(&path).all(same)
}

/// Those that are in at this moment.
#[derive(Default)]
pub struct Guests {
    /// By the hash of what they were given. It is written down nowhere: after a start of the app everybody signs again.
    inside: Mutex<HashMap<String, Guest>>,
}

struct Guest {
    device: String,
    since: i64,
    used: i64,
}

impl Guests {
    fn inside(&self) -> MutexGuard<'_, HashMap<String, Guest>> {
        self.inside.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Who has sent this, if it is one of them.
    pub fn who(&self, headers: &HeaderMap) -> Option<String> {
        let said = headers.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix(SAYS)?;
        let now = seconds();
        let mut inside = self.inside();
        inside.retain(|_, guest| now - guest.since < DAY && now - guest.used < IDLE);
        let guest = inside.get_mut(&hash(said))?;
        guest.used = now;
        Some(guest.device.clone())
    }

    fn let_in(&self, device: &str) -> String {
        let (token, now) = (secret(), seconds());
        let mut inside = self.inside();
        // Whoever comes in again and again without end has only the last of them.
        let mut its: Vec<(i64, String)> = inside
            .iter()
            .filter(|(_, guest)| guest.device == device)
            .map(|(key, guest)| (guest.used, key.clone()))
            .collect();
        its.sort();
        for (_, oldest) in its.iter().take((its.len() + 1).saturating_sub(MOST_AT_ONCE)) {
            inside.remove(oldest);
        }
        inside.insert(hash(&token), Guest { device: device.to_owned(), since: now, used: now });
        token
    }

    pub fn put_out(&self, device: &str) {
        self.inside().retain(|_, guest| guest.device != device);
    }
}

pub fn own_key(server: &Server) -> Result<SigningKey> {
    push::own_key(server, KEY)
}

pub fn open_part(key: &SigningKey) -> Vec<u8> {
    key.verifying_key().to_sec1_point(false).as_bytes().to_vec()
}

#[derive(Clone, Copy, PartialEq)]
pub enum Side {
    /// Where the other one comes in.
    There,
    /// Where it comes from.
    Here,
}

impl Side {
    fn name(self) -> &'static str {
        if self == Self::There { "there" } else { "here" }
    }
}

/// What a side signs when the two meet again. Each part of it is there so that the signature is worth nothing anywhere else.
#[derive(Clone, Copy)]
pub struct Words<'a> {
    /// Without it the words of one could be given back to it as those of the other.
    pub side: Side,
    /// Where the one that is asked is reached, as each of them knows it by itself. Somebody who stands in between and hands
    /// everything on is reached somewhere else.
    pub at: &'a str,
    pub device: &'a str,
    /// What the one that comes in has thought of,
    pub asked: &'a str,
    /// and what the other one has answered.
    pub answered: &'a str,
}

impl Words<'_> {
    fn bytes(&self) -> Vec<u8> {
        let Self { side, at, device, asked, answered } = self;
        format!("gorynych mac\n{}\n{at}\n{device}\n{asked}\n{answered}", side.name()).into_bytes()
    }

    pub fn sign(&self, key: &SigningKey) -> String {
        let signature: Signature = key.sign(&self.bytes());
        face::encode(&signature.to_bytes())
    }

    pub fn are_signed(&self, key: &[u8], signature: &str) -> bool {
        let checked = || -> Result<()> {
            let signature = Signature::from_slice(&face::decode(signature)?)?;
            Ok(VerifyingKey::from_sec1_bytes(key)?.verify(&self.bytes(), &signature)?)
        };
        checked().is_ok()
    }
}

/// How whoever comes through this door calls us. Never taken from the request.
fn called(server: &Server, door: Door) -> Result<String> {
    Ok(match door {
        Door::Home => format!("{NAME}:{}", server.port),
        Door::Outside | Door::Near => server.place_at(door).context("nobody is let in from there")?.host.clone(),
    })
}

/// How the person calls this Mac, in the settings of macOS. Between two accounts of one Mac that says nothing (`far`), and there it
/// is the name of the account.
pub async fn name_of_this_mac(far: bool) -> String {
    let asked = if far {
        ("/usr/sbin/scutil", ["--get", "ComputerName"].as_slice())
    } else {
        ("/usr/bin/id", ["-F"].as_slice())
    };
    let said = tokio::process::Command::new(asked.0).args(asked.1).output().await;
    let said = said.map(|said| String::from_utf8_lossy(&said.stdout).trim().to_owned()).unwrap_or_default();
    if said.is_empty() { "Mac".to_owned() } else { said.chars().take(60).collect() }
}

/// The first time. Both have the code of the link: the Mac that has made it, and the one into which the person has pasted it. It is
/// never said. Each shows that it has it, so whoever waits at that address instead gets nothing of use and is not believed.
#[derive(Serialize, Deserialize)]
pub struct Meet {
    pub name: String,
    pub key: String,
    pub nonce: String,
    pub proof: String,
}

#[derive(Serialize, Deserialize)]
pub struct Met {
    /// How the other one is called here from now on.
    pub id: String,
    pub name: String,
    pub key: String,
    pub proof: String,
}

/// `code` as it is kept, which is its hash. None of the words but the last can have an end of a line in it.
fn sealed(side: Side, code: &str, at: &str, said: &[&str]) -> Hmac<Sha256> {
    let mut seal = <Hmac<Sha256> as Mac>::new_from_slice(code.as_bytes()).expect("any length is a key");
    seal.update(format!("gorynych link\n{}\n{at}\n{}", side.name(), said.join("\n")).as_bytes());
    seal
}

/// Shows that this side has the code. `said` is everything that has to come through as it is.
pub fn prove(side: Side, code: &str, at: &str, said: &[&str]) -> String {
    face::encode(&sealed(side, code, at, said).finalize().into_bytes())
}

pub fn is_proven(side: Side, code: &str, at: &str, said: &[&str], proof: &str) -> bool {
    face::decode(proof).is_ok_and(|proof| sealed(side, code, at, said).verify_slice(&proof).is_ok())
}

pub async fn meet(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    Json(meet): Json<Meet>,
) -> Result<Response, Refused> {
    let Meet { name, key: said_key, nonce, proof } = &meet;
    let key = face::decode(said_key)?;
    VerifyingKey::from_sec1_bytes(&key).context(word!("С этим ключом не войти", "Nobody can come in with that key"))?;
    let ours = face::encode(&open_part(&own_key(&server)?));
    if *said_key == ours {
        return Err(anyhow!(word!("Это ссылка на этот же Горыныч", "This is a link to this very Gorynych")).into());
    }
    let at = called(&server, door)?;
    let open = server.core.open_links()?;
    let meant = open.iter().find(|code| is_proven(Side::Here, code, &at, &[nonce, said_key, name], proof));
    // Before the link is used up: from another network it is still good.
    if meant.is_some() && is_opened(nonce, &server.certificates(door)) {
        return Ok(opened_on_the_way());
    }
    let id = meant.map(|code| server.core.connect_mac(code, name, &key)).transpose()?.flatten();
    let (Some(code), Some(id)) = (meant, id) else {
        tokio::time::sleep(FOR_A_STRANGER).await;
        return Ok(refuse(StatusCode::GONE, "bad_link", crate::guard::old_link()));
    };
    server.somebody_is_in(&Came::Mac, name, &id);
    server.tell(News::Devices);
    let our_name = name_of_this_mac(door.is_far()).await;
    let proof = prove(Side::There, code, &at, &[nonce, &ours, &id, &our_name]);
    Ok(Json(Met { id, name: our_name, key: ours, proof }).into_response())
}

/// Every time after that. First we show who we are, and only then the other one does.
#[derive(Serialize, Deserialize)]
pub struct Hello {
    pub id: String,
    pub nonce: String,
}

#[derive(Serialize, Deserialize)]
pub struct Answer {
    pub nonce: String,
    pub signature: String,
}

#[derive(Serialize, Deserialize)]
pub struct Enter {
    pub id: String,
    /// The one it has asked with, and the one it was answered with.
    pub asked: String,
    pub nonce: String,
    pub signature: String,
}

#[derive(Serialize, Deserialize)]
pub struct Inside {
    pub token: String,
}

/// The code of an answer to whoever is not on the list, or not any more.
pub const NOBODY: &str = "not_connected";

fn nobody() -> Response {
    let words = word!("Этот Mac здесь больше не подключён", "This Mac is not connected here any more");
    refuse(StatusCode::UNAUTHORIZED, NOBODY, words)
}

/// Behind a nonce stands which certificate its side has on this line. A program of an employer or a virus scanner that opens sealed lines
/// shows one of its own, and then the two do not say the same. Both nonces are signed or proven in any case, so nobody on the way can take this
/// out or put in another. One from before 0.15.2 says nothing here, and hands ours on as a part of the nonce.
const SEAL: char = '.';

pub fn with_seals<'a>(nonce: String, certificates: impl IntoIterator<Item = &'a String>) -> String {
    certificates.into_iter().fold(nonce, |said, one| format!("{said}{SEAL}{one}"))
}

/// The nonce itself, and what stands behind it.
fn seals_in(nonce: &str) -> (&str, Vec<&str>) {
    let mut parts = nonce.split(SEAL);
    (parts.next().unwrap_or_default(), parts.collect())
}

/// Whether the other side has another certificate on this line than we have. Where one of the two says nothing, nobody can tell.
pub fn is_opened<'a>(nonce: &str, ours: impl IntoIterator<Item = &'a String>) -> bool {
    let (_, theirs) = seals_in(nonce);
    let mut ours = ours.into_iter().peekable();
    !theirs.is_empty() && ours.peek().is_some() && !ours.any(|one| theirs.contains(&one.as_str()))
}

/// The code of an answer to whoever sees another certificate than ours.
pub const OPENED: &str = "opened_on_the_way";

fn opened_on_the_way() -> Response {
    refuse(StatusCode::CONFLICT, OPENED, opened())
}

pub fn opened() -> &'static str {
    word!(
        "Соединение с этим Mac кто-то вскрывает по дороге. Так делают антивирусы и рабочие компьютеры. Исключи его адрес из проверки или подключись из другой сети",
        "A program on the way opens the sealed line between the two Macs, as virus scanners and company computers do. Exclude the address of that Mac there, or use another network"
    )
}

/// Strangers do not get to see a signature of ours: they could ask for any number of them and learn something from each.
pub async fn hello(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    Json(Hello { id, nonce: asked }): Json<Hello>,
) -> Result<Response, Refused> {
    if asked.len() > 100 || server.core.mac_of(&id)?.is_none() {
        tokio::time::sleep(FOR_A_STRANGER).await;
        return Ok(nobody());
    }
    let nonce = with_seals(server.questions.ask(), &server.certificates(door));
    let at = called(&server, door)?;
    let words = Words { side: Side::There, at: &at, device: &id, asked: &asked, answered: &nonce };
    let signature = words.sign(&own_key(&server)?);
    Ok(Json(Answer { nonce, signature }).into_response())
}

pub async fn enter(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    Json(enter): Json<Enter>,
) -> Result<Response, Refused> {
    let Enter { id, asked, nonce, signature } = &enter;
    let Some(key) = server.core.mac_of(id)? else { return Ok(nobody()) };
    let at = called(&server, door)?;
    let words = Words { side: Side::Here, at: &at, device: id, asked, answered: nonce };
    if !words.are_signed(&key, signature) {
        return Ok(nobody());
    }
    // Each of our questions is good for one answer.
    server.questions.answered(seals_in(nonce).0)?;
    if is_opened(asked, &server.certificates(door)) {
        return Ok(opened_on_the_way());
    }
    let _ = server.core.seen_device(id);
    Ok(Json(Inside { token: server.guests.let_in(id) }).into_response())
}

/// It goes by itself, because the person has taken this Mac off the list over there.
pub async fn leave(
    State(server): State<Arc<Server>>,
    Extension(visitor): Extension<Visitor>,
) -> Result<Json<Value>, Refused> {
    server.disconnect(&visitor.device)?;
    Ok(Json(serde_json::json!({})))
}

/// What one Mac tells another about itself. Whatever is not named here is nobody's business: settings, subscriptions, limits,
/// folders, skills, words of roles, what lies in the archive or in the trash.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum Told {
    /// First of all, and when somebody was away for too long.
    Whole {
        #[serde(deserialize_with = "readable")]
        projects: Vec<Named>,
        #[serde(deserialize_with = "readable")]
        roles: Vec<Named>,
        #[serde(deserialize_with = "readable")]
        chats: Vec<Chat>,
        #[serde(deserialize_with = "readable")]
        live: Vec<Live>,
        last_seq: i64,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        anew: bool,
    },
    Projects {
        projects: Vec<Named>,
    },
    Roles {
        roles: Vec<Named>,
    },
    Chat {
        chat: Box<Chat>,
    },
    ChatGone {
        id: String,
    },
    Event {
        event: ChatEvent,
    },
    Live {
        chat_id: String,
        member_id: String,
        block: u32,
        at: usize,
        text: String,
    },
    LiveTool {
        chat_id: String,
        member_id: String,
        tool: Option<LiveTool>,
    },
    /// A newer version says something that this one does not know.
    #[serde(other)]
    Unknown,
}

/// A newer version may say something among it that this one cannot read. The rest is none the worse for it.
pub fn readable<'de, D: Deserializer<'de>, T: DeserializeOwned>(from: D) -> Result<Vec<T>, D::Error> {
    let all: Vec<Value> = Deserialize::deserialize(from)?;
    Ok(all.into_iter().filter_map(|one| serde_json::from_value(one).ok()).collect())
}

/// A project or a role, without its folder or its words.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Named {
    pub id: String,
    pub name: String,
}

/// Only the last name of a folder. Where it is stays here.
fn last_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or_default().to_owned()
}

fn is_told(chat: &Chat) -> bool {
    !chat.archived && chat.deleted_at.is_none()
}

/// Without the places on this disk, and without its other versions: one goes back in a chat where it lives.
fn as_told(chat: &Chat) -> Chat {
    let mut chat = chat.clone();
    chat.folder = chat.folder.as_deref().map(last_name);
    chat.place = chat.place.as_deref().map(last_name);
    chat.versions.clear();
    chat.branch = None;
    chat
}

/// What another Mac hears of the news for the pages here.
#[derive(Default)]
pub struct Ear {
    /// It was told of these chats, and hears nothing of the others.
    chats: HashSet<String>,
}

impl Ear {
    pub fn hears(&mut self, push: &Push) -> Option<Told> {
        let told = told(push)?;
        match &told {
            Told::Whole { chats, .. } => self.chats = chats.iter().map(|chat| chat.id.clone()).collect(),
            Told::Chat { chat } => drop(self.chats.insert(chat.id.clone())),
            Told::ChatGone { id } => return self.chats.remove(id).then_some(told),
            Told::Event { event } => return self.chats.contains(&event.chat_id).then_some(told),
            Told::Live { chat_id, .. } | Told::LiveTool { chat_id, .. } => {
                return self.chats.contains(chat_id).then_some(told);
            }
            _ => {}
        }
        Some(told)
    }
}

fn told(push: &Push) -> Option<Told> {
    let named = |id: &str, name: &str| Named { id: id.to_owned(), name: name.to_owned() };
    Some(match push {
        Push::Snapshot { state, live, last_seq, anew } => {
            let chats: Vec<Chat> = state.chats.iter().filter(|chat| is_told(chat)).map(as_told).collect();
            let known = |live: &&Live| chats.iter().any(|chat| chat.id == live.chat_id);
            Told::Whole {
                projects: state.projects.iter().map(|project| named(&project.id, &project.name)).collect(),
                roles: state.roles.iter().map(|role| named(&role.id, &role.name)).collect(),
                live: live.iter().filter(known).cloned().collect(),
                last_seq: *last_seq,
                anew: *anew,
                chats,
            }
        }
        Push::Projects { projects } => {
            Told::Projects { projects: projects.iter().map(|project| named(&project.id, &project.name)).collect() }
        }
        Push::Roles { roles } => Told::Roles { roles: roles.iter().map(|role| named(&role.id, &role.name)).collect() },
        Push::Chat { chat } if is_told(chat) => Told::Chat { chat: Box::new(as_told(chat)) },
        Push::Chat { chat } => Told::ChatGone { id: chat.id.clone() },
        Push::ChatGone { id } => Told::ChatGone { id: id.clone() },
        Push::Event { event } => Told::Event { event: event.clone() },
        Push::Live { chat_id, member_id, block, at, text } => Told::Live {
            chat_id: chat_id.clone(),
            member_id: member_id.clone(),
            block: *block,
            at: *at,
            text: text.clone(),
        },
        Push::LiveTool { chat_id, member_id, tool } => {
            Told::LiveTool { chat_id: chat_id.clone(), member_id: member_id.clone(), tool: tool.clone() }
        }
        _ => return None,
    })
}

/// A message says something, and nothing more: one goes back in a chat where it lives, and what was begun here is nobody's business there.
pub fn only_says(is_a_mac: bool, message: &mut NewMessage) -> Result<()> {
    if is_a_mac {
        let is_plain = message.instead.is_none() && message.way.is_none() && message.returns.is_none();
        ensure!(
            is_plain,
            word!("Вернуться в этом чате можно только на том Mac", "One goes back in this chat on that Mac only")
        );
        message.begun = None;
    }
    Ok(())
}

/// What a page asks for in a question of an agent, and another Mac may not: from then on nobody would be asked there.
pub fn nothing_for_good(is_a_mac: bool, always: bool) -> Result<()> {
    ensure!(
        !(is_a_mac && always),
        word!("Разрешить навсегда можно только на том Mac", "It can only be allowed for good on that Mac itself")
    );
    Ok(())
}

/// For whoever asks in the answer to a request that is not on the list.
pub fn not_from_there() -> Response {
    let words = word!("Это можно сделать только на том Mac", "This can only be done on that Mac itself");
    refuse(StatusCode::FORBIDDEN, "not_for_a_mac", words)
}

#[cfg(test)]
mod tests {
    use gorynych_core::model::Body;
    use serde_json::json;

    use super::*;

    #[test]
    fn another_mac_may_talk_and_nothing_more() {
        let asks = |method: &Method, path: &str| may(method, &format!("/api{path}"));
        for (method, path) in [
            (Method::GET, "/chats/c/events"),
            (Method::POST, "/chats/c/messages"),
            (Method::POST, "/asks/a"),
            (Method::POST, "/members/m/stop"),
            (Method::GET, "/files/f"),
        ] {
            assert!(asks(&method, path), "{method} {path}");
        }
        for (method, path) in [
            (Method::GET, "/state"),
            (Method::GET, "/stream"),
            (Method::GET, "/devices"),
            (Method::POST, "/devices/link"),
            (Method::POST, "/projects"),
            (Method::POST, "/chats"),
            (Method::PATCH, "/members/m"),
            (Method::PATCH, "/settings"),
            (Method::GET, "/library"),
            (Method::GET, "/folders"),
            (Method::GET, "/profile/file"),
            (Method::POST, "/copies"),
            (Method::GET, "/members/m/terminal"),
            (Method::DELETE, "/devices/d"),
            (Method::GET, "/entrance"),
            (Method::POST, "/entrance/password"),
            (Method::POST, "/entrance/codes"),
            (Method::POST, "/entrance/answer"),
            (Method::POST, "/entrance/refuse"),
            (Method::POST, "/entrance/open"),
            (Method::GET, "/chats//events"),
            (Method::GET, "/chats/c/papers/../../../settings"),
            (Method::GET, "/chats/c/events/more"),
        ] {
            assert!(!asks(&method, path), "{method} {path}");
        }
    }

    #[test]
    fn what_stands_behind_a_nonce_says_who_has_which_certificate() {
        let [ours, before, theirs] = ["ours", "before", "theirs"].map(str::to_owned);
        let both = [ours.clone(), before.clone()];
        let said = with_seals("nonce".to_owned(), &both);
        assert_eq!((said.as_str(), seals_in(&said).0), ("nonce.ours.before", "nonce"));
        assert!(!is_opened(&said, [&ours]) && !is_opened(&said, [&before]), "one that was renewed a moment ago");
        assert!(is_opened(&said, [&theirs]) && is_opened("nonce.theirs", &both));
        // An older one says nothing, and neither does another account of this Mac, where nothing is sealed.
        assert!(!is_opened("nonce", &both) && !is_opened(&said, []));
        let longest = with_seals(secret(), [&face::encode(&[0; 32])]);
        assert!(longest.len() <= 100, "an older one takes no more: {}", longest.len());
    }

    #[test]
    fn one_mac_holds_no_more_than_so_many_lines_and_those_in_use_stay() {
        let guests = Guests::default();
        let who = |token: &str| {
            let said = format!("{SAYS}{token}").parse().unwrap();
            guests.who(&HeaderMap::from_iter([(header::AUTHORIZATION, said)]))
        };
        let other = guests.let_in("other");
        let all: Vec<String> = (0..MOST_AT_ONCE + 5).map(|_| guests.let_in("mac")).collect();
        assert_eq!(all.iter().filter(|token| who(token).as_deref() == Some("mac")).count(), MOST_AT_ONCE);
        assert_eq!((who(all.last().unwrap()).as_deref(), who(&other).as_deref()), (Some("mac"), Some("other")));
        guests.put_out("mac");
        assert_eq!((who(all.last().unwrap()), who(&other).is_some()), (None, true));
    }

    #[test]
    fn a_signature_is_good_for_one_side_one_address_one_mac_and_one_question() {
        let key = SigningKey::from_slice(&[7; 32]).unwrap();
        let words = Words { side: Side::There, at: "mac:8800", device: "d", asked: "a", answered: "b" };
        let (open, signed) = (open_part(&key), words.sign(&key));
        assert!(words.are_signed(&open, &signed));
        for other in [
            Words { side: Side::Here, ..words },
            Words { at: "mac:8801", ..words },
            Words { device: "e", ..words },
            Words { asked: "b", answered: "a", ..words },
            Words { answered: "", ..words },
        ] {
            assert!(!other.are_signed(&open, &signed));
        }
        let other = open_part(&SigningKey::from_slice(&[8; 32]).unwrap());
        assert!(!words.are_signed(&other, &signed) && !words.are_signed(b"no key", &signed));
        assert!(!words.are_signed(&open, "no"));
    }

    fn chat(id: &str) -> Chat {
        let day = "2026-12-24T10:00:00Z";
        let told = json!({ "id": id, "projectId": "p", "title": id, "createdAt": day, "updatedAt": day, "archived": false,
            "members": [], "unread": false, "rev": 1, "folder": "/Users/me/secret/fix-login",
            "versions": [{ "seq": 1, "ways": ["w", null] }], "turned": 3 });
        serde_json::from_value(told).unwrap()
    }

    #[test]
    fn of_what_is_put_away_another_mac_hears_nothing_any_more() {
        let mut ear = Ear::default();
        let event = |chat: &str| {
            let (seq, member_id, at) = (1, None, String::new());
            Push::Event {
                event: ChatEvent { seq, chat_id: chat.into(), member_id, at, body: Body::Note { text: "x".into() } },
            }
        };
        assert_eq!(ear.hears(&event("c")), None, "nobody has told of that chat");
        let Some(Told::Chat { chat: heard }) = ear.hears(&Push::Chat { chat: chat("c") }) else { panic!() };
        assert_eq!(heard.folder.as_deref(), Some("fix-login"), "its name, and not where it is");
        assert!(heard.versions.is_empty() && heard.turned == 3, "one goes back where the chat lives");
        assert!(ear.hears(&event("c")).is_some());
        let away = Chat { archived: true, ..chat("c") };
        assert_eq!(ear.hears(&Push::Chat { chat: away.clone() }), Some(Told::ChatGone { id: "c".into() }));
        assert_eq!((ear.hears(&event("c")), ear.hears(&Push::Chat { chat: away })), (None, None));
        assert_eq!(ear.hears(&Push::Sources { sources: vec!["/Users/me".into()] }), None);
    }

    #[test]
    fn what_a_newer_version_says_is_left_out_and_breaks_nothing() {
        let said = |text: &str| serde_json::from_str::<Told>(text).unwrap();
        assert_eq!(said(r#"{"type":"mood","mood":"good"}"#), Told::Unknown);
        assert_eq!(said(r#"{"type":"chat_gone","id":"c","why":"new"}"#), Told::ChatGone { id: "c".into() });
        assert_eq!(json!(Told::ChatGone { id: "c".into() }), json!({ "type": "chat_gone", "id": "c" }));
        let mut strange = json!(chat("d"));
        strange["held"] = json!({ "by": "the moon", "members": [] });
        let whole = json!({ "type": "whole", "projects": [{ "id": "p", "name": "x" }, 7], "roles": [], "live": [], "lastSeq": 3,
            "chats": [chat("c"), strange] });
        let Told::Whole { projects, chats, .. } = said(&whole.to_string()) else { panic!() };
        assert_eq!((projects.len(), chats.len()), (1, 1), "what can be read is read");
    }
}
