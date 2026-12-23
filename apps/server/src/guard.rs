//! Who may come in. This service runs commands on the Mac, so a request has to come from our own page (`from_our_page`)
//! and from a connected device (`connected`). A device is connected with a link that works once and only for minutes.
//! From outside, over the public address, the person has to show a face as well (`face.rs`): when the device is
//! connected, when it comes back after a while, and right before what could open the door wider.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context as _, Result, ensure};
use axum::Json;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use crate::Server;
use crate::api::{Refused, refuse};
use crate::face::{self, Place};

const COOKIE: &str = "shtab";
const LINK_LIVES: i64 = 5 * 60;
/// Browsers do not keep a cookie longer than this.
const COOKIE_LIVES: Duration = Duration::from_secs(400 * 24 * 3600);

/// A new device has this long to make its key. After that the link is of no use to whoever has found its cookie.
const TO_MAKE_A_KEY: i64 = 10 * 60;
/// A page that nobody has used for so long asks for the face again,
const IDLE: i64 = 60 * 60;
/// and so does any page once a day.
const DAY: i64 = 24 * 60 * 60;
/// What opens the door wider needs a face shown just now.
const FRESH: i64 = 5 * 60;
const QUESTION_LIVES: i64 = 3 * 60;

/// Questions that have been asked and not answered yet. Each is good for one answer.
#[derive(Default)]
pub struct Questions(Mutex<HashMap<String, i64>>);

impl Questions {
    fn ask(&self) -> String {
        let mut open = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let now = seconds();
        open.retain(|_, ends| *ends > now);
        // Anybody can ask for a question, so there is an end to how many are remembered.
        if open.len() > 200 {
            open.clear();
        }
        let question = face::encode(secret().as_bytes());
        open.insert(question.clone(), now + QUESTION_LIVES);
        question
    }

    fn answered(&self, question: &str) -> Result<()> {
        let mut open = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        ensure!(open.remove(question).is_some_and(|ends| ends > seconds()), "Проверка устарела. Попробуй ещё раз");
        Ok(())
    }
}

fn seconds() -> i64 {
    jiff::Timestamp::now().as_second()
}

/// The device that a request has come from.
#[derive(Clone)]
pub struct ThisDevice(pub String);

