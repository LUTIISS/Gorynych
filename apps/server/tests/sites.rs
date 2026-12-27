//! A site that runs on this Mac, seen on a phone: what leads there, what does not, and what the site hears of us. Only macOS tells which program has a
//! port, so all of it is tested there. What goes over the line is tested beside the code as well (`passing.rs`).
#![cfg(target_os = "macos")]

use std::os::unix::process::CommandExt as _;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, Request, StatusCode};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::{Core, Paths};
use gorynych_server::{Door, Server, new_link, router, sites};
use http_body_util::BodyExt as _;
use hyper_util::rt::{TokioExecutor, TokioIo};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{UnixListener, UnixStream};
use tokio::test;
use tower::util::ServiceExt as _;

#[allow(dead_code)]
#[path = "phone/mod.rs"]
mod phone;
use phone::{Phone, client};

const OUTSIDE: &str = "hq.example.com";
const ORIGIN: &str = "https://hq.example.com";
const AT_THE_SITE: &str = "hq.example.com:8443";

/// A server that somebody has started in the folder of a project.
struct Site {
    child: Child,
    port: u16,
}

impl Site {
    fn start(folder: &std::path::Path) -> Self {
        std::fs::create_dir_all(folder).unwrap();
        let _ = std::fs::remove_file(folder.join("port"));
        let mut run = Command::new(gorynych_stand_in::install().join("claude"));
        run.arg0("vite").arg("serves").current_dir(folder).env("STAND_IN_AS", "claude").stdout(Stdio::null());
        let mut site = Self { child: run.spawn().unwrap(), port: 0 };
        while site.port == 0 {
            std::thread::sleep(Duration::from_millis(10));
            site.port = std::fs::read_to_string(folder.join("port")).unwrap_or_default().parse().unwrap_or_default();
        }
        site
    }
}

impl Drop for Site {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

struct Desk {
    server: Arc<Server>,
    core: Arc<Core>,
    outside: Router,
    project: String,
    folder: std::path::PathBuf,
    dir: tempfile::TempDir,
}

struct Said {
    status: StatusCode,
    headers: HeaderMap,
    text: String,
}

impl Said {
    fn json(&self) -> Value {
        serde_json::from_str(&self.text).unwrap_or_else(|_| panic!("{} {}", self.status, self.text))
    }

    fn header(&self, name: &str) -> Vec<&str> {
        self.headers.get_all(name).iter().map(|value| value.to_str().unwrap()).collect()
    }

    /// `name=value`, as a browser sends it back.
    fn cookie(&self) -> String {
        self.header("set-cookie")[0].split(';').next().unwrap().to_owned()
    }
}

/// As a browser sends it: a cookie may have any letters in it.
fn brought(cookie: &str) -> HeaderValue {
    HeaderValue::from_bytes(cookie.as_bytes()).unwrap()
}

async fn hear(answer: axum::response::Response) -> Said {
    let (parts, body) = answer.into_parts();
    let bytes = body.collect().await.unwrap().to_bytes();
    Said { status: parts.status, headers: parts.headers, text: String::from_utf8_lossy(&bytes).into_owned() }
}

impl Desk {
    fn new() -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Магазин");
        std::fs::create_dir(&folder).unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        let server = Server::new(core.clone(), 8800, Some(ORIGIN));
        server.sites.hurry(Duration::from_millis(50));
        Self { outside: router(server.clone(), Door::Outside), server, core, project, folder, dir }
    }

    async fn post(&self, cookie: &str, path: &str, body: Value) -> Said {
        let request = Request::post(path).header("host", OUTSIDE).header("origin", ORIGIN);
        let request = request.header("cookie", brought(cookie));
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        hear(self.outside.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap()).await
    }

