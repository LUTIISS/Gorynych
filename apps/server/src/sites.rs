//! A site that runs on this Mac, seen on a phone. Its server listens to this Mac alone, and on a phone `localhost` is the phone. So while somebody looks
//! at one, our address has a second port (`helpers/tunnel/sites.go`), and here what comes there is led to that server (`passing.rs`). When nobody
//! has looked for an hour, the port is closed again.
//!
//! What a site shows was written by somebody else, so it never stands at the address of our page, where it could speak with the service. It is
//! reached with a cookie of its own, given for a ticket that our page has asked for, and neither of the two opens anything else. It leads to
//! servers and containers of one project, those that the tab beside the chat shows, and to nothing else that listens on this Mac.
//!
//! A site wants to begin at the root of its address, and there is one address. So a browser sees one of them at a time, and a tab that was left open
//! with the one before asks the next one.

use std::collections::HashMap;
use std::convert::Infallible;
use std::net::SocketAddr;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::Duration;

use anyhow::{Context as _, Result};
use axum::Json;
use axum::body::Body;
use axum::extract::{Extension, State};
use axum::http::{HeaderMap, HeaderValue, Request, StatusCode, header};
use axum::response::{IntoResponse as _, Response};
use gorynych_core::servers::Silent;
use gorynych_core::{say, word};
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::rt::{TokioExecutor, TokioIo};
use hyper_util::server::conn::auto;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::UnixListener;
use tokio::sync::broadcast::error::RecvError;
use tokio::sync::{Notify, oneshot};
use tokio::time::Instant;

use crate::Server;
use crate::api::Refused;
use crate::face::Place;
use crate::guard::{Visitor, cookies, hash, may_stay, seconds, secret};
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
/// A site needs an end of its own: a cookie that somebody has copied must not live for as long as the device does.
const LONGEST: i64 = 24 * 60 * 60;
/// So often it is looked up whether that port still belongs to the project. It takes some hundredths of a second.
const LOOK: Duration = Duration::from_secs(10);
/// Nobody waits longer for that. Docker needs seconds, and for a minute at most the site is where it was before.
const A_MOMENT: Duration = Duration::from_millis(500);
const STALE: Duration = Duration::from_secs(60);
/// A page whose server has ended asks for all of its files and once a second whether it is back. A no is good for so long.
const NOBODY: Duration = Duration::from_secs(3);
/// So many files a browser gets at the same time over one line.
const AT_ONCE: u32 = 100;
/// Whoever is nobody here has so long to take the answer.
const FOR_A_STRANGER: Duration = Duration::from_secs(10);
/// The device is in use, also while it only looks at a site.
const IN_USE: Duration = Duration::from_secs(30);

#[derive(Clone)]
struct Site {
    /// The one that has asked for it, whatever its cookie is by now.
    device: String,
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
    /// By the clock of the world: a Mac that sleeps does not count the seconds.
    given: i64,
    used: Mutex<Instant>,
    told: Mutex<Option<Instant>>,
    places: Arc<Places>,
}