/// 160 random bits, in letters that survive copying.
fn secret() -> String {
    let mut bytes = [0u8; 20];
    getrandom::fill(&mut bytes).expect("the system has no random numbers");
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Only this is stored, so a copy of the data opens nothing.
fn hash(secret: &str) -> String {
    Sha256::digest(secret.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// A link for one more device, and the moment it stops working.
pub fn new_link(address: &str, keep: impl FnOnce(&str, i64) -> Result<()>) -> Result<(String, String)> {
    let code = secret();
    let ends = jiff::Timestamp::now().as_second() + LINK_LIVES;
    keep(&hash(&code), ends)?;
    // The part after # stays in the browser: it reaches no server log and no relay on the way.
    Ok((format!("{address}/connect#{code}"), jiff::Timestamp::from_second(ends)?.to_string()))
}

pub async fn from_our_page(State(server): State<Arc<Server>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    let text = |name: header::HeaderName| headers.get(name).and_then(|value| value.to_str().ok());
    let host = text(header::HOST).or(request.uri().host()).unwrap_or_default().to_owned();
    if !server.hosts.contains(&host) {
        return refuse(StatusCode::MISDIRECTED_REQUEST, "wrong_address", "Штаб открывается по другому адресу");
    }
    let changes = !matches!(*request.method(), Method::GET | Method::HEAD);
    // A foreign page can send a form here, but it can neither add a header of its own nor hide where it is from.
    let foreign =
        text(header::ORIGIN).is_some_and(|origin| origin.split_once("://").is_none_or(|(_, from)| from != host));
    if changes && (foreign || !headers.contains_key("x-shtab")) {
        return refuse(StatusCode::FORBIDDEN, "foreign_page", "Этот запрос пришёл не со страницы Штаба");
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    for (name, value) in [
        // Agents write what is shown here. Nothing of theirs may run, and no picture of theirs may call out.
        (
            "content-security-policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
        ),
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-opener-policy", "same-origin"),
        ("cross-origin-resource-policy", "same-origin"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

/// The window of the app. It is not a device: nobody connects it, and nobody can take it away.
const WINDOW: &str = "window";

impl Server {
    /// The cookie for the window of the app, its name and its value. It is made anew at every start, is known to the
    /// window alone and is written down nowhere.
    pub fn window_cookie(&self) -> Option<(&'static str, String)> {
        let token = secret();
        self.window.set(hash(&token)).ok()?;
        Some((COOKIE, token))
    }
}

/// What stands between a request and the answer.
#[derive(Debug, PartialEq)]
pub enum Pass {
    Yes(String),
    /// Nobody we know.
    Stranger,
    /// Connected a moment ago and has no key yet.
    MakeKey(String),
    ShowFace,
}

fn cookie(headers: &HeaderMap) -> Option<String> {
    let cookies = headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok());
    let mut ours = cookies.flat_map(|line| line.split(';')).filter_map(|cookie| cookie.trim().split_once('='));
    ours.find(|(name, _)| *name == COOKIE).map(|(_, token)| token.to_owned())
}

fn host(headers: &HeaderMap) -> &str {
    headers.get(header::HOST).and_then(|value| value.to_str().ok()).unwrap_or_default()
}

/// The public address, when the request has come over it.
fn outside<'a>(server: &'a Server, headers: &HeaderMap) -> Option<&'a Place> {
    server.place.as_ref().filter(|place| place.host == host(headers))
}

/// `fresh`: the face must have been shown just now.
pub fn pass(server: &Server, headers: &HeaderMap, fresh: bool) -> Pass {
    let Some(token) = cookie(headers).map(|token| hash(&token)) else { return Pass::Stranger };
    let at_home = outside(server, headers).is_none();
    if at_home && server.window.get() == Some(&token) {
        return Pass::Yes(WINDOW.into());
    }
    let Some(known) = server.core.device_of(&token).ok().flatten() else { return Pass::Stranger };
    if at_home {
        return Pass::Yes(known.device);
    }
    let now = seconds();
    if known.passkey.is_none() {
        return if now - known.born < TO_MAKE_A_KEY { Pass::MakeKey(known.device) } else { Pass::Stranger };
    }
    let shown = now - known.proven;
    let good = if fresh { shown < FRESH } else { shown < DAY && now - known.used.max(known.proven) < IDLE };
    if good { Pass::Yes(known.device) } else { Pass::ShowFace }
}

/// Requests that let somebody or something new in.
fn opens_wider(request: &Request) -> bool {
    let path = request.uri().path().trim_start_matches("/api");
    match *request.method() {
        Method::POST => path == "/devices/link" || path == "/projects" || path == "/accounts",
        Method::DELETE => path.starts_with("/accounts/"),
        _ => false,
    }
}

pub async fn connected(State(server): State<Arc<Server>>, mut request: Request, next: Next) -> Response {
    let fresh = opens_wider(&request);
    let device = match pass(&server, request.headers(), fresh) {
        Pass::Yes(device) => device,
        Pass::Stranger => return refuse(StatusCode::UNAUTHORIZED, "not_connected", "Это устройство не подключено"),
        Pass::MakeKey(_) => return refuse(StatusCode::UNAUTHORIZED, "make_key", "Осталось подтвердить, что это ты"),
        Pass::ShowFace if fresh => return refuse(StatusCode::FORBIDDEN, "show_face", "Подтверди ещё раз, что это ты"),
        Pass::ShowFace => return refuse(StatusCode::UNAUTHORIZED, "show_face", "Подтверди, что это ты"),
    };
    let _ = server.core.seen_device(&device);
    request.extensions_mut().insert(ThisDevice(device));
    next.run(request).await
}

pub async fn hello(State(server): State<Arc<Server>>, headers: HeaderMap) -> Json<Value> {
    let pass = pass(&server, &headers, false);
    let needs = match pass {
        Pass::Yes(_) => None,
        Pass::MakeKey(_) => Some("make_key"),
        Pass::ShowFace => Some("show_face"),
        // A page installed on the phone does not know what its browser knew, but the key is there for both.
        Pass::Stranger => outside(&server, &headers).map(|_| "link_or_face"),
    };
    Json(json!({ "connected": matches!(pass, Pass::Yes(_)), "needs": needs }))
}

fn with_cookie(headers: &HeaderMap, token: &str, answer: Value) -> Result<Response, Refused> {
    let host = host(headers);
    // Safari does not keep a Secure cookie from http, and only this Mac itself comes by http.
    let home = ["localhost:", "127.0.0.1:", "[::1]:"].iter().any(|name| host.starts_with(name));
    let secure = if home { "" } else { "; Secure" };
    let cookie =
        format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={}{secure}", COOKIE_LIVES.as_secs());
    let mut response = Json(answer).into_response();
    response.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie)?);
    Ok(response)
}

fn only_outside<'a>(server: &'a Server, headers: &HeaderMap) -> Result<&'a Place> {
    outside(server, headers).context("На самом Mac это не нужно")
}