    /// A phone that has come in by a link and has shown its face.
    async fn phone(&self, seed: u8) -> String {
        let (url, _) = new_link("http://x", |code, ends| self.core.add_link(code, ends, None)).unwrap();
        let code = url.split_once('#').unwrap().1;
        let cookie = self.post("", "/api/pair", json!({ "code": code, "name": "iPhone" })).await.cookie();
        let asked = self.post(&cookie, "/api/face/new", json!({})).await.json();
        let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), ORIGIN);
        let attestation = BASE64.encode(Phone::new(seed).attestation(OUTSIDE));
        let key = json!({ "client": BASE64.encode(words), "attestation": attestation });
        assert_eq!(self.post(&cookie, "/api/face/new/done", key).await.status, StatusCode::OK);
        cookie
    }

    /// It shows its face once more, and gets another cookie for it.
    async fn shows_its_face(&self, cookie: &str, seed: u8) -> String {
        let asked = self.post(cookie, "/api/face", json!({})).await.json();
        let (phone, words) = (Phone::new(seed), client("webauthn.get", asked["challenge"].as_str().unwrap(), ORIGIN));
        let (data, signature) = phone.sign(&words, OUTSIDE);
        let [id, words, data, signature] = [&phone.id, &words, &data, &signature].map(|part| BASE64.encode(part));
        let face = json!({ "id": id, "client": words, "data": data, "signature": signature, "name": "iPhone" });
        self.post(cookie, "/api/face/done", face).await.cookie()
    }

    async fn is_taken_away(&self, cookie: &str) {
        let device = self.core.devices("").unwrap()[0].id.clone();
        let request =
            Request::delete(format!("/api/devices/{device}")).header("host", OUTSIDE).header("origin", ORIGIN);
        let request = request.header("cookie", cookie).header("x-gorynych", "1").body(Body::empty()).unwrap();
        assert!(self.outside.clone().oneshot(request).await.unwrap().status().is_success());
    }

    async fn wants(&self, cookie: &str, port: u16, way: &str) -> Said {
        self.post(cookie, "/api/sites", json!({ "project": self.project, "port": port, "way": way })).await
    }

    /// Something asked at the second port.
    async fn asks(&self, cookie: &str, way: &str) -> Said {
        let request = Request::get(way).header("host", AT_THE_SITE).header("cookie", brought(cookie));
        hear(sites::answer(self.server.clone(), request.body(Body::empty()).unwrap()).await).await
    }

    /// The way of a browser to a site: the cookie with which it is seen.
    async fn opens(&self, cookie: &str, port: u16) -> String {
        let said = self.wants(cookie, port, "/").await.json();
        let ticket = said["url"].as_str().unwrap().strip_prefix("https://hq.example.com:8443").unwrap().to_owned();
        self.asks("", &ticket).await.cookie()
    }

    /// The second port as the tunnel leads to it.
    fn door(&self) -> std::path::PathBuf {
        let door = self.dir.path().join("sites");
        tokio::spawn(sites::welcome(UnixListener::bind(&door).unwrap(), self.server.clone()));
        door
    }
}

#[test(flavor = "multi_thread")]
async fn a_phone_sees_a_site_of_this_mac_and_the_site_hears_nothing_of_ours() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder.join("web"));
    let phone = desk.phone(1).await;
    let said = desk.wants(&phone, site.port, "/shop?page=2").await.json();
    let url = said["url"].as_str().unwrap();
    let ticket = url.strip_prefix("https://hq.example.com:8443").unwrap();
    assert!(ticket.starts_with("/.gorynych?") && ticket.len() > 40, "{url}");

    // A browser that has nothing but the ticket: a page on the Home Screen may open another one for it.
    let led = desk.asks("", ticket).await;
    assert_eq!((led.status, led.header("location")), (StatusCode::SEE_OTHER, vec!["/shop?page=2"]));
    assert!(led.header("clear-site-data").is_empty(), "nothing was there before");
    let given = led.header("set-cookie")[0];
    for part in ["__Host-gorynych-site=", "; Path=/", "; Secure", "; HttpOnly", "; SameSite=Lax"] {
        assert!(given.contains(part), "{given}");
    }
    let sees = led.cookie();
    let seen = desk.asks(&format!("{phone}; {sees}; cart=3"), "/shop?page=2").await;
    let heard = seen.json();
    assert_eq!((seen.status, heard["way"].as_str()), (StatusCode::OK, Some("/shop?page=2")));
    assert_eq!(heard["headers"]["host"], json!(format!("localhost:{}", site.port)));
    assert_eq!(heard["headers"]["cookie"], "cart=3", "{heard}");
    assert_eq!(seen.header("set-cookie"), ["session=1; Path=/"], "a cookie of ours is nobody's to give");
    assert!(seen.header("clear-site-data").is_empty());
    assert_eq!(desk.asks(&sees, "/moved").await.header("location"), ["/there"]);

    // The ticket was good once, the cookie of our page opens nothing here, and that of the site nothing there.
    for (cookie, way) in [("", ticket), (phone.as_str(), "/shop"), ("", "/shop"), ("__Host-gorynych-site=x-y", "/")] {
        let said = desk.asks(cookie, way).await;
        assert_eq!(said.status, StatusCode::UNAUTHORIZED, "{cookie} {way}");
        assert!(said.text.contains("Этот сайт открывается из Горыныча"), "{}", said.text);
    }
    assert_eq!(desk.post(&sees, "/api/sites", json!({})).await.status, StatusCode::UNAUTHORIZED);
    // Under another name of this Mac nobody answers.
    let request = Request::get("/").header("host", OUTSIDE).header("cookie", &sees).body(Body::empty()).unwrap();
    assert_eq!(sites::answer(desk.server.clone(), request).await.status(), StatusCode::UNAUTHORIZED);
}

