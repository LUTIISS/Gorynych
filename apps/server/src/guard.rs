//! Who may come in. This service runs commands on the Mac, so a request has to come from our own page (`from_our_page`)
//! and from a connected device (`connected`). A device is connected with a link that works once and only for minutes.
//! From outside, over the public address, the person has to show a face as well (`face.rs`): when the device is
//! connected, when it comes back after a while, and right before what could open the door wider. How one gets in without the phone or
//! without the Mac is in `entrance.rs`, and it leads to the same place as a link; a guest for an hour is in `visits.rs`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context as _, Result, bail, ensure};
use axum::Json;
use axum::extract::{Extension, Request, State};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use gorynych_core::core::Presence;
use gorynych_core::word;
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};

use crate::api::{Refused, refuse};
use crate::entrance::{Came, NEEDS_A_FACE};
use crate::face::{self, Place, bad_key};
use crate::page::RULES;
use crate::visits::{self, OF_A_GUEST, Visit, day, not_for_a_guest};
use crate::{Door, NAME, News, Server, mac, plain};

const COOKIE: &str = "gorynych";
/// The same from outside. Under such a name a browser takes a cookie from this very address alone and for all of it. A site of this Mac stands there
/// as well, at another port (`sites.rs`), and could give our page a cookie of its own otherwise.
const COOKIE_OUTSIDE: &str = "__Host-gorynych";
/// Devices that were connected when the app had another name.
const COOKIE_BEFORE: &str = "fugue";
/// The cookie of a browser on this Mac begins like this, and at the other door it is worth nothing. A browser hands it to any program that
/// listens under our name, and there whoever has it could make a key of their own in the first minutes.
const OF_THIS_MAC: &str = "home-";
pub const LINK_LIVES: i64 = 5 * 60;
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

/// Questions for a face. A question carries its own end and our signature, so nothing has to be remembered about the
/// ones that were only asked: anybody may ask, and thousands of such questions push nobody else's out.
pub struct Questions {
    key: [u8; 32],
    /// Those that were answered, until they end. Each is good for one answer.
    answered: Mutex<HashMap<String, i64>>,
}

impl Default for Questions {
    fn default() -> Self {
        Self { key: random(), answered: Mutex::default() }
    }
}

impl Questions {
    fn signature(&self, said: &[u8]) -> Hmac<Sha256> {
        let mut signature = <Hmac<Sha256> as Mac>::new_from_slice(&self.key).expect("any length is a key");
        signature.update(said);
        signature
    }

    pub fn ask(&self) -> String {
        let said = [&(seconds() + QUESTION_LIVES).to_be_bytes()[..], &random::<16>()].concat();
        let signature = self.signature(&said).finalize().into_bytes();
        face::encode(&[&said[..], &signature].concat())
    }

    /// To be called only when everything else about the answer is right.
    pub fn answered(&self, question: &str) -> Result<()> {
        let old = word!("Проверка устарела. Попробуй ещё раз", "That check has expired. Try again");
        let bytes = face::decode(question)?;
        ensure!(bytes.len() == 8 + 16 + 32, old);
        let (said, signature) = bytes.split_at(24);
        ensure!(self.signature(said).verify_slice(signature).is_ok(), old);
        let ends = i64::from_be_bytes(said[..8].try_into()?);
        let now = seconds();
        let mut answered = self.answered.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        answered.retain(|_, ends| *ends > now);
        ensure!(ends > now && answered.insert(question.to_owned(), ends).is_none(), old);
        Ok(())
    }
}

pub fn seconds() -> i64 {
    jiff::Timestamp::now().as_second()
}

pub fn random<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).expect("the system has no random numbers");
    bytes
}

