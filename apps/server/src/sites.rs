//! A site that runs on this Mac, seen on a phone. Its server listens to this Mac alone, and on a phone `localhost` is the phone. So while somebody looks
//! at one, our address has a second port (`helpers/tunnel/sites.go`), and here what comes there is led to that server (`passing.rs`). When nobody
//! has looked for an hour, the port is closed again.
//!
//! What a site shows was written by somebody else, so it never stands at the address of our page, where it could speak with the service. It is
//! reached with a cookie of its own, given for a ticket that our page has asked for, and neither of the two opens anything else. It leads to
//! servers and containers of one project, those that the tab beside the chat shows, and to nothing else that listens on this Mac.
//!
//! A site wants to begin at the root of its address, and there is one address. So a browser sees one of them at a time.

use std::collections::HashMap;
use std::convert::Infallible;
use std::future::ready;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result};
use axum::Json;
use axum::body::Body;
use axum::extract::{Extension, State};
use axum::http::{HeaderMap, HeaderValue, Request, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use gorynych_core::{say, word};
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::net::UnixListener;
use tokio::sync::broadcast::error::RecvError;

use crate::Server;
use crate::api::Refused;
use crate::face::Place;
use crate::guard::{Visitor, hash, secret};
use crate::passing::{self, Names, Silence};
use crate::plain;

/// `portOfSites` in helpers/tunnel/sites.go.
pub const PORT: u16 = 8443;
/// Where our page leads a browser first, with a ticket. No site has anything there.
const ENTER: &str = "/.gorynych";
const COOKIE: &str = "__Host-gorynych-site";
const TICKET_LIVES: Duration = Duration::from_secs(60);
/// After that nobody comes back to it, and the door is closed.
const UNUSED: Duration = Duration::from_secs(60 * 60);
/// So often it is looked up whether that port still belongs to the project. It takes some hundredths of a second.
const LOOK: Duration = Duration::from_secs(10);
/// The device is in use, also while it only looks at a site.
const IN_USE: Duration = Duration::from_secs(30);

#[derive(Clone)]
struct Site {
    visitor: Visitor,
    project: String,
    port: u16,
}

impl Site {
    /// Which one it is, for a browser that has seen another at this address.
    fn name(&self) -> String {
        hash(&format!("{} {}", self.project, self.port))[..12].to_owned()
    }
}

struct Ticket {
    site: Site,
    /// Where on the site it leads.
    way: String,
    made: Instant,
}

struct Shown {
    site: Site,
    used: Mutex<Instant>,
    told: Mutex<Option<Instant>>,
    /// Whoever asks at the same time waits for one answer.
    places: tokio::sync::Mutex<Option<(Instant, Vec<SocketAddr>)>>,
}

/// Everything by the hash of what a browser brings.
#[derive(Default)]
pub struct Sites {
    tickets: Mutex<HashMap<String, Ticket>>,
    shown: Mutex<HashMap<String, Arc<Shown>>>,
    /// The door is opened and closed by one at a time. Whether somebody sees to it that it is closed again.
    door: tokio::sync::Mutex<bool>,
    /// How often that one looks. A test does not wait for a minute.
    pace: OnceLock<Duration>,
}

fn locked<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Sites {
    pub fn hurry(&self, pace: Duration) {
        assert!(self.pace.set(pace).is_ok(), "it is in a hurry already");
    }

    pub fn are_shown(&self) -> bool {
        !locked(&self.shown).is_empty() || !locked(&self.tickets).is_empty()
    }

    fn forget_unused(&self, server: &Server) {
        locked(&self.tickets).retain(|_, ticket| ticket.made.elapsed() < TICKET_LIVES);
        // Whoever has a line open is there, and holds it.
        locked(&self.shown).retain(|_, shown| {
            let is_used = Arc::strong_count(shown) > 1 || locked(&shown.used).elapsed() < UNUSED;
            is_used && shown.site.visitor.may_stay(server)
        });
    }
}

#[derive(Deserialize)]
pub struct Wanted {
    project: String,
    port: u16,
    #[serde(default)]
    way: String,
}

/// Where all of them are seen: our address with the second port.
fn outside(place: &Place) -> String {
    format!("https://{}:{PORT}", place.name)
}

/// A way within a site, and never to another one.
fn within(way: &str) -> &str {
    let is_plain = way.bytes().all(|letter| letter.is_ascii_graphic() && letter != b'\\');
    if way.starts_with('/') && !way.starts_with("//") && is_plain { way } else { "/" }
}

/// Our page wants to show a site, and gets an address for it that is good once and for a minute.
pub async fn open(
    State(server): State<Arc<Server>>,
    Extension(visitor): Extension<Visitor>,
    Json(Wanted { project, port, way }): Json<Wanted>,
) -> Result<Json<Value>, Refused> {
    let place = server.place().filter(|_| !visitor.is_on_this_mac()).context(word!(
        "На самом Mac сайт открывается по своему адресу",
        "On the Mac itself the site opens at its own address"
    ))?;
    server.core.places_of_site(&project, port).await?;
    let mut is_seen_to = server.sites.door.lock().await;
    server.turn_sites(true).await?;
    let ticket = secret();
    let ours = Ticket { site: Site { visitor, project, port }, way: within(&way).to_owned(), made: Instant::now() };
    locked(&server.sites.tickets).insert(hash(&ticket), ours);
    if !std::mem::replace(&mut *is_seen_to, true) {
        tokio::spawn(close_when_nobody_looks(server.clone()));
    }
    Ok(Json(json!({ "url": format!("{}{ENTER}?{ticket}", outside(&place)) })))
}

async fn close_when_nobody_looks(server: Arc<Server>) {
    let mut now_and_then = tokio::time::interval(*server.sites.pace.get_or_init(|| Duration::from_secs(60)));
    loop {
        now_and_then.tick().await;
        server.sites.forget_unused(&server);
        let mut is_seen_to = server.sites.door.lock().await;
        if !server.sites.are_shown() {
            *is_seen_to = false;
            let _ = server.turn_sites(false).await;
            return;
        }
    }
}

/// Whoever comes to the second port. A browser asks for everything over one line there (HTTP/2).
pub async fn welcome(listener: UnixListener, server: Arc<Server>) {
    loop {
        let Ok((line, _)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        };
        let server = server.clone();
        tokio::spawn(async move {
            let answer = service_fn(move |request: Request<Incoming>| {
                let server = server.clone();
                async move { Ok::<_, Infallible>(answer(server, request.map(Body::new)).await) }
            });
            let speech = auto::Builder::new(TokioExecutor::new());
            let _ = speech.serve_connection_with_upgrades(TokioIo::new(line), answer).await;
        });
    }
}

/// `TOKEN-NAME`: the name says which site it was good for, also when nobody here remembers it.
fn cookie(headers: &HeaderMap) -> Option<(String, String)> {
    let cookies = headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok());
    let mut all = cookies.flat_map(|line| line.split(';')).filter_map(|cookie| cookie.trim().split_once('='));
    let (_, whole) = all.find(|(name, _)| *name == COOKIE)?;
    let (token, name) = whole.split_once('-')?;
    Some((token.to_owned(), name.to_owned()))
}