/// For cookies a browser does not look at the port, so a script of a site can put one beside ours, with a longer way or for the whole name.
#[test(flavor = "multi_thread")]
async fn a_cookie_that_a_site_has_put_beside_ours_shuts_nobody_out() {
    let desk = Desk::new();
    let phone = desk.phone(1).await;
    let token = phone.strip_prefix("__Host-gorynych=").expect("under such a name nobody else can give one");
    let is_in = async |cookie: &str| {
        let request = Request::get("/api/state").header("host", OUTSIDE).header("cookie", brought(cookie));
        let said = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        said.status() == StatusCode::OK
    };
    assert!(is_in(&phone).await && !is_in("gorynych=evil").await);
    assert!(is_in(&format!("gorynych=evil; {phone}")).await);
    // And what a script of the site asks our service itself is not even heard, though the browser brings the cookie for it.
    for (from, status) in
        [("same-origin", StatusCode::OK), ("same-site", StatusCode::FORBIDDEN), ("cross-site", StatusCode::FORBIDDEN)]
    {
        let request =
            Request::get("/api/state").header("host", OUTSIDE).header("cookie", &phone).header("sec-fetch-site", from);
        let said = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(said.status(), status, "{from}");
    }
    // Phones that were connected before have it under the older name, until they show their face the next time.
    assert!(is_in(&format!("gorynych=evil; gorynych={token}; gorynych=evil")).await);
    // All of them come in one line, and a site may use any letters.
    assert!(is_in(&format!("city=Москва; {phone}")).await, "and the face would not help");
    let site = Site::start(&desk.folder);
    let sees = desk.opens(&phone, site.port).await;
    let seen = desk.asks(&format!("city=Москва; {sees}"), "/").await;
    assert_eq!((seen.status, seen.json()["headers"]["cookie"].as_str()), (StatusCode::OK, Some("city=Москва")));
}

/// Our own service throws something away in a browser when a guest has gone. A site must not be able to ask for that.
#[test(flavor = "multi_thread")]
async fn a_site_does_not_have_our_page_thrown_away_and_with_too_many_cookies_only_those_go() {
    let desk = Desk::new();
    let phone = desk.phone(1).await;
    let hello = async |cookie: &str| {
        let request = Request::get("/api/hello").header("host", OUTSIDE).header("cookie", cookie);
        hear(desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap()).await
    };
    let beside = hello(&format!("gorynych=guest-x; {phone}")).await;
    assert_eq!((&beside.json()["connected"], beside.header("clear-site-data").len()), (&json!(true), 0));
    // On the computer of somebody else nothing stays.
    let gone = hello("__Host-gorynych=guest-x").await;
    assert_eq!(gone.header("clear-site-data"), ["\"cache\", \"cookies\", \"storage\""]);

    let many: String = (0..20).map(|number| format!("c{number}={}; ", "x".repeat(4000))).collect();
    let said = hello(&format!("{many}{phone}")).await;
    assert_eq!((said.status, said.header("clear-site-data")), (StatusCode::OK, vec!["\"cookies\""]));
}