/// A question for a key that the person already has.
pub async fn ask_face(State(server): State<Arc<Server>>, headers: HeaderMap) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, &headers)?;
    Ok(Json(json!({ "challenge": server.questions.ask(), "host": place.host })))
}

#[derive(Deserialize)]
pub struct Face {
    id: String,
    client: String,
    data: String,
    signature: String,
    name: String,
}

pub async fn show_face(
    State(server): State<Arc<Server>>,
    headers: HeaderMap,
    Json(face): Json<Face>,
) -> Result<Response, Refused> {
    let place = only_outside(&server, &headers)?;
    let client = face::decode(&face.client)?;
    server.questions.answered(&face::question(&client, "webauthn.get", place)?)?;
    let (key, counter) =
        server.core.passkey(&face.id)?.context("Этот ключ больше не подходит. Подключи устройство новой ссылкой")?;
    let counter =
        face::check(&client, &face::decode(&face.data)?, &face::decode(&face.signature)?, &key, counter, place)?;
    server.core.count_passkey(&face.id, counter)?;
    let known = cookie(&headers).and_then(|token| server.core.device_of(&hash(&token)).ok().flatten());
    if let Some(known) = known.filter(|known| known.passkey.as_deref() == Some(face.id.as_str())) {
        server.core.prove_device(&known.device, &face.id)?;
        return Ok(Json(json!({})).into_response());
    }
    let token = secret();
    server.core.connect_with_passkey(&face.id, &face.name, &hash(&token))?;
    with_cookie(&headers, &token, json!({}))
}

/// A question for a key that is made now, right after the link.
pub async fn ask_key(State(server): State<Arc<Server>>, headers: HeaderMap) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, &headers)?;
    let Pass::MakeKey(device) = pass(&server, &headers, false) else {
        return Err(anyhow::anyhow!("Сначала открой ссылку с Mac").into());
    };
    Ok(Json(
        json!({ "challenge": server.questions.ask(), "host": place.host, "user": face::encode(device.as_bytes()) }),
    ))
}

#[derive(Deserialize)]
pub struct Key {
    client: String,
    attestation: String,
}

pub async fn keep_key(
    State(server): State<Arc<Server>>,
    headers: HeaderMap,
    Json(key): Json<Key>,
) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, &headers)?;
    let Pass::MakeKey(device) = pass(&server, &headers, false) else {
        return Err(anyhow::anyhow!("Сначала открой ссылку с Mac").into());
    };
    let client = face::decode(&key.client)?;
    server.questions.answered(&face::question(&client, "webauthn.create", place)?)?;
    let new = face::new_key(&face::decode(&key.attestation)?, place)?;
    server.core.add_passkey(&new.id, &new.key, new.counter)?;
    server.core.prove_device(&device, &new.id)?;
    Ok(Json(json!({})))
}

#[derive(Deserialize)]
pub struct Pair {
    code: String,
    name: String,
}

pub async fn pair(
    State(server): State<Arc<Server>>,
    headers: HeaderMap,
    Json(pair): Json<Pair>,
) -> Result<Response, Refused> {
    let token = secret();
    if !server.core.connect_device(&hash(&pair.code), &pair.name, &hash(&token))? {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let words = "Ссылка уже использована или устарела. Создай новую на Mac";
        return Ok(refuse(StatusCode::GONE, "bad_link", words));
    }
    with_cookie(&headers, &token, json!({}))
}