/// 160 random bits, in letters that survive copying.
pub fn secret() -> String {
    random::<20>().iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Only this is stored, so a copy of the data opens nothing.
pub fn hash(secret: &str) -> String {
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

pub async fn from_our_page(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    mut request: Request,
    next: Next,
) -> Response {
    let has_too_many = door.is_far() && has_too_many_cookies(request.headers());
    if has_too_many {
        request.headers_mut().remove(header::COOKIE);
    }
    let headers = request.headers();
    let text = |name: header::HeaderName| headers.get(name).and_then(|value| value.to_str().ok());
    let host = host(headers).to_owned();
    let name = host.strip_suffix(&format!(":{}", server.port)).unwrap_or_default();
    let known = match door {
        Door::Home => means_this_mac(name),
        Door::Outside | Door::Near => server.place_at(door).is_some_and(|place| place.host == host),
    };
    if !known {
        // A foreign page that has pointed its own name at this Mac.
        return refuse(
            StatusCode::MISDIRECTED_REQUEST,
            "wrong_address",
            word!("Горыныч открывается по другому адресу", "Gorynych opens at another address"),
        );
    }
    let page = !request.uri().path().starts_with("/api");
    // What another Mac may ask for is a list of requests (`MAY` in mac.rs), and no page is one of them: there stands every chat, also one
    // that was put away, and the log (`plain.rs`).
    if page && server.guests.who(headers).is_some() {
        return mac::not_from_there();
    }
    // A browser is only let in where it was led to since the app was started (`Server::home`), so the page is nowhere else.
    if door == Door::Home && page && !server.is_home(&host) && !is_window(&server, headers) {
        return plain::through_the_menu(&server);
    }
    let changes = !matches!(*request.method(), Method::GET | Method::HEAD);
    // A foreign page can send a form here, but it can neither add a header of its own nor hide where it is from.
    let foreign =
        text(header::ORIGIN).is_some_and(|origin| origin.split_once("://").is_none_or(|(_, from)| from != host));
    // A site of this Mac has our name and another port, and for that a browser sends our cookie along (`sites.rs`). It cannot read what it asks for, and
    // is not to ask either.
    let from_elsewhere = text(HeaderName::from_static("sec-fetch-site"))
        .is_some_and(|from| !page && !["same-origin", "none"].contains(&from));
    if from_elsewhere || changes && (foreign || !headers.contains_key("x-gorynych")) {
        return refuse(
            StatusCode::FORBIDDEN,
            "foreign_page",
            word!("Этот запрос пришёл не со страницы Горыныча", "This request did not come from the page of Gorynych"),
        );
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    // What is foreign brings stricter rules of its own (papers.rs).
    headers.entry(header::CONTENT_SECURITY_POLICY).or_insert_with(|| RULES.clone());
    if door == Door::Near {
        server.somebody_came_near();
    }
    if door == Door::Outside {
        // There is no other way to it, and "Continue" under a warning of Safari then leads to nobody else. At home the same port also shows how to believe this
        // Mac, and a browser that was told this would never come there again.
        headers.insert(header::STRICT_TRANSPORT_SECURITY, HeaderValue::from_static("max-age=31536000"));
    }
    if has_too_many {
        // Ours goes along with all the others, and the person signs in once more.
        headers.insert("clear-site-data", HeaderValue::from_static("\"cookies\""));
    }
    for (name, value) in [
        ("x-content-type-options", "nosniff"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-opener-policy", "same-origin"),
        ("cross-origin-resource-policy", "same-origin"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

/// A site of this Mac can put as many beside ours as a browser takes, and with all of them hardly a request would get through any more.
fn has_too_many_cookies(headers: &HeaderMap) -> bool {
    const MOST: usize = 64 * 1024;
    headers.get_all(header::COOKIE).iter().map(HeaderValue::len).sum::<usize>() > MOST
}

/// Every name under which a program of this Mac reaches this port, also those that browsers have had before.
fn means_this_mac(name: &str) -> bool {
    [NAME, "127.0.0.1", "localhost", "[::1]"].contains(&name)
        || name.strip_suffix(NAME).is_some_and(|street| street.ends_with('.'))
}

/// The window of the app. It is not a device: nobody connects it, and nobody can take it away.
pub const WINDOW: &str = "window";
const WINDOW_SAYS: &str = " Gorynych/";

impl Server {
    /// What the window of the app adds to its User-Agent. It is made anew at every start, is known to the window alone
    /// and is written down nowhere. A cookie would do as well until macOS ends the part of WebKit that keeps cookies,
    /// and the window would be a stranger in the middle of the day.
    pub fn window_key(&self) -> Option<String> {
        let key = secret();
        self.window.set(hash(&key)).ok()?;
        Some(format!("{WINDOW_SAYS}{key}"))
    }
}

pub fn is_window(server: &Server, headers: &HeaderMap) -> bool {
    let said = headers.get(header::USER_AGENT).and_then(|value| value.to_str().ok()).unwrap_or_default();
    said.rsplit_once(WINDOW_SAYS).is_some_and(|(_, key)| server.window.get() == Some(&hash(key)))
}

/// The name of a browser without that key, for a log that may be sent to somebody.
pub fn without_the_key(browser: &str) -> &str {
    browser.rsplit_once(WINDOW_SAYS).map_or(browser, |(browser, _)| browser)
}

/// Who has sent a request. An open stream keeps this, to ask again whether it may go on.
#[derive(Clone)]
pub struct Visitor {
    pub device: String,
    /// Another Gorynych (`mac.rs`).
    pub is_a_mac: bool,
    /// It is here for an hour (`visits.rs`).
    pub visit: Option<Visit>,
    door: Door,
    headers: HeaderMap,
}

impl Visitor {
    pub fn is_the_window(&self) -> bool {
        self.device == WINDOW
    }

    pub fn is_near(&self) -> bool {
        self.door == Door::Near
    }

    pub fn is_on_this_mac(&self) -> bool {
        self.door == Door::Home
    }

    pub fn may_stay(&self, server: &Server) -> bool {
        matches!(pass(server, self.door, &self.headers, false), Pass::Yes(_))
    }

    /// For a request that opens the door wider only by what stands in it. Gives what to answer instead, when a face is needed first.
    pub fn is_held_back(&self, server: &Server) -> Option<Response> {
        match pass(server, self.door, &self.headers, true) {
            Pass::Yes(_) => None,
            Pass::Guest => Some(not_for_a_guest()),
            _ => Some(once_more()),
        }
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
    /// A guest who asks for something that needs a face. He has none, and is not asked for it.
    Guest,
}

/// All that a browser has brought, by name and value. Browsers send them in one line, and a site of this Mac can put one with any letters in it
/// beside ours: whoever reads that line as plain letters finds none of them.
pub fn cookies(headers: &HeaderMap) -> Vec<(String, String)> {
    let lines = headers.get_all(header::COOKIE).iter().map(|line| String::from_utf8_lossy(line.as_bytes()));
    let mut all = Vec::new();
    for line in lines {
        let named = line.split(';').filter_map(|cookie| cookie.trim().split_once('='));
        all.extend(named.map(|(name, value)| (name.to_owned(), value.to_owned())));
    }
    all
}

/// What a browser has brought under our names, the best name first. Of the older ones there may be several, and only one of them is from us.
fn tokens(headers: &HeaderMap) -> Vec<String> {
    const MOST: usize = 8;
    let all = cookies(headers);
    let named = |wanted: &'static str| all.iter().filter(move |(name, _)| name == wanted);
    let ours = [COOKIE_OUTSIDE, COOKIE, COOKIE_BEFORE].into_iter().flat_map(named);
    ours.map(|(_, token)| token.clone()).take(MOST).collect()
}

fn host(headers: &HeaderMap) -> &str {
    headers.get(header::HOST).and_then(|value| value.to_str().ok()).unwrap_or_default()
}

/// Somebody at the computer of somebody else. Only at the outer door: on this Mac nobody is a guest.
fn visit(server: &Server, door: Door, headers: &HeaderMap) -> Option<Visit> {
    let mut tokens = tokens(headers).into_iter().filter(|token| door.is_far() && token.starts_with(OF_A_GUEST));
    tokens.find_map(|token| server.visits.who(&token))
}

/// `fresh`: the face must have been shown just now.
pub fn pass(server: &Server, door: Door, headers: &HeaderMap, fresh: bool) -> Pass {
    if door == Door::Home && is_window(server, headers) {
        return Pass::Yes(WINDOW.into());
    }
    if let Some(mac) = server.guests.who(headers) {
        // It may have been taken off the list meanwhile. And what opens a door needs a face, which it does not have.
        let is_known = server.core.mac_of(&mac).is_ok_and(|key| key.is_some());
        return if is_known && !fresh { Pass::Yes(mac) } else { Pass::Stranger };
    }
    if let Some(visit) = visit(server, door, headers) {
        return if fresh { Pass::Guest } else { Pass::Yes(visit.id) };
    }
    let own = format!("{OF_THIS_MAC}{}-", server.street());
    let mut tokens = tokens(headers).into_iter().filter(|token| match door {
        Door::Home => token.starts_with(&own),
        Door::Outside | Door::Near => !token.starts_with(OF_THIS_MAC),
    });
    let known = tokens.find_map(|token| server.core.device_of(&hash(&token)).ok().flatten());
    let Some(known) = known else { return Pass::Stranger };
    if door == Door::Home {
        return Pass::Yes(known.device);
    }
    let now = seconds();
    if known.passkey.is_none() {
        return if now - known.born < TO_MAKE_A_KEY { Pass::MakeKey(known.device) } else { Pass::Stranger };
    }
    let good = if fresh { now - known.proven < FRESH } else { has_shown_its_face(&known) };
    if good { Pass::Yes(known.device) } else { Pass::ShowFace }
}

fn has_shown_its_face(known: &Presence) -> bool {
    let now = seconds();
    known.passkey.is_some() && now - known.proven < DAY && now - known.used.max(known.proven) < IDLE
}

/// The same for a device that has asked for a site (`sites.rs`). It gets a new cookie whenever it shows its face, and is the same device.
pub fn may_stay(server: &Server, device: &str) -> bool {
    server.core.presence(device).ok().flatten().is_some_and(|known| has_shown_its_face(&known))
}

/// Requests that let somebody or something new in.
fn opens_wider(request: &Request) -> bool {
    let path = request.uri().path().trim_start_matches("/api");
    match *request.method() {
        // A conversation from a terminal can bring a new project along.
        Method::POST => {
            ["/devices/link", "/projects", "/accounts", "/macs", "/sessions/open", "/sessions/bring"].contains(&path)
                || NEEDS_A_FACE.contains(&path)
                // From then on every agent works on the subscription of whoever signs in, and tasks go to them.
                || ["/accounts/*/login", "/tasks/login"].iter().any(|sign_in| mac::is_path(sign_in, path))
        }
        // The letters beside a link shall bring a device that stays.
        Method::PATCH => path == "/devices/link",
        Method::DELETE => path.starts_with("/accounts/"),
        _ => false,
    }
}

pub async fn connected(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    mut request: Request,
    next: Next,
) -> Response {
    // Another Mac has no face, and what opens a door is on no list of what it may do.
    let is_a_mac = server.guests.who(request.headers()).is_some();
    let fresh = !is_a_mac && opens_wider(&request);
    let device = match pass(&server, door, request.headers(), fresh) {
        Pass::Yes(device) => device,
        Pass::ShowFace if fresh => return once_more(),
        Pass::Guest => return not_for_a_guest(),
        other => return not_let_in(&other),
    };
    let headers = request.headers().clone();
    let path = request.uri().path();
    if is_a_mac && !(mac::may(request.method(), path) && mac::is_about_a_told_one(&server, path)) {
        return mac::not_from_there();
    }
    let visit = visit(&server, door, &headers).filter(|_| !is_a_mac);
    if visit.is_some() && !visits::may(request.method(), request.uri().path()) {
        return not_for_a_guest();
    }
    let _ = server.core.seen_device(&device);
    let is_a_guest = visit.is_some();
    request.extensions_mut().insert(Visitor { device, is_a_mac, visit, door, headers });
    let mut answer = next.run(request).await;
    if is_a_guest {
        // Pictures and pages of files may lie in a browser for an hour, but not in that of somebody else, and not longer than he is there.
        answer.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    answer
}

pub fn once_more() -> Response {
    let words = word!("Подтверди ещё раз, что это ты", "Confirm once more that it is you");
    refuse(StatusCode::FORBIDDEN, "show_face", words)
}

pub fn not_let_in(pass: &Pass) -> Response {
    let (code, words) = match pass {
        Pass::MakeKey(_) => {
            ("make_key", word!("Осталось подтвердить, что это ты", "One thing is left: confirm that it is you"))
        }
        Pass::ShowFace => ("show_face", word!("Подтверди, что это ты", "Confirm that it is you")),
        _ => ("not_connected", word!("Это устройство не подключено", "This device is not connected")),
    };
    refuse(StatusCode::UNAUTHORIZED, code, words)
}

pub async fn hello(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
) -> Response {
    let pass = pass(&server, door, &headers, false);
    let needs = match pass {
        Pass::Yes(_) | Pass::Guest => None,
        Pass::MakeKey(_) => Some("make_key"),
        Pass::ShowFace => Some("show_face"),
        // A page installed on the phone does not know what its browser knew, but the key is there for both.
        Pass::Stranger => door.is_far().then_some("link_or_face"),
    };
    let mut said = json!({ "connected": matches!(pass, Pass::Yes(_)), "needs": needs });
    let visit = visit(&server, door, &headers);
    if let Some(visit) = &visit {
        said["guest"] = json!({ "id": visit.id, "endsAt": day(visit.ends), "takesOffUntil": visit.takes_off_until() });
    }
    let mut answer = Json(said).into_response();
    // Only for whoever is nobody else here, and only by the name that no script can give while ours is there: a site of this Mac could put such
    // a cookie beside that of a phone, and the phone would lose its key to us, its notices and what its page keeps.
    let is_of_a_guest = |(name, token): &(String, String)| name == COOKIE_OUTSIDE && token.starts_with(OF_A_GUEST);
    let was_a_guest = door.is_far() && pass == Pass::Stranger && cookies(&headers).iter().any(is_of_a_guest);
    if was_a_guest && visit.is_none() {
        // His hour is over, or he has gone. The page asks this right after it, and then that browser throws away what it holds of us: the
        // cookie, the page itself and everything that was written in it.
        let all = HeaderValue::from_static("\"cache\", \"cookies\", \"storage\"");
        answer.headers_mut().insert("clear-site-data", all);
    }
    answer
}

/// `lives`: how long a browser keeps it. Without that it is gone when the browser is closed, as it should be on the computer of somebody else.
pub fn with_cookie(door: Door, token: &str, lives: Option<Duration>) -> Result<Response> {
    // Safari does not keep a Secure cookie from http, and only this Mac itself comes by http.
    let (name, secure) = if door == Door::Home { (COOKIE, "") } else { (COOKIE_OUTSIDE, "; Secure") };
    let lives = lives.map(|lives| format!("; Max-Age={}", lives.as_secs())).unwrap_or_default();
    let cookie = format!("{name}={token}; Path=/; HttpOnly; SameSite=Strict{lives}{secure}");
    let mut response = Json(json!({})).into_response();
    response.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&cookie)?);
    Ok(response)
}

pub fn only_outside(server: &Server, door: Door) -> Result<Arc<Place>> {
    server.place_at(door).context(word!("На самом Mac это не нужно", "There is no need for this on the Mac itself"))
}

/// A question for a key that the person already has.
pub async fn ask_face(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, door)?;
    Ok(Json(json!({ "challenge": server.questions.ask(), "host": place.name })))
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
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Json(face): Json<Face>,
) -> Result<Response, Refused> {
    let place = only_outside(&server, door)?;
    let client = face::decode(&face.client).map_err(bad_key)?;
    let question = face::question(&client, "webauthn.get", &place).map_err(bad_key)?;
    let Some((key, counter)) = server.core.passkey(&face.id)? else {
        // With a code of its own: the page tells the device not to offer this key any more.
        let gone = word!(
            "Этот ключ больше не подходит. Подключи устройство новой ссылкой",
            "This key no longer works. Connect the device with a new link"
        );
        return Ok(refuse(StatusCode::UNPROCESSABLE_ENTITY, "forgotten_key", gone));
    };
    let [data, signature] = [&face.data, &face.signature].map(|part| face::decode(part).map_err(bad_key));
    let counter = face::check(&client, &data?, &signature?, &key, counter, &place).map_err(bad_key)?;
    server.questions.answered(&question)?;
    server.core.count_passkey(&face.id, counter)?;
    // Always a new cookie. If the old one had been copied, the copy must not live on with the face of the person.
    let token = secret();
    let known = tokens(&headers).iter().find_map(|token| server.core.device_of(&hash(token)).ok().flatten());
    match known.filter(|known| known.passkey.as_deref() == Some(face.id.as_str())) {
        Some(known) => {
            server.core.prove_device(&known.device, &face.id, Some(&hash(&token)))?;
            // Streams that were opened with the old one end, and the page opens its own again.
            let _ = server.cut.send(known.device);
        }
        None => {
            let (id, name) = server.core.connect_with_passkey(&face.id, &face.name, &hash(&token))?;
            server.somebody_is_in(&Came::Key, &name, &id);
        }
    }
    server.tell(News::Devices);
    Ok(with_cookie(door, &token, Some(COOKIE_LIVES))?)
}

/// A question for a key that is made now, right after the link.
pub async fn ask_key(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, door)?;
    let device = without_a_key(&server, door, &headers)?;
    let user = face::encode(device.as_bytes());
    Ok(Json(json!({ "challenge": server.questions.ask(), "host": place.name, "user": user })))
}

fn without_a_key(server: &Server, door: Door, headers: &HeaderMap) -> Result<String> {
    match pass(server, door, headers, false) {
        Pass::MakeKey(device) => Ok(device),
        _ => bail!(word!("Сначала открой ссылку с Mac", "Open the link from the Mac first")),
    }
}

#[derive(Deserialize)]
pub struct Key {
    client: String,
    attestation: String,
}

pub async fn keep_key(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Json(key): Json<Key>,
) -> Result<Json<Value>, Refused> {
    let place = only_outside(&server, door)?;
    let device = without_a_key(&server, door, &headers)?;
    let client = face::decode(&key.client).map_err(bad_key)?;
    let question = face::question(&client, "webauthn.create", &place).map_err(bad_key)?;
    let attestation = face::decode(&key.attestation).map_err(bad_key)?;
    let new = face::new_key(&attestation, &place).map_err(bad_key)?;
    server.questions.answered(&question)?;
    server.core.add_passkey(&new.id, &new.key, new.counter)?;
    server.core.prove_device(&device, &new.id, None)?;
    let known = server.core.devices(&device)?.into_iter().find(|one| one.current);
    server.somebody_is_in(&Came::Device { is_here: false }, &known.map(|one| one.name).unwrap_or_default(), &device);
    server.tell(News::Devices);
    Ok(Json(json!({})))
}

pub fn old_link() -> &'static str {
    word!(
        "Ссылка уже использована или устарела. Создай новую на Mac",
        "The link has already been used or has expired. Make a new one on the Mac"
    )
}

#[derive(Deserialize)]
pub struct Pair {
    code: String,
    name: String,
}

pub async fn pair(
    State(server): State<Arc<Server>>,
    Extension(door): Extension<Door>,
    headers: HeaderMap,
    Json(pair): Json<Pair>,
) -> Result<Response, Refused> {
    if door == Door::Home && !server.is_home(host(&headers)) {
        // The cookie would go to every other server under that name, or to whoever has listened there while the app was closed.
        return Ok(refuse(
            StatusCode::MISDIRECTED_REQUEST,
            "wrong_address",
            word!("Открой ссылку такой, какая она есть", "Open the link exactly as it is"),
        ));
    }
    let token = match door {
        Door::Home => format!("{OF_THIS_MAC}{}-{}", server.street(), secret()),
        Door::Outside | Door::Near => secret(),
    };
    let Some((id, name)) = server.core.connect_device(&hash(&pair.code), &pair.name, &hash(&token))? else {
        tokio::time::sleep(Duration::from_millis(400)).await;
        return Ok(refuse(StatusCode::GONE, "bad_link", old_link()));
    };
    // From outside it is not in before it has a key.
    if door == Door::Home {
        server.somebody_is_in(&Came::Device { is_here: true }, &name, &id);
    }
    server.tell(News::Devices);
    Ok(with_cookie(door, &token, Some(COOKIE_LIVES))?)
}