/// Where a site was found, and since when that is known. Whoever asks at the same time waits for one answer, also when it is a no.
#[derive(Default)]
struct Places {
    known: tokio::sync::Mutex<Option<(Instant, Option<Vec<SocketAddr>>)>>,
    is_looking: AtomicBool,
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
        // The tickets first, and let go of: whoever comes in with one holds the others until the site is among them (`enter`).
        let has_tickets = !locked(&self.tickets).is_empty();
        has_tickets || !locked(&self.shown).is_empty()
    }

    fn pace(&self) -> Duration {
        *self.pace.get_or_init(|| Duration::from_secs(60))
    }

    fn forget_unused(&self, server: &Server) {
        locked(&self.tickets).retain(|_, ticket| ticket.made.elapsed() < TICKET_LIVES);
        // Whoever has a line open is there, and holds it.
        locked(&self.shown).retain(|_, shown| {
            let is_used = Arc::strong_count(shown) > 1 || locked(&shown.used).elapsed() < UNUSED;
            is_used && shown.may_stay(server)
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
    // Before it is opened: that may take longer than anybody waits here, and then nobody else would close it.
    if !std::mem::replace(&mut *is_seen_to, true) {
        tokio::spawn(close_when_nobody_looks(server.clone()));
    }
    server.turn_sites(true).await?;
    let ticket = secret();
    let site = Site { device: visitor.device, project, port };
    let ours = Ticket { site, way: within(&way).to_owned(), made: Instant::now() };
    locked(&server.sites.tickets).insert(hash(&ticket), ours);
    Ok(Json(json!({ "url": format!("{}{ENTER}?{ticket}", outside(&place)) })))
}

async fn close_when_nobody_looks(server: Arc<Server>) {
    let mut now_and_then = tokio::time::interval(server.sites.pace());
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
        tokio::spawn(serve(line, server.clone()));
    }
}

/// Who is at the other end of a line. What a stranger does not take stays in the memory of this Mac, and he can ask for a hundred things at once.
#[derive(Default)]
struct Line {
    is_known: AtomicBool,
    is_a_stranger: Notify,
}

async fn serve(line: impl AsyncRead + AsyncWrite + Send + Unpin + 'static, server: Arc<Server>) {
    let who = Arc::new(Line::default());
    let asks = who.clone();
    let answer = service_fn(move |request: Request<Incoming>| {
        let (server, who) = (server.clone(), asks.clone());
        async move {
            let mut request = request.map(Body::new);
            request.extensions_mut().insert(who.clone());
            let said = answer(server, request).await;
            // A browser that is known may ask for something without its cookie, and its line goes on.
            if !who.is_known.load(Ordering::Relaxed) {
                who.is_a_stranger.notify_one();
            }
            Ok::<_, Infallible>(said)
        }
    });
    let mut speech = auto::Builder::new(TokioExecutor::new());
    speech.http2().max_concurrent_streams(AT_ONCE);
    let mut goes_on = pin!(speech.serve_connection_with_upgrades(TokioIo::new(line), answer));
    tokio::select! {
        _ = goes_on.as_mut() => return,
        () = who.is_a_stranger.notified() => {}
    }
    goes_on.as_mut().graceful_shutdown();
    let _ = tokio::time::timeout(FOR_A_STRANGER, goes_on).await;
}

/// `TOKEN-NAME`: the name says which site it was good for, also when nobody here remembers it.
fn cookie(headers: &HeaderMap) -> Option<(String, String)> {
    let (_, whole) = cookies(headers).into_iter().find(|(name, _)| name == COOKIE)?;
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
    let line = request.extensions().get::<Arc<Line>>().cloned();
    let is_known = || line.iter().for_each(|line| line.is_known.store(true, Ordering::Relaxed));
    if request.uri().path() == ENTER {
        let led = enter(&server, request.headers(), request.uri().query().unwrap_or_default());
        if led.status() == StatusCode::SEE_OTHER {
            is_known();
        }
        return led;
    }
    let shown = cookie(request.headers())
        .and_then(|(token, _)| locked(&server.sites.shown).get(&hash(&token)).cloned())
        .filter(|shown| shown.may_stay(&server));
    let Some(shown) = shown else { return Sign::Closed.response() };
    // Before the site has thought about it, which may take longer than a stranger gets.
    is_known();
    // A worker of a site stays at this address when another one is seen there. It would answer in its place, and be handed its ticket.
    if request.headers().contains_key("service-worker") {
        return StatusCode::NOT_FOUND.into_response();
    }
    shown.is_used(&server);
    let port = shown.site.port;
    let Some(places) = shown.places(&server).await else { return Sign::Nobody(port).response() };
    let names = Names { outside: place, port };
    // For as long as anything goes over this line, somebody is there.
    let until = async move { sent_away(&server, &shown).await };
    match passing::ask(&places, &names, request, until).await {
        Ok(answer) => answer,
        Err(Silence::Nobody) => Sign::Nobody(port).response(),
        Err(Silence::Strange) => Sign::NoSite(port).response(),
    }
}

/// Changes the ticket for a cookie. Both are good for whoever has them: a page on the Home Screen opens a site in a browser that has nothing else.
fn enter(server: &Server, headers: &HeaderMap, ticket: &str) -> Response {
    let key = hash(ticket);
    // Asked before anything is held, because the store may be busy.
    let device = locked(&server.sites.tickets).get(&key).map(|ticket| ticket.site.device.clone());
    if !device.is_some_and(|device| may_stay(server, &device)) {
        locked(&server.sites.tickets).remove(&key);
        return Sign::Closed.response();
    }
    let (token, before) = (secret(), cookie(headers));
    let mut all = locked(&server.sites.shown);
    // From here on it is no ticket, and in a moment a site. Nobody is to find neither of them and close the port.
    let ticket = locked(&server.sites.tickets).remove(&key).filter(|ticket| ticket.made.elapsed() < TICKET_LIVES);
    let Some(Ticket { site, way, .. }) = ticket else { return Sign::Closed.response() };
    let name = site.name();
    if let Some((older, _)) = &before {
        all.remove(&hash(older));
    }
    let used = Mutex::new(Instant::now());
    let shown = Shown { site, given: seconds(), used, told: Mutex::default(), places: Arc::default() };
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
    fn may_stay(&self, server: &Server) -> bool {
        seconds() - self.given < LONGEST && may_stay(server, &self.site.device)
    }

    fn is_used(&self, server: &Server) {
        *locked(&self.used) = Instant::now();
        let mut told = locked(&self.told);
        if told.is_none_or(|told| told.elapsed() >= IN_USE) {
            *told = Some(Instant::now());
            let _ = server.core.seen_device(&self.site.device);
        }
    }

    /// Where the site is right now. Whoever has taken its port meanwhile is somebody else.
    async fn places(&self, server: &Server) -> Option<Vec<SocketAddr>> {
        let (core, site) = (server.core.clone(), self.site.clone());
        let look = move || {
            let (core, site) = (core.clone(), site.clone());
            async move { core.places_of_site(&site.project, site.port).await }
        };
        self.places.find(look).await
    }
}

impl Places {
    async fn find<L: Future<Output = Result<Vec<SocketAddr>>> + Send + 'static>(
        self: &Arc<Self>,
        look: impl Fn() -> L,
    ) -> Option<Vec<SocketAddr>> {
        let mut known = self.known.lock().await;
        let before = match &*known {
            Some((since, Some(places))) if since.elapsed() < LOOK => return Some(places.clone()),
            Some((since, None)) if since.elapsed() < NOBODY => return None,
            Some((since, Some(places))) if since.elapsed() < STALE => places.clone(),
            _ => {
                let places = look().await.ok();
                *known = Some((Instant::now(), places.clone()));
                return places;
            }
        };
        if self.is_looking.swap(true, Ordering::Relaxed) {
            return Some(before);
        }
        let (tell, told) = oneshot::channel();
        let (own, asked) = (self.clone(), look());
        tokio::spawn(async move {
            let found = asked.await;
            // Docker says nothing for a while, and the site may be there all the same.
            if !found.as_ref().is_err_and(|problem| problem.is::<Silent>()) {
                let found = found.ok();
                let _ = tell.send(found.clone());
                *own.known.lock().await = Some((Instant::now(), found));
            }
            own.is_looking.store(false, Ordering::Relaxed);
        });
        // For a server that is a moment. Docker needs longer, and until then the site is where it was.
        match tokio::time::timeout(A_MOMENT, told).await {
            Ok(Ok(found)) => found,
            _ => Some(before),
        }
    }
}