pub async fn answer(server: Arc<Server>, request: Request<Body>) -> Response {
    // Over HTTP/2 the name of the address stands in the request itself.
    let named = request.uri().authority().map(|name| name.as_str().to_owned());
    let named = named.or_else(|| Some(request.headers().get(header::HOST)?.to_str().ok()?.to_owned()));
    let place = server.place().map(|place| outside(&place));
    let Some(place) = place.filter(|place| place.strip_prefix("https://") == named.as_deref()) else {
        return Sign::Closed.response();
    };
    if request.uri().path() == ENTER {
        return enter(&server, request.headers(), request.uri().query().unwrap_or_default());
    }
    let shown = cookie(request.headers())
        .and_then(|(token, _)| locked(&server.sites.shown).get(&hash(&token)).cloned())
        .filter(|shown| shown.site.visitor.may_stay(&server));
    let Some(shown) = shown else { return Sign::Closed.response() };
    shown.is_used(&server);
    let Site { visitor, port, .. } = shown.site.clone();
    let Ok(places) = shown.places(&server).await else { return Sign::Nobody(port).response() };
    let names = Names { outside: place, port };
    // For as long as anything goes over this line, somebody is there.
    let until = async move {
        sent_away(server, visitor).await;
        drop(shown);
    };
    match passing::ask(&places, &names, request, until).await {
        Ok(answer) => answer,
        Err(Silence::Nobody) => Sign::Nobody(port).response(),
        Err(Silence::Strange) => Sign::NoSite(port).response(),
    }
}