/// The person looks at a site, says something in between that needs the face, and comes back to it.
#[test(flavor = "multi_thread")]
async fn a_site_stays_open_when_the_face_is_shown_once_more() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    let phone = desk.phone(1).await;
    let sees = desk.opens(&phone, site.port).await;
    let anew = desk.shows_its_face(&phone, 1).await;
    assert_ne!(anew, phone);
    assert_eq!(desk.asks(&sees, "/").await.status, StatusCode::OK);
    desk.is_taken_away(&anew).await;
    assert_eq!(desk.asks(&sees, "/").await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn no_line_outlives_the_phone_whether_the_site_was_still_thinking_or_a_face_is_due() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    let (phone, door) = (desk.phone(1).await, desk.door());
    let sees = desk.opens(&phone, site.port).await;
    let (thinks, disk) = (desk.folder.join("thinks"), desk.dir.path().join("data/gorynych.db"));
    let open = async |way: &str, more: &str| {
        let mut line = UnixStream::connect(&door).await.unwrap();
        let words = format!("GET {way} HTTP/1.1\r\nHost: {AT_THE_SITE}\r\nCookie: {sees}\r\n{more}\r\n");
        line.write_all(words.as_bytes()).await.unwrap();
        line
    };
    let ends = async |mut line: UnixStream| {
        let mut heard = vec![0; 4096];
        let end = async {
            loop {
                let read = line.read(&mut heard).await.unwrap_or(0);
                if read == 0 || heard[..read].ends_with(b"\r\n0\r\n\r\n") {
                    return;
                }
                // Whoever is still there gives back what comes.
                let _ = line.write_all(b"are you there?").await;
            }
        };
        tokio::time::timeout(Duration::from_secs(5), end).await.expect("it hears the site still");
    };
    // Nobody is disconnected when a day is over. It is only not the same day any more.
    let socket = open("/socket", "Connection: Upgrade\r\nUpgrade: websocket\r\n").await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    let later = |seconds: i64| {
        let store = rusqlite::Connection::open(&disk).unwrap();
        store.busy_timeout(Duration::from_secs(5)).unwrap();
        store.execute("UPDATE device SET proven = proven - ?1, used = used - ?1", [seconds]).unwrap();
    };
    later(25 * 3600);
    ends(socket).await;
    later(-25 * 3600);

    let sees_again = desk.opens(&phone, site.port).await;
    assert_eq!(desk.asks(&sees_again, "/").await.status, StatusCode::OK);
    std::fs::write(&thinks, "").unwrap();
    let mut line = UnixStream::connect(&door).await.unwrap();
    let words = format!("GET /forever HTTP/1.1\r\nHost: {AT_THE_SITE}\r\nCookie: {sees_again}\r\n\r\n");
    line.write_all(words.as_bytes()).await.unwrap();
    tokio::time::sleep(Duration::from_millis(300)).await;
    desk.is_taken_away(&phone).await;
    std::fs::remove_file(&thinks).unwrap();
    ends(line).await;
}

#[test(flavor = "multi_thread")]
async fn only_what_runs_for_a_project_is_shown_and_only_to_a_device_of_the_person() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    let elsewhere = Site::start(&desk.dir.path().join("другая папка"));
    let phone = desk.phone(1).await;
    let refused = desk.wants(&phone, elsewhere.port, "/").await;
    assert!(refused.text.contains("ничего не работает"), "{}", refused.text);
    assert_eq!(desk.wants("", site.port, "/").await.status, StatusCode::UNAUTHORIZED);
    // Whoever sits at the Mac opens it at its own address.
    let window = desk.server.window_key().unwrap();
    let request = Request::post("/api/sites").header("host", "127.0.0.1:8800").header("user-agent", window);
    let request = request.header("x-gorynych", "1").header("content-type", "application/json");
    let wanted = json!({ "project": desk.project, "port": site.port }).to_string();
    let home = router(desk.server.clone(), Door::Home);
    let said = hear(home.oneshot(request.body(Body::from(wanted)).unwrap()).await.unwrap()).await;
    assert!(!said.status.is_success() && said.text.contains("по своему адресу"), "{}", said.text);

    let sees = desk.opens(&phone, site.port).await;
    assert_eq!(desk.asks(&sees, "/").await.status, StatusCode::OK);
    std::fs::write(desk.folder.join("no-site"), "").unwrap();
    let said = desk.asks(&sees, "/").await;
    assert!(said.status == StatusCode::BAD_GATEWAY && said.text.contains("Здесь нет сайта"), "{}", said.text);
    drop(site);
    let said = desk.asks(&sees, "/").await;
    assert!(said.status == StatusCode::BAD_GATEWAY && said.text.contains("Сайт сейчас не работает"), "{}", said.text);
    assert!(said.text.contains("http-equiv=\"refresh\""), "it opens by itself when the server is back");
}