/// Comes when this device may not be here any more, in the middle of a page as well. Somebody may have been taken off while the site was thinking,
/// before anybody listened here, so that is looked at first. And nobody says a word when a face is due.
async fn sent_away(server: &Server, shown: &Shown) {
    let mut cut = server.cut.subscribe();
    let mut now_and_then = tokio::time::interval(server.sites.pace());
    while shown.may_stay(server) {
        tokio::select! {
            gone = cut.recv() => if matches!(gone, Err(RecvError::Closed)) { return },
            _ = now_and_then.tick() => {}
        }
    }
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
    use anyhow::bail;
    use gorynych_core::{Core, Paths};
    use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};

    use super::*;

    const HERE: ([u8; 4], u16) = ([127, 0, 0, 1], 5173);

    /// A service with a phone that is in, and a site that it may see.
    fn desk() -> (tempfile::TempDir, Arc<Server>, Site) {
        let dir = tempfile::tempdir().unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        core.add_link("code", i64::MAX, None).unwrap();
        let (device, _) = core.connect_device("code", "iPhone", "token").unwrap().unwrap();
        core.add_passkey("key", b"key", 0).unwrap();
        core.prove_device(&device, "key", None).unwrap();
        let server = Server::new(core, 8800, Some("https://mac.example"));
        (dir, server, Site { device, project: "p".into(), port: HERE.1 })
    }

    async fn asks(server: &Arc<Server>, cookie: &str) -> StatusCode {
        // The site itself is never reached here: a worker is refused right before that.
        let request = Request::get("/").header("host", "mac.example:8443").header("service-worker", "script");
        answer(server.clone(), request.header("cookie", cookie).body(Body::empty()).unwrap()).await.status()
    }

    #[tokio::test]
    async fn a_site_is_seen_for_a_day_at_most_and_leaves_no_worker_behind() {
        let (_dir, server, site) = desk();
        for (age, status) in [(0, StatusCode::NOT_FOUND), (LONGEST, StatusCode::UNAUTHORIZED)] {
            let (given, used) = (seconds() - age, Mutex::new(Instant::now()));
            let shown = Shown { site: site.clone(), given, used, told: Mutex::default(), places: Arc::default() };
            locked(&server.sites.shown).insert(hash("token"), Arc::new(shown));
            assert_eq!(asks(&server, "__Host-gorynych-site=token-x").await, status);
            server.sites.forget_unused(&server);
            assert_eq!(server.sites.are_shown(), age == 0);
        }
    }

    /// The one who closes the port looks for a ticket or a site, and there is always one of the two.
    #[tokio::test]
    async fn whoever_comes_in_with_a_ticket_has_a_site_before_the_ticket_is_gone() {
        let (_dir, server, site) = desk();
        let ticket = Ticket { site, way: "/".into(), made: Instant::now() };
        locked(&server.sites.tickets).insert(hash("ticket"), ticket);
        let held = locked(&server.sites.shown);
        let own = server.clone();
        let comes = std::thread::spawn(move || enter(&own, &HeaderMap::new(), "ticket").status());
        std::thread::sleep(Duration::from_millis(100));
        assert_eq!(locked(&server.sites.tickets).len(), 1, "neither of them, and the port would be closed");
        drop(held);
        assert_eq!(comes.join().unwrap(), StatusCode::SEE_OTHER);
        assert!(server.sites.are_shown() && locked(&server.sites.tickets).is_empty());
    }

    #[tokio::test]
    async fn a_stranger_gets_one_answer_and_whoever_has_a_ticket_keeps_the_line() {
        let (_dir, server, site) = desk();
        let ticket = Ticket { site, way: "/".into(), made: Instant::now() };
        locked(&server.sites.tickets).insert(hash("ticket"), ticket);
        for (way, status, ends) in [("/", "401", true), ("/.gorynych?ticket", "303", false)] {
            let (mut far, near) = tokio::io::duplex(1 << 16);
            tokio::spawn(serve(near, server.clone()));
            far.write_all(format!("GET {way} HTTP/1.1\r\nHost: mac.example:8443\r\n\r\n").as_bytes()).await.unwrap();
            let mut heard = Vec::new();
            let end = tokio::time::timeout(Duration::from_millis(700), far.read_to_end(&mut heard)).await;
            assert_eq!(end.is_ok(), ends, "{way}");
            assert!(heard.starts_with(format!("HTTP/1.1 {status}").as_bytes()), "{}", String::from_utf8_lossy(&heard));
        }
    }

    /// Looks as it is told, and counts.
    struct Mac(Arc<Mutex<usize>>, Duration, fn() -> Result<Vec<SocketAddr>>);

    impl Mac {
        async fn is_asked(&self, places: &Arc<Places>) -> Option<Vec<SocketAddr>> {
            let Self(count, takes, says) = self;
            let look = || {
                *locked(count) += 1;
                let (takes, says) = (*takes, *says);
                async move {
                    tokio::time::sleep(takes).await;
                    says()
                }
            };
            places.find(look).await
        }
    }

    #[tokio::test(start_paused = true)]
    async fn whoever_asks_for_a_site_that_is_gone_waits_for_one_look_all_together() {
        let mac = Mac(Arc::default(), Duration::from_secs(1), || bail!("nobody"));
        let places = Arc::default();
        let (began, twenty) = (Instant::now(), futures_util::future::join_all((0..20).map(|_| mac.is_asked(&places))));
        assert!(twenty.await.iter().all(Option::is_none));
        assert_eq!((*locked(&mac.0), began.elapsed()), (1, Duration::from_secs(1)));
        tokio::time::sleep(NOBODY).await;
        assert!(mac.is_asked(&places).await.is_none());
        assert_eq!(*locked(&mac.0), 2, "it may be back");
    }

    #[tokio::test(start_paused = true)]
    async fn a_slow_docker_holds_up_nobody_and_one_that_is_silent_closes_no_site() {
        let here = || Ok(vec![SocketAddr::from(HERE)]);
        let places = Arc::default();
        let first = Mac(Arc::default(), Duration::ZERO, here).is_asked(&places).await;
        // It takes longer than a moment, and says in the end that it does not know.
        let silent = Mac(Arc::default(), Duration::from_secs(12), || bail!(Silent));
        for _ in 0..5 {
            tokio::time::sleep(LOOK).await;
            let began = Instant::now();
            assert_eq!(silent.is_asked(&places).await, first);
            assert!(began.elapsed() <= A_MOMENT);
        }
        tokio::time::sleep(STALE).await;
        assert_eq!(silent.is_asked(&places).await, None, "not for ever");
    }

    /// Whoever takes a port that was given up is somebody else.
    #[tokio::test(start_paused = true)]
    async fn when_the_server_has_ended_its_port_is_not_asked_any_more() {
        let places = Arc::default();
        assert!(Mac(Arc::default(), Duration::ZERO, || Ok(Vec::new())).is_asked(&places).await.is_some());
        tokio::time::sleep(LOOK).await;
        let ended = Mac(Arc::default(), Duration::from_millis(100), || bail!("nobody"));
        assert_eq!(ended.is_asked(&places).await, None);
    }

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