/// Changes the ticket for a cookie. Both are good for one browser.
fn enter(server: &Server, headers: &HeaderMap, ticket: &str) -> Response {
    let ticket = locked(&server.sites.tickets).remove(&hash(ticket));
    let good = ticket.filter(|ticket| ticket.made.elapsed() < TICKET_LIVES && ticket.site.visitor.may_stay(server));
    let Some(Ticket { site, way, .. }) = good else { return Sign::Closed.response() };
    let (token, name, before) = (secret(), site.name(), cookie(headers));
    let shown = Shown { site, used: Mutex::new(Instant::now()), told: Mutex::default(), places: Default::default() };
    let mut all = locked(&server.sites.shown);
    if let Some((older, _)) = &before {
        all.remove(&hash(older));
    }
    all.insert(hash(&token), Arc::new(shown));
    drop(all);
    let mut answer = StatusCode::SEE_OTHER.into_response();
    let headers = answer.headers_mut();
    let cookie = format!("{COOKIE}={token}-{name}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000");
    headers.insert(header::SET_COOKIE, HeaderValue::from_str(&cookie).expect("only letters"));
    headers.insert(header::LOCATION, HeaderValue::from_str(&way).unwrap_or(HeaderValue::from_static("/")));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if before.is_some_and(|(_, before)| before != name) {
        // What the last site has left at this address in this browser would answer in the place of the new one: a worker, or what it has stored.
        headers.insert("clear-site-data", HeaderValue::from_static("\"storage\""));
    }
    answer
}

impl Shown {
    fn is_used(&self, server: &Server) {
        *locked(&self.used) = Instant::now();
        let mut told = locked(&self.told);
        if told.is_none_or(|told| told.elapsed() >= IN_USE) {
            *told = Some(Instant::now());
            let _ = server.core.seen_device(&self.site.visitor.device);
        }
    }

    /// Where the site is right now. Whoever has taken its port meanwhile is somebody else.
    async fn places(&self, server: &Server) -> Result<Vec<SocketAddr>> {
        let mut known = self.places.lock().await;
        if let Some((_, places)) = known.as_ref().filter(|(looked, _)| looked.elapsed() < LOOK) {
            return Ok(places.clone());
        }
        *known = None;
        let places = server.core.places_of_site(&self.site.project, self.site.port).await?;
        *known = Some((Instant::now(), places.clone()));
        Ok(places)
    }
}

/// Comes when this device may not be here any more, in the middle of a page as well.
async fn sent_away(server: Arc<Server>, visitor: Visitor) {
    let mut cut = server.cut.subscribe();
    while !matches!(cut.recv().await, Err(RecvError::Closed)) && visitor.may_stay(&server) {}
    ready(()).await;
}

/// What a browser reads instead of a site.
enum Sign {
    /// It has no ticket, or an old one.
    Closed,
    Nobody(u16),
    NoSite(u16),
}

impl Sign {
    fn response(self) -> Response {
        let (status, title, words, comes_back) = match self {
            Self::Closed => (
                StatusCode::UNAUTHORIZED,
                word!("Этот сайт открывается из Горыныча", "This site opens from Gorynych"),
                word!(
                    "Нажми там на его адрес ещё раз: так Горыныч узнаёт, что это ты.",
                    "Press its address there once more: this is how Gorynych knows that it is you."
                )
                .to_owned(),
                false,
            ),
            Self::Nobody(port) => (
                StatusCode::BAD_GATEWAY,
                word!("Сайт сейчас не работает", "The site is not running right now"),
                say!(
                    "На localhost:{port} никто не отвечает. Его можно запустить во вкладке «Серверы» рядом с чатом, а эта страница откроется сама.",
                    "Nobody answers at localhost:{port}. It can be started under “Servers” beside the chat, and this page will open by itself."
                ),
                true,
            ),
            Self::NoSite(port) => (
                StatusCode::BAD_GATEWAY,
                word!("Здесь нет сайта", "There is no site here"),
                say!(
                    "На localhost:{port} кто-то отвечает, но не так, как отвечают сайты.",
                    "Somebody answers at localhost:{port}, but not in the way that sites do."
                ),
                false,
            ),
        };
        plain::sign(status, title, &words, comes_back)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_way_never_leads_to_another_site() {
        for way in ["/", "/shop?page=2#top", "/a//b"] {
            assert_eq!(within(way), way);
        }
        for way in
            ["", "shop", "//evil.example", "/\\evil.example", "https://evil.example", "/a\r\nSet-Cookie: x=1", "/ю"]
        {
            assert_eq!(within(way), "/", "{way}");
        }
    }

    #[test]
    fn the_port_is_the_one_that_the_helper_opens() {
        let program = include_str!("../../../helpers/tunnel/sites.go");
        assert!(program.contains(&format!("const portOfSites = \":{PORT}\"")));
    }
}