#[test(flavor = "multi_thread")]
async fn another_site_in_the_same_browser_finds_nothing_of_the_last_one() {
    let desk = Desk::new();
    let [shop, docs] = ["shop", "docs"].map(|name| Site::start(&desk.folder.join(name)));
    let phone = desk.phone(1).await;
    let shows = desk.opens(&phone, shop.port).await;
    let goes = |port, shows: String| {
        let (desk, phone) = (&desk, &phone);
        async move {
            let said = desk.wants(phone, port, "/").await.json();
            let ticket = said["url"].as_str().unwrap().split_once(":8443").unwrap().1.to_owned();
            desk.asks(&shows, &ticket).await
        }
    };
    let again = goes(shop.port, shows.clone()).await;
    assert!(again.header("clear-site-data").is_empty(), "it is the same one");
    let other = goes(docs.port, again.cookie()).await;
    assert_eq!(other.header("clear-site-data"), ["\"storage\""], "a worker of the last one would answer for it");
    assert_eq!(
        desk.asks(&other.cookie(), "/").await.json()["headers"]["host"],
        json!(format!("localhost:{}", docs.port))
    );
    assert_eq!(desk.asks(&again.cookie(), "/").await.status, StatusCode::UNAUTHORIZED, "one at a time");
}

#[test(flavor = "multi_thread")]
async fn a_live_page_speaks_both_ways_and_falls_silent_when_the_device_is_taken_away() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    let (phone, door) = (desk.phone(1).await, desk.door());
    let sees = desk.opens(&phone, site.port).await;
    let speak = |way: &str, more: &str| {
        format!("GET {way} HTTP/1.1\r\nHost: {AT_THE_SITE}\r\nCookie: {sees}\r\n{more}\r\n").into_bytes()
    };
    let mut line = UnixStream::connect(&door).await.unwrap();
    line.write_all(&speak("/socket", "Connection: Upgrade\r\nUpgrade: websocket\r\n")).await.unwrap();
    let mut heard = vec![0; 4096];
    let read = line.read(&mut heard).await.unwrap();
    let said = String::from_utf8_lossy(&heard[..read]).to_lowercase();
    assert!(said.starts_with("http/1.1 101") && said.contains("upgrade: websocket"), "{said}");
    for word in ["hot", "reload"] {
        line.write_all(word.as_bytes()).await.unwrap();
        let read = line.read(&mut heard).await.unwrap();
        assert_eq!(&heard[..read], word.as_bytes());
    }
    let mut endless = UnixStream::connect(&door).await.unwrap();
    endless.write_all(&speak("/forever", "")).await.unwrap();
    assert!(endless.read(&mut heard).await.unwrap() > 0);

    desk.is_taken_away(&phone).await;
    let ends = async {
        while line.read(&mut heard).await.is_ok_and(|read| read > 0) {}
        // The line itself may stay, and what was endless has an end.
        let mut last = Vec::new();
        while !last.ends_with(b"0\r\n\r\n") {
            let read = endless.read(&mut heard).await.unwrap();
            assert!(read > 0);
            last.extend_from_slice(&heard[..read]);
        }
    };
    tokio::time::timeout(Duration::from_secs(5), ends).await.expect("it hears the site still");
    assert_eq!(desk.asks(&sees, "/").await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn a_browser_asks_for_everything_over_one_line() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    let (phone, door) = (desk.phone(1).await, desk.door());
    let sees = desk.opens(&phone, site.port).await;
    let line = TokioIo::new(UnixStream::connect(&door).await.unwrap());
    let (sender, line) = hyper::client::conn::http2::handshake(TokioExecutor::new(), line).await.unwrap();
    tokio::spawn(line);
    let ask = |way: &'static str| {
        let mut sender = sender.clone();
        // Safari sends every cookie apart from the others.
        let request =
            Request::post(format!("https://{AT_THE_SITE}{way}")).header("cookie", "cart=3").header("cookie", &sees);
        let request = request.body(Body::from("пять")).unwrap();
        async move {
            let answer = sender.send_request(request).await.unwrap();
            let bytes = answer.into_body().collect().await.unwrap().to_bytes();
            serde_json::from_slice::<Value>(&bytes).unwrap()
        }
    };
    let (one, other) = tokio::join!(ask("/a"), ask("/b"));
    for (heard, way) in [(one, "/a"), (other, "/b")] {
        assert_eq!((heard["way"].as_str(), heard["method"].as_str()), (Some(way), Some("POST")));
        assert_eq!((heard["body"].as_str(), heard["headers"]["cookie"].as_str()), (Some("пять"), Some("cart=3")));
        assert_eq!(heard["headers"]["host"], json!(format!("localhost:{}", site.port)));
    }
    // The door of our page does not speak like that: there nobody is known without a name.
    let request = Request::get(format!("{ORIGIN}/api/hello")).version(axum::http::Version::HTTP_2);
    let request = request.header("cookie", &phone).body(Body::empty()).unwrap();
    assert_eq!(desk.outside.clone().oneshot(request).await.unwrap().status(), StatusCode::MISDIRECTED_REQUEST);
}

#[test(flavor = "multi_thread")]
async fn the_second_port_is_open_only_while_somebody_looks() {
    let desk = Desk::new();
    let site = Site::start(&desk.folder);
    desk.server.open_outside_again();
    let node = desk.dir.path().join("data/outside/node");
    std::fs::create_dir_all(&node).unwrap();
    std::fs::write(node.join("signed-in"), "").unwrap();
    desk.server.open_outside().unwrap();
    let said = || std::fs::read_to_string(node.join("sites")).unwrap_or_default();
    // The pretended tunnel has an address of its own.
    let place = "https://gorynych.example.ts.net";
    let is_open = async {
        while !serde_json::to_string(&desk.server.outside()).unwrap().contains("\"open\"") {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), is_open).await.unwrap();
    assert_eq!(said(), "", "nobody has wanted to see a site");

    let far = |cookie: String, path: &'static str, body: Value| {
        let door = desk.outside.clone();
        async move {
            let host = place.strip_prefix("https://").unwrap();
            let request = Request::post(path).header("host", host).header("origin", place).header("cookie", cookie);
            let request = request.header("x-gorynych", "1").header("content-type", "application/json");
            hear(door.oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap()).await
        }
    };
    let (url, _) = new_link("http://x", |code, ends| desk.core.add_link(code, ends, None)).unwrap();
    let code = url.split_once('#').unwrap().1;
    let phone = far(String::new(), "/api/pair", json!({ "code": code, "name": "iPhone" })).await.cookie();
    let asked = far(phone.clone(), "/api/face/new", json!({})).await.json();
    let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), place);
    let attestation = BASE64.encode(Phone::new(1).attestation(place.strip_prefix("https://").unwrap()));
    let key = json!({ "client": BASE64.encode(words), "attestation": attestation });
    assert_eq!(far(phone.clone(), "/api/face/new/done", key).await.status, StatusCode::OK);

    let wanted = json!({ "project": desk.project, "port": site.port });
    std::fs::write(node.join("one-port-only"), "").unwrap();
    let refused = far(phone.clone(), "/api/sites", wanted.clone()).await;
    assert!(refused.text.contains("port 8443 is not allowed"), "{}", refused.text);
    // It may still open when nobody waits for it any more, so somebody sees to it that it is closed.
    let is_closed = async {
        while said() != "no sites" {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(5), is_closed).await.expect("nobody would ever close it");
    std::fs::remove_file(node.join("one-port-only")).unwrap();
    let said_url = far(phone.clone(), "/api/sites", wanted).await.json();
    assert!(
        said_url["url"].as_str().unwrap().starts_with("https://gorynych.example.ts.net:8443/.gorynych?"),
        "{said_url}"
    );
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(said(), "sites", "the ticket is still good");

    let device = desk.core.devices("").unwrap()[0].id.clone();
    desk.core.remove_device(&device).unwrap();
    let ticket = said_url["url"].as_str().unwrap().strip_prefix("https://gorynych.example.ts.net:8443").unwrap();
    let request = Request::get(ticket).header("host", "gorynych.example.ts.net:8443").body(Body::empty()).unwrap();
    assert_eq!(sites::answer(desk.server.clone(), request).await.status(), StatusCode::UNAUTHORIZED);
    let is_closed = async {
        while said() != "no sites" {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(5), is_closed).await.expect("nobody looks, and it is open");
    desk.server.close_outside(false).unwrap();
}
