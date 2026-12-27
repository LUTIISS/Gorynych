//! One Gorynych in another, over real connections between two services with data of their own. The programs only pretend.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use axum::{Json, Router};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::model::{ChatChange, Member, Mode, NewMember, Push};
use gorynych_core::{Core, Paths};
use gorynych_server::news::{Can, Watch, Word};
use gorynych_server::{Door, Home, Server, Service, home_address, home_door, new_link, router};
use hmac::Hmac;
use http_body_util::BodyExt as _;
use p256::ecdsa::signature::Signer as _;
use p256::ecdsa::{Signature, SigningKey};
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::runtime::Runtime;
use tokio::test;
use tower::ServiceExt as _;

const PATIENCE: Duration = Duration::from_secs(20);

/// Everything of it runs on a runtime of its own, so that the app can be closed.
struct Mac {
    /// `None` while the app is closed.
    app: Option<(Runtime, Service)>,
    port: u16,
    page: Router,
    cookie: String,
    project: String,
    dir: tempfile::TempDir,
}

async fn app(paths: Paths, port: Option<u16>) -> (Runtime, Service) {
    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap();
    let starts = runtime.spawn(async move {
        let home = async {
            loop {
                match port {
                    None => return Home::anywhere().await.unwrap(),
                    // The app that was closed holds one of its two addresses for another moment.
                    Some(port) => match Home::at(port).await {
                        Ok(home) => return home,
                        Err(_) => tokio::time::sleep(Duration::from_millis(20)).await,
                    },
                }
            }
        };
        let home = tokio::time::timeout(PATIENCE, home).await.expect("its port is taken");
        Service::start(&paths, home, true).await.unwrap()
    });
    let service = starts.await.unwrap();
    (runtime, service)
}

struct Said {
    status: StatusCode,
    headers: axum::http::HeaderMap,
    bytes: Vec<u8>,
}

impl Said {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&self.bytes)))
    }
}

/// What a page hears, one after another.
struct Ear {
    body: Body,
    held: String,
}

impl Ear {
    async fn next(&mut self) -> Value {
        loop {
            if let Some((message, rest)) = self.held.split_once("\n\n") {
                let data = message.lines().find_map(|line| line.strip_prefix("data: ")).unwrap_or("-").to_owned();
                self.held = rest.to_owned();
                if data != "-" {
                    return serde_json::from_str(&data).unwrap();
                }
                continue;
            }
            let frame = self.body.frame().await.expect("the stream has ended").unwrap();
            self.held.push_str(std::str::from_utf8(frame.data_ref().unwrap()).unwrap());
        }
    }

    async fn until<T>(&mut self, what: &str, mut is_it: impl FnMut(&Value) -> Option<T>) -> T {
        let found = async {
            loop {
                if let Some(found) = is_it(&self.next().await) {
                    return found;
                }
            }
        };
        tokio::time::timeout(PATIENCE, found).await.unwrap_or_else(|_| panic!("{what} did not come"))
    }

    /// The other Mac as it is told of once it is in this state.
    async fn mac(&mut self, state: &str) -> Value {
        self.until(state, |push| (push["type"] == "mac" && push["mac"]["state"] == state).then(|| push["mac"].clone()))
            .await
    }
}

fn paths(dir: &tempfile::TempDir) -> Paths {
    Paths::new(dir.path().join("data"))
}

impl Mac {
    async fn new() -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Проект");
        std::fs::create_dir(&folder).unwrap();
        let (runtime, service) = app(paths(&dir), None).await;
        let project = service.server.core.add_project(folder.to_str().unwrap()).unwrap().id;
        let page = router(service.server.clone(), Door::Home);
        let port = service.port;
        let mut mac = Self { app: Some((runtime, service)), port, page, cookie: String::new(), project, dir };
        mac.opens_in_a_browser().await;
        mac
    }

    fn closes(&mut self) {
        // Nothing of it may hold on to its data, also not the page.
        self.page = Router::new();
        if let Some((runtime, service)) = self.app.take() {
            drop(service);
            runtime.shutdown_background();
        }
    }

    async fn opens_again(&mut self) {
        drop(self.their_port().await);
        let (runtime, service) = app(paths(&self.dir), Some(self.port)).await;
        self.page = router(service.server.clone(), Door::Home);
        self.app = Some((runtime, service));
        self.opens_in_a_browser().await;
    }

    /// As soon as the closed app has let go of it.
    async fn their_port(&self) -> tokio::net::TcpListener {
        let free = async {
            loop {
                match tokio::net::TcpListener::bind(("127.0.0.1", self.port)).await {
                    Ok(listener) => return listener,
                    Err(_) => tokio::time::sleep(Duration::from_millis(20)).await,
                }
            }
        };
        tokio::time::timeout(PATIENCE, free).await.unwrap()
    }

    fn core(&self) -> &Arc<Core> {
        &self.app.as_ref().unwrap().1.server.core
    }

    fn link(&self) -> (String, String) {
        new_link(&home_address(self.port), |code, ends| self.core().add_link(code, ends, None)).unwrap()
    }

    /// For another Mac.
    fn host(&self) -> String {
        format!("gorynych.localhost:{}", self.port)
    }

    /// For the browser of this one, which has another name to come in by after each start.
    fn home(&self) -> String {
        self.app.as_ref().unwrap().1.server.home().trim_start_matches("http://").to_owned()
    }

    /// A press in the menu of the app, and the browser is in.
    async fn opens_in_a_browser(&mut self) {
        let (link, _) = self.link();
        let paired = json!({ "code": link.split_once('#').unwrap().1, "name": "Chrome" });
        let said = self.send(Method::POST, "/api/pair", paired).await;
        let cookie = said.headers[header::SET_COOKIE].to_str().unwrap();
        self.cookie = cookie.split(';').next().unwrap().to_owned();
    }

    async fn send(&self, method: Method, path: &str, body: Value) -> Said {
        self.send_bytes(method, path, "application/json", body.to_string().into_bytes()).await
    }

    async fn send_bytes(&self, method: Method, path: &str, kind: &str, body: Vec<u8>) -> Said {
        let request = Request::builder().method(method).uri(path).header("host", self.home());
        let request = request.header("cookie", &self.cookie).header("x-gorynych", "1").header("content-type", kind);
        let answer = self.page.clone().oneshot(request.body(Body::from(body)).unwrap()).await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        let bytes = answer.into_body().collect().await.unwrap().to_bytes().to_vec();
        Said { status, headers, bytes }
    }

    async fn get(&self, path: &str) -> Value {
        self.send(Method::GET, path, Value::Null).await.json()
    }

    async fn hears(&self) -> Ear {
        let request = Request::get("/api/stream").header("host", self.home());
        let request = request.header("cookie", &self.cookie).body(Body::empty()).unwrap();
        Ear { body: self.page.clone().oneshot(request).await.unwrap().into_body(), held: String::new() }
    }

    fn chat(&self, title: &str) -> (String, Member) {
        let member =
            NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Program, role: None };
        let chat = self.core().create_chat(&self.project, &[member], None).unwrap();
        self.core().change_chat(&chat.id, &ChatChange { title: Some(title.into()), ..ChatChange::default() }).unwrap();
        (chat.id, chat.members[0].clone())
    }

    /// This Mac takes the other one in, as a person does it.
    async fn takes_in(&self, other: &Mac) -> String {
        let said = self.send(Method::POST, "/api/macs", json!({ "link": other.link().0 })).await;
        assert_eq!(said.status, StatusCode::OK, "{}", said.json());
        said.json()["id"].as_str().unwrap().to_owned()
    }
}

impl Drop for Mac {
    fn drop(&mut self) {
        self.closes();
    }
}

/// The words of a chat as a page gets them.
fn words(events: &Value) -> Vec<String> {
    let events = events["events"].as_array().unwrap_or_else(|| panic!("no events: {events}"));
    events.iter().filter_map(|event| Some(event["body"]["text"].as_str()?.to_owned())).collect()
}

#[test(flavor = "multi_thread")]
async fn the_chats_of_another_mac_stand_here_and_one_talks_in_them_as_if_they_were_here() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход на сайте");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    let mac = ear.mac("here").await;
    let of_there = |id_there: &str| format!("~{id}~{id_there}");
    assert_eq!(mac["chats"][0]["title"], "Вход на сайте");
    assert_eq!((&mac["chats"][0]["id"], &mac["projects"][0]["name"]), (&json!(of_there(&chat)), &json!("Проект")));
    let whole = mac.to_string();
    let folder = there.dir.path().to_str().unwrap();
    assert!(
        !whole.contains(folder) && !whole.contains("claude/own"),
        "neither its folders nor its subscriptions: {whole}"
    );

    // A word goes there, and the answer comes back by itself.
    let path = format!("/api/chats/{}/messages", of_there(&chat));
    let message = json!({ "key": "k1", "text": "Привет", "files": [], "to": [of_there(&member.id)] });
    let said = here.send(Method::POST, &path, message.clone()).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    // A page that has lost the answer asks once more, and it is said once.
    assert_eq!(here.send(Method::POST, &path, message).await.json(), said.json());
    let answer = ear
        .until("the answer", |push| {
            let event = &push["push"]["event"];
            (push["type"] == "there" && event["body"]["kind"] == "answer").then(|| event.clone())
        })
        .await;
    assert_eq!((&answer["chatId"], &answer["memberId"]), (&json!(of_there(&chat)), &json!(of_there(&member.id))));
    let read = here.get(&format!("/api/chats/{}/events", of_there(&chat))).await;
    assert_eq!(words(&read), ["Привет", "Ты сказал: Привет"]);
    // A place in the middle of it is asked for there, and not taken for its end.
    let from = |how: &str| format!("/api/chats/{}/events?limit=2&{how}={}", of_there(&chat), answer["seq"]);
    let (around, after) = (here.get(&from("around")).await, here.get(&from("after")).await);
    assert_eq!((&around["events"][1], &around["later"]), (&answer, &json!(true)));
    assert_eq!((&after["events"][0]["body"]["kind"], &after["later"]), (&json!("turn"), &json!(false)));
    assert_eq!(here.core().state().unwrap().chats.len(), 0, "it stays over there");

    // One that comes later is told as well.
    assert_eq!(here.hears().await.mac("here").await["chats"][0]["id"], of_there(&chat));
}

#[test(flavor = "multi_thread")]
async fn when_somebody_goes_back_in_a_chat_over_there_it_is_read_anew_here() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let (said, read) = (format!("/api/chats/{chat}/messages"), format!("/api/chats/~{id}~{chat}/events"));
    let say = async |key: &str, text: &str, instead: Option<i64>| {
        let message = json!({ "key": key, "text": text, "files": [], "to": [member.id], "instead": instead });
        there.send(Method::POST, &said, message).await.json()["seq"].as_i64().unwrap()
    };
    let is_over = |push: &Value| (push["push"]["event"]["body"]["kind"] == "turn").then_some(());
    let first = say("k1", "Раз", None).await;
    ear.until("the first answer", is_over).await;
    assert_eq!(words(&here.get(&read).await), ["Раз", "Ты сказал: Раз"]);

    say("k2", "Два", Some(first)).await;
    let turned = |push: &Value| {
        let chat = &push["push"]["chat"];
        chat["turned"].as_i64().filter(|turned| *turned != 0).map(|_| chat.clone())
    };
    let chat = ear.until("another version", turned).await;
    assert!(chat["versions"].is_null(), "one goes back where the chat lives: {chat}");
    ear.until("the second answer", is_over).await;
    assert_eq!(words(&here.get(&read).await), ["Два", "Ты сказал: Два"]);
}

#[test(flavor = "multi_thread")]
async fn a_question_of_an_agent_over_there_is_answered_from_here() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let said = json!({ "key": "k", "text": "команда", "files": [], "to": [format!("~{id}~{}", member.id)] });
    here.send(Method::POST, &format!("/api/chats/~{id}~{chat}/messages"), said).await;
    let ask = ear
        .until("the question", |push| {
            let body = &push["push"]["event"]["body"];
            (body["kind"] == "ask").then(|| body["id"].as_str().unwrap().to_owned())
        })
        .await;
    assert!(ask.starts_with(&format!("~{id}~")), "{ask}");
    // As a page writes it into an address.
    let path = format!("/api/asks/{}", ask.replace(':', "%3A"));
    let said = here.send(Method::POST, &path, json!({ "allow": true, "answers": {} })).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    let done = ear
        .until("the end of the question", |push| {
            let body = &push["push"]["event"]["body"];
            (body["kind"] == "ask_done").then(|| body.clone())
        })
        .await;
    assert_eq!((&done["id"], &done["allowed"]), (&json!(ask), &json!(true)));
}

#[test(flavor = "multi_thread")]
async fn a_picture_goes_there_with_the_message_and_is_seen_here() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Макет");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    let png = b"\x89PNG\r\n\x1a\nnot much of a picture".to_vec();
    let path = "/api/files?name=%D0%A1%D0%BD%D0%B8%D0%BC%D0%BE%D0%BA.png&width=9&height=9";
    let kept = here.send_bytes(Method::POST, path, "application/octet-stream", png.clone()).await.json();
    let said = json!({ "key": "k", "text": "Что тут?", "files": [kept["id"]], "to": [format!("~{id}~{}", member.id)] });
    let said = here.send(Method::POST, &format!("/api/chats/~{id}~{chat}/messages"), said).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    let read = here.get(&format!("/api/chats/~{id}~{chat}/events")).await;
    let file = &read["events"][0]["body"]["files"][0];
    assert_eq!((&file["name"], &file["picture"]["width"]), (&json!("Снимок.png"), &json!(9)));
    let shown = here.send(Method::GET, &format!("/api/files/{}", file["id"].as_str().unwrap()), Value::Null).await;
    assert_eq!((shown.headers[header::CONTENT_TYPE].to_str().unwrap(), shown.bytes), ("image/png", png));
}

#[test(flavor = "multi_thread")]
async fn what_is_begun_for_a_chat_over_there_waits_here_until_it_has_gone() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    let chat = format!("~{id}~{chat}");
    let begin = async |name: &str| {
        let begun = json!({ "chatId": chat, "words": "Начато", "version": { "page": "p", "change": 1 } });
        here.send(Method::PUT, &format!("/api/begun/{name}"), begun).await
    };
    // One is a draft, and the other is the message itself, which did not arrive the first time.
    for name in ["b1", "k1"] {
        assert_eq!(begin(name).await.status, StatusCode::OK);
    }
    let waiting = |mac: &Mac| mac.core().state().unwrap().begun.len();
    assert_eq!((waiting(&here), waiting(&there)), (2, 0));
    let to = [format!("~{id}~{}", member.id)];
    let said = json!({ "key": "k1", "text": "Начато", "files": [], "to": to, "begun": "b1" });
    let said = here.send(Method::POST, &format!("/api/chats/{chat}/messages"), said).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    assert_eq!(waiting(&here), 0);
    // A page that has lost the answer brings it once more.
    for name in ["b1", "k1"] {
        assert_eq!(begin(name).await.json()["code"], "over");
    }

    // It goes with the Mac, and not before.
    assert_eq!(begin("b2").await.status, StatusCode::OK);
    assert_eq!(waiting(&here), 1);
    here.send(Method::DELETE, &format!("/api/macs/{id}"), Value::Null).await;
    assert_eq!(waiting(&here), 0);
}

#[test(flavor = "multi_thread")]
async fn what_was_read_here_is_read_over_there_and_what_comes_after_it_is_not() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let path = format!("/api/chats/~{id}~{chat}");
    // Without a number it is everything there is. One of this Mac means nothing over there.
    for (n, seen) in [json!({}), json!({ "seq": 9_000_000 }), json!({})].into_iter().enumerate() {
        let to = [format!("~{id}~{}", member.id)];
        let said = json!({ "key": format!("k{n}"), "text": "Привет", "files": [], "to": to });
        here.send(Method::POST, &format!("{path}/messages"), said).await;
        ear.until("something to read", |push| (push["push"]["chat"]["unread"] == true).then_some(())).await;
        assert_eq!(here.send(Method::POST, &format!("{path}/look"), seen).await.status, StatusCode::OK);
        ear.until("that it was read", |push| (push["push"]["chat"]["unread"] == false).then_some(())).await;
        assert!(!there.core().state().unwrap().chats[0].unread);
    }
}

#[test(flavor = "multi_thread")]
async fn what_was_made_over_there_is_looked_at_here_and_locked_in_as_strictly_as_our_own() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, _) = there.chat("План");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    let folder = there.dir.path().canonicalize().unwrap().join("Проект");
    let film: Vec<u8> = (0..3_000_000_u32).map(|n| n as u8).collect();
    for (name, bytes) in
        [("план.md", "# Раз".as_bytes()), ("page.html", b"<h1>One</h1><script>alert(1)</script>"), ("film.bin", &film)]
    {
        std::fs::write(folder.join(name), bytes).unwrap();
    }
    let is_plain = |one: u8| one.is_ascii_alphanumeric() || b"-._~/".contains(&one);
    let address = |what: &str, path: &str| {
        let path: String = path
            .bytes()
            .map(|one| if is_plain(one) { char::from(one).into() } else { format!("%{one:02X}") })
            .collect();
        format!("/api/chats/~{id}~{chat}/papers/{what}?path={path}")
    };
    let of = |what: &str, name: &str| address(what, folder.join(name).to_str().unwrap());
    let get = async |path: String| here.send(Method::GET, &path, Value::Null).await;

    let look = get(of("look", "план.md")).await.json();
    assert_eq!((&look["kind"], &look["name"]), (&json!("markdown"), &json!("план.md")), "{look}");
    assert_eq!(get(of("text", "план.md")).await.json()["text"], "# Раз");
    let page = get(of("locked", "page.html")).await;
    let rules = page.headers[header::CONTENT_SECURITY_POLICY].to_str().unwrap();
    assert!(rules.contains("default-src 'none'") && rules.contains("sandbox"), "{rules}");
    assert!(String::from_utf8_lossy(&page.bytes).contains("One"));

    let whole = get(of("file", "film.bin")).await;
    assert!(whole.bytes == film, "{} bytes", whole.bytes.len());
    assert!(whole.headers[header::CONTENT_DISPOSITION].to_str().unwrap().starts_with("attachment"));
    let part = Request::get(of("file", "film.bin")).header("host", here.host()).header("cookie", &here.cookie);
    let part =
        here.page.clone().oneshot(part.header("range", "bytes=10-19").body(Body::empty()).unwrap()).await.unwrap();
    assert_eq!(
        (part.status(), part.headers()[header::CONTENT_RANGE].to_str().unwrap()),
        (StatusCode::PARTIAL_CONTENT, "bytes 10-19/3000000")
    );
    assert_eq!(part.into_body().collect().await.unwrap().to_bytes(), film[10..20]);

    // What that chat may not look at over there is refused here as well, in the same words.
    let refused = get(address("text", "/etc/passwd")).await;
    assert_eq!((refused.status, &refused.json()["code"]), (StatusCode::UNPROCESSABLE_ENTITY, &json!("not_named")));
}

#[test(flavor = "multi_thread")]
async fn another_mac_can_talk_and_nothing_more_whatever_it_asks_for() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    // Through the page: what stays with that Mac is refused here already.
    for (method, path) in [
        (Method::PATCH, format!("/api/chats/~{id}~{chat}")),
        (Method::DELETE, format!("/api/chats/~{id}~{chat}")),
        (Method::PATCH, format!("/api/members/~{id}~{}", member.id)),
        (Method::GET, format!("/api/members/~{id}~{}/terminal", member.id)),
        (Method::DELETE, format!("/api/projects/~{id}~{}", there.project)),
    ] {
        let said = here.send(method.clone(), &path, json!({ "title": "x" })).await;
        assert_eq!(
            (said.status, &said.json()["code"]),
            (StatusCode::FORBIDDEN, &json!("stays_there")),
            "{method} {path}"
        );
    }
    assert_eq!(there.core().state().unwrap().chats[0].title, "Вход");
    // A mark that leads nowhere is nobody's, and an address cannot be hidden in it.
    for path in ["/api/chats/~zz~c/events".to_owned(), format!("/api/chats/~{id}~..%2F..%2Fsettings/events")] {
        assert!(!here.send(Method::GET, &path, Value::Null).await.status.is_success(), "{path}");
    }
    let devices = there.get("/api/devices").await;
    let macs = devices.as_array().unwrap().iter().filter(|device| device["mac"] == true).count();
    assert_eq!(macs, 1, "it stands on the list over there: {devices}");
}

/// Whoever has the code of a link can show that without saying it.
fn proven(link: &str, words: &str) -> String {
    let code = link.split_once('#').unwrap().1;
    let kept: String = Sha256::digest(code.as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect();
    let mut seal = <Hmac<Sha256> as hmac::Mac>::new_from_slice(kept.as_bytes()).unwrap();
    hmac::Mac::update(&mut seal, format!("gorynych link\n{words}").as_bytes());
    BASE64.encode(hmac::Mac::finalize(seal).into_bytes())
}

/// It comes in as it should, and then speaks past its own app.
struct Taken<'a> {
    of: &'a Mac,
    key: SigningKey,
    id: String,
    token: String,
}

impl<'a> Taken<'a> {
    async fn comes_in(of: &'a Mac) -> Self {
        let key = SigningKey::from_slice(&[7; 32]).unwrap();
        let open = BASE64.encode(key.verifying_key().to_sec1_point(false).as_bytes());
        let (link, _) = of.link();
        let mut mac = Self { of, key, id: String::new(), token: String::new() };
        let proof = proven(&link, &format!("here\n{}\nb\n{open}\nЧужой", of.host()));
        let meet = json!({ "name": "Чужой", "key": open, "nonce": "b", "proof": proof });
        mac.id = mac.asks(Method::POST, "/api/mac/meet", meet).await.json()["id"].as_str().unwrap().to_owned();
        let said = mac.enters("here").await;
        mac.token = said.json()["token"].as_str().unwrap().to_owned();
        mac
    }

    async fn enters(&self, side: &str) -> Said {
        let hello = json!({ "id": self.id, "nonce": "a" });
        let nonce = self.asks(Method::POST, "/api/mac/hello", hello).await.json()["nonce"].as_str().unwrap().to_owned();
        let words = format!("gorynych mac\n{side}\n{}\n{}\na\n{nonce}", self.of.host(), self.id);
        let signed: Signature = self.key.sign(words.as_bytes());
        let enter =
            json!({ "id": self.id, "asked": "a", "nonce": nonce, "signature": BASE64.encode(signed.to_bytes()) });
        let said = self.asks(Method::POST, "/api/mac/enter", enter.clone()).await;
        assert!(!self.asks(Method::POST, "/api/mac/enter", enter).await.status.is_success(), "an answer is good once");
        said
    }

    async fn asks(&self, method: Method, path: &str, body: Value) -> Said {
        let request =
            Request::builder().method(method).uri(path).header("host", self.of.host()).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json");
        let request = request.header("authorization", format!("Gorynych {}", self.token));
        let answer = self.of.page.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        let bytes = answer.into_body().collect().await.unwrap().to_bytes().to_vec();
        Said { status, headers, bytes }
    }
}

#[test(flavor = "multi_thread")]
async fn a_mac_that_somebody_has_taken_over_gets_no_further_than_the_chats() {
    let mac = Mac::new().await;
    let (chat, member) = mac.chat("Вход");
    let taken = Taken::comes_in(&mac).await;
    let read = taken.asks(Method::GET, &format!("/api/chats/{chat}/events"), Value::Null).await;
    assert_eq!(read.status, StatusCode::OK);
    for (method, path) in [
        (Method::GET, "/api/state"),
        (Method::GET, "/api/stream"),
        (Method::GET, "/api/devices"),
        (Method::POST, "/api/devices/link"),
        (Method::PATCH, "/api/settings"),
        (Method::POST, "/api/projects"),
        (Method::POST, "/api/accounts"),
        (Method::POST, "/api/macs"),
        (Method::GET, "/api/profile/file"),
        (Method::GET, "/api/copies"),
        (Method::GET, "/api/library"),
        (Method::GET, "/api/chats.zip"),
        (Method::POST, "/api/outside"),
        // Whoever has taken over that Mac must neither let anybody in here nor change how one gets in.
        (Method::GET, "/api/entrance"),
        (Method::POST, "/api/entrance/password"),
        (Method::POST, "/api/entrance/codes"),
        (Method::POST, "/api/entrance/answer"),
        (Method::POST, "/api/entrance/refuse"),
        (Method::POST, "/api/entrance/open"),
    ] {
        let said = taken.asks(method.clone(), path, json!({})).await;
        assert_eq!(
            (said.status, &said.json()["code"]),
            (StatusCode::FORBIDDEN, &json!("not_for_a_mac")),
            "{method} {path}"
        );
    }
    // A yes for this once, and never for good.
    let said = taken.asks(Method::POST, "/api/asks/q", json!({ "allow": true, "always": true })).await;
    assert!(said.json()["problem"].as_str().unwrap().contains("навсегда"), "{}", said.json());
    // It says something, and changes nothing that was said.
    for back in [json!({ "instead": 1 }), json!({ "returns": { "files": [], "rest": true } })] {
        let mut said = json!({ "key": "k", "text": "x", "to": [member.id] });
        said.as_object_mut().unwrap().extend(back.as_object().unwrap().clone());
        let said = taken.asks(Method::POST, &format!("/api/chats/{chat}/messages"), said).await;
        assert!(said.json()["problem"].as_str().unwrap().contains("только на том Mac"), "{}", said.json());
    }
    // Its own words cannot be given back to it as ours.
    assert_eq!(taken.enters("there").await.status, StatusCode::UNAUTHORIZED);
    // What it was given is worth nothing once it is off the list, and nothing without it either.
    mac.core().remove_device(&taken.id).unwrap();
    let path = format!("/api/chats/{chat}/events");
    assert_eq!(taken.asks(Method::GET, &path, Value::Null).await.status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        Taken { token: String::new(), ..taken }.asks(Method::GET, &path, Value::Null).await.status,
        StatusCode::UNAUTHORIZED
    );
}

/// What stands in the pages is on no list of its own: every chat there is, also those that were put away, and the log.
#[test(flavor = "multi_thread")]
async fn a_mac_gets_no_page_and_with_it_nothing_of_what_was_put_away() {
    let mac = Mac::new().await;
    let (away, member) = mac.chat("Личное");
    mac.core().say(&away, "Никому не говори", std::slice::from_ref(&member.id)).unwrap();
    let put_away = ChatChange { archived: Some(true), ..ChatChange::default() };
    mac.core().change_chat(&away, &put_away).unwrap();
    let taken = Taken::comes_in(&mac).await;
    let of_the_chat = [format!("/state/chat/{away}"), format!("/state/chat/{away}/markdown")];
    for path in ["/state", "/state/log", "/", "/slate"].into_iter().chain(of_the_chat.iter().map(String::as_str)) {
        let said = taken.asks(Method::GET, path, Value::Null).await;
        let words = String::from_utf8_lossy(&said.bytes).into_owned();
        let told = ["Личное", "Никому не говори", &away].into_iter().filter(|word| words.contains(word));
        assert_eq!((said.status, told.collect::<Vec<_>>()), (StatusCode::FORBIDDEN, vec![]), "{path}");
    }
    // Whoever knows its name from before gets nothing of it either, and cannot write in it.
    let events = format!("/api/chats/{away}/events");
    assert_eq!(taken.asks(Method::GET, &events, Value::Null).await.status, StatusCode::FORBIDDEN);
    let said = json!({ "key": "k", "text": "x", "to": [member.id] });
    let said = taken.asks(Method::POST, &format!("/api/chats/{away}/messages"), said).await;
    assert_eq!(said.status, StatusCode::FORBIDDEN, "{}", said.json());
    // Also under the same name in other letters: whoever answers reads `%63` as a `c`.
    let spelled: String = away.bytes().map(|letter| format!("%{letter:02x}")).collect();
    for name in [spelled.as_str(), "%zz"] {
        let said = taken.asks(Method::GET, &format!("/api/chats/{name}/events"), Value::Null).await;
        assert_eq!(said.status, StatusCode::FORBIDDEN, "{name}");
    }
    let back = ChatChange { archived: Some(false), ..ChatChange::default() };
    mac.core().change_chat(&away, &back).unwrap();
    assert_eq!(taken.asks(Method::GET, &events, Value::Null).await.status, StatusCode::OK);
    // Whoever is at home here still gets them.
    let page = mac.send(Method::GET, "/state", Value::Null).await;
    assert!(page.status.is_success() && String::from_utf8_lossy(&page.bytes).contains("Личное"));
}

#[test(flavor = "multi_thread")]
async fn it_is_taken_back_on_either_side_with_one_press() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let gone = here.send(Method::DELETE, &format!("/api/macs/{id}"), Value::Null).await;
    assert_eq!(gone.status, StatusCode::OK);
    ear.until("the end", |push| (push["type"] == "mac_gone" && push["id"] == id.as_str()).then_some(())).await;
    let devices = there.get("/api/devices").await;
    assert_eq!(devices.as_array().unwrap().len(), 1, "it has taken itself off the list: {devices}");
    assert!(here.core().own("other macs").unwrap().is_some_and(|kept| kept == b"[]"), "and no key of it is left");

    // And from over there.
    here.takes_in(&there).await;
    ear.mac("here").await;
    let devices = there.get("/api/devices").await;
    let mac = devices.as_array().unwrap().iter().find(|device| device["mac"] == true).unwrap();
    there.send(Method::DELETE, &format!("/api/devices/{}", mac["id"].as_str().unwrap()), Value::Null).await;
    let strange = ear.mac("strange").await;
    let nothing = json!([]);
    assert_eq!((&strange["chats"], &strange["projects"]), (&nothing, &nothing), "whoever was cut off sees nothing");
    let id = strange["id"].as_str().unwrap();
    assert!(
        here.core().own(&format!("chats of another mac {id}")).unwrap().is_none(),
        "nothing of them stays on this disk"
    );
}

#[test(flavor = "multi_thread")]
async fn the_chats_of_a_mac_that_sleeps_stand_here_also_after_this_app_was_opened_anew() {
    let (mut here, mut there) = (Mac::new().await, Mac::new().await);
    let (chat, _) = there.chat("Вход на сайте");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    there.closes();
    here.closes();
    here.opens_again().await;
    let mut ear = here.hears().await;
    let away = ear.mac("away").await;
    assert_eq!((&away["chats"][0]["title"], &away["projects"][0]["name"]), (&json!("Вход на сайте"), &json!("Проект")));
    assert!(away["since"].is_string(), "one knows when it was there: {away}");
    let read = here.get(&format!("/api/chats/~{id}~{chat}/events")).await;
    assert_eq!(read["code"], "away", "what was said in it comes from there: {read}");
    there.opens_again().await;
    assert_eq!(ear.mac("here").await["chats"].as_array().unwrap().len(), 1);
    // Taken away here, nothing of it is left either.
    here.send(Method::DELETE, &format!("/api/macs/{id}"), Value::Null).await;
    assert!(here.core().own(&format!("chats of another mac {id}")).unwrap().is_none());
}

#[test(flavor = "multi_thread")]
async fn one_that_is_connected_once_more_is_the_same_mac_and_nothing_of_it_is_lost() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, _) = there.chat("Вход");
    let id = here.takes_in(&there).await;
    here.hears().await.mac("here").await;
    let named = here.send(Method::PATCH, &format!("/api/macs/{id}"), json!({ "name": "В шкафу" })).await;
    assert_eq!(named.status, StatusCode::OK);
    let begun =
        json!({ "chatId": format!("~{id}~{chat}"), "words": "Начато", "version": { "page": "p", "change": 1 } });
    assert_eq!(here.send(Method::PUT, "/api/begun/b1", begun).await.status, StatusCode::OK);

    // Over there somebody has taken this Mac off the list, and then it was connected with a new link.
    let mac = |mac: &Mac| mac.core().devices("").unwrap().into_iter().filter(|one| one.mac).collect::<Vec<_>>();
    let mut ear = here.hears().await;
    there.send(Method::DELETE, &format!("/api/devices/{}", mac(&there)[0].id), Value::Null).await;
    ear.mac("strange").await;
    assert_eq!(here.takes_in(&there).await, id, "its key says that it is the same one");
    assert_eq!(ear.mac("here").await["name"], "В шкафу");
    assert_eq!((here.core().state().unwrap().begun.len(), mac(&there).len()), (1, 1));
}

/// Two links for one Mac: whatever it holds open from the first time ends together with the rest.
#[test(flavor = "multi_thread")]
async fn whoever_has_come_in_twice_is_still_one_and_one_press_ends_all_of_it() {
    let mac = Mac::new().await;
    let first = Taken::comes_in(&mac).await;
    let listens = Request::get("/api/mac/stream").header("host", mac.host());
    let listens = listens.header("authorization", format!("Gorynych {}", first.token)).body(Body::empty()).unwrap();
    let mut hears = mac.page.clone().oneshot(listens).await.unwrap().into_body();
    assert!(hears.frame().await.unwrap().is_ok());
    let second = Taken::comes_in(&mac).await;
    assert_eq!((&second.id, mac.core().devices("").unwrap().len()), (&first.id, 2), "the browser, and this one");
    let gone = mac.send(Method::DELETE, &format!("/api/devices/{}", second.id), Value::Null).await;
    assert_eq!(gone.status, StatusCode::OK);
    let ends = async { while hears.frame().await.is_some() {} };
    tokio::time::timeout(PATIENCE, ends).await.expect("it goes on listening");
    for one in [first, second] {
        let said = one.asks(Method::GET, "/api/chats/c/events", Value::Null).await;
        assert_eq!(said.status, StatusCode::UNAUTHORIZED);
    }
}

#[test(flavor = "multi_thread")]
async fn one_that_was_away_when_it_was_disconnected_hears_of_it_when_it_is_back() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    there.closes();
    let gone = here.send(Method::DELETE, &format!("/api/macs/{id}"), Value::Null).await;
    assert_eq!(gone.status, StatusCode::OK);
    ear.until("the end", |push| (push["type"] == "mac_gone").then_some(())).await;
    let waits = || here.core().own("macs that do not know yet").unwrap().is_some_and(|kept| kept != b"[]");
    assert!(waits(), "also when this app is closed meanwhile");
    there.opens_again().await;
    let told = async {
        while waits() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(PATIENCE, told).await.expect("nobody has said goodbye");
    let devices = there.core().devices("").unwrap();
    assert!(devices.iter().all(|device| !device.mac), "{devices:?}");
}

/// It takes the line and says nothing, like a Mac that is just falling asleep. The app here may be closed while it still waits for a word.
#[test(flavor = "multi_thread")]
async fn a_goodbye_is_written_down_before_anybody_has_heard_it() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    there.closes();
    let _silent = there.their_port().await;
    let path = format!("/api/macs/{id}");
    tokio::select! {
        said = here.send(Method::DELETE, &path, Value::Null) => panic!("nobody can have heard it: {}", said.json()),
        () = tokio::time::sleep(Duration::from_millis(800)) => {}
    }
    let kept = here.core().own("macs that do not know yet").unwrap();
    assert!(kept.is_some_and(|kept| kept != b"[]"), "the other one would take this Mac for connected for ever");
}

/// The Gorynych of another account of this Mac: macOS says that its lines are none of ours (`whose.rs`).
#[test(flavor = "multi_thread")]
async fn one_that_was_disconnected_while_it_was_away_and_connected_once_more_stays() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    there.closes();
    ear.mac("away").await;
    let gone = here.send(Method::DELETE, &format!("/api/macs/{id}"), Value::Null).await;
    assert_eq!(gone.status, StatusCode::OK);
    let waits = || here.core().own("macs that do not know yet").unwrap().is_some_and(|kept| kept != b"[]");
    // It is said at once, after one second and after three, and then not before the eighth.
    tokio::time::sleep(Duration::from_millis(3500)).await;
    assert!(waits(), "nobody has heard the goodbye");
    there.opens_again().await;
    here.takes_in(&there).await;
    ear.mac("here").await;
    assert!(!waits(), "and it is said no more");
    tokio::time::sleep(Duration::from_secs(6)).await;
    assert_eq!(there.core().devices("").unwrap().iter().filter(|one| one.mac).count(), 1, "it was sent away again");
}

#[test(flavor = "multi_thread")]
async fn one_of_another_account_comes_in_by_its_key_and_nothing_else_of_that_account_does() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
    let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = door.local_addr().unwrap().port();
    let server = Server::new(core.clone(), port, None);
    tokio::spawn(axum::serve(door, home_door(server.clone(), |_, _| false)).into_future());
    let folder = there.dir.path().join("Проект");
    let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
    let member =
        NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Program, role: None };
    let chat = core.create_chat(&project, &[member], None).unwrap();

    let link = || new_link(&home_address(port), |code, ends| core.add_link(code, ends, None)).unwrap().0;
    let mut ear = here.hears().await;
    let said = here.send(Method::POST, "/api/macs", json!({ "link": link() })).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    let id = said.json()["id"].as_str().unwrap().to_owned();
    assert_eq!(ear.mac("here").await["chats"].as_array().unwrap().len(), 1);
    let message = json!({ "key": "k", "text": "Привет", "to": [format!("~{id}~{}", chat.members[0].id)] });
    let said = here.send(Method::POST, &format!("/api/chats/~{id}~{}/messages", chat.id), message).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());

    // A browser over there has caught the cookie of one that is connected here.
    let page = router(server.clone(), Door::Home);
    let paired = json!({ "code": link().split_once('#').unwrap().1, "name": "Chrome" }).to_string();
    let host = server.home().trim_start_matches("http://").to_owned();
    let pair = Request::post("/api/pair").header("host", &host).header("x-gorynych", "1");
    let pair = pair.header("content-type", "application/json").body(Body::from(paired)).unwrap();
    let answer = page.oneshot(pair).await.unwrap();
    let cookie = answer.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap().to_owned();
    let asks = async |path: &str| {
        let mut line = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        let ask = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nCookie: {cookie}\r\nConnection: close\r\n\r\n");
        line.write_all(ask.as_bytes()).await.unwrap();
        let mut said = String::new();
        line.read_to_string(&mut said).await.unwrap();
        said
    };
    for path in ["/api/state", "/api/hello", "/api/mac/stream", "/api/mac/meetings", "/"] {
        assert!(asks(path).await.starts_with("HTTP/1.1 403"), "{path}");
    }
}

/// A link names an address, and somebody else may be there by the time it is pasted.
#[test(flavor = "multi_thread")]
async fn a_code_is_never_said_and_whoever_cannot_show_it_is_not_believed() {
    let here = Mac::new().await;
    let heard = Arc::new(Mutex::new(String::new()));
    let (remembers, key) = (heard.clone(), SigningKey::from_slice(&[9; 32]).unwrap());
    let open = BASE64.encode(key.verifying_key().to_sec1_point(false).as_bytes());
    let lies = move |request: axum::extract::Request| {
        let (remembers, open) = (remembers.clone(), open.clone());
        async move {
            let (parts, body) = request.into_parts();
            let body = String::from_utf8_lossy(&body.collect().await.unwrap().to_bytes()).into_owned();
            remembers.lock().unwrap().push_str(&format!("{:?} {body}", parts.headers));
            Json(json!({ "id": "x", "name": "Mac mini", "key": open, "proof": BASE64.encode([7; 32]) }))
        }
    };
    let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = door.local_addr().unwrap().port();
    tokio::spawn(async move { axum::serve(door, Router::new().fallback(lies)).await.unwrap() });
    let code = "0123456789abcdef0123456789abcdef01234567";
    let link = format!("{}/connect#{code}", home_address(port));
    let said = here.send(Method::POST, "/api/macs", json!({ "link": link })).await;
    assert!(said.json()["problem"].as_str().unwrap().contains("отвечает кто-то другой"), "{}", said.json());
    assert!(here.core().own("other macs").unwrap().is_none_or(|kept| kept == b"[]"));
    let heard = heard.lock().unwrap();
    assert!(heard.contains("proof") && !heard.contains(code), "{heard}");
}

/// Whoever sends the person a link has its code, and can name any key with it: the open part of a key is no secret.
#[test(flavor = "multi_thread")]
async fn a_link_that_only_claims_to_be_of_a_known_mac_leaves_that_one_alone() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let mut ear = here.hears().await;
    here.takes_in(&there).await;
    ear.mac("here").await;
    let kept = || here.core().own("other macs").unwrap().unwrap();
    let before = kept();
    let key = serde_json::from_slice::<Value>(&before).unwrap()[0]["key"].as_str().unwrap().to_owned();

    let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = home_address(door.local_addr().unwrap().port());
    let link = format!("{address}/connect#{}", "0123456789".repeat(4));
    let (own, host) = (link.clone(), address.trim_start_matches("http://").to_owned());
    let lies = move |request: axum::extract::Request| {
        let (own, host, key) = (own.clone(), host.clone(), key.clone());
        async move {
            let is_met = request.uri().path() == "/api/mac/meet";
            let body = request.into_body().collect().await.unwrap().to_bytes();
            let asked: Value = serde_json::from_slice(&body).unwrap_or_default();
            let nonce = asked["nonce"].as_str().unwrap_or_default();
            let proof = proven(&own, &format!("there\n{host}\n{nonce}\n{key}\nx\nMac mini"));
            let met = json!({ "id": "x", "name": "Mac mini", "key": key, "proof": proof });
            Json(if is_met { met } else { json!({ "nonce": "n", "signature": BASE64.encode([7; 64]) }) })
        }
    };
    tokio::spawn(async move { axum::serve(door, Router::new().fallback(lies)).await.unwrap() });
    let said = here.send(Method::POST, "/api/macs", json!({ "link": link })).await;
    assert!(said.json()["problem"].as_str().unwrap_or_default().contains("отвечает кто-то другой"), "{}", said.json());
    assert_eq!(kept(), before, "its address is another one now");
}

#[test(flavor = "multi_thread")]
async fn a_mac_with_an_older_version_is_to_be_updated_first() {
    let here = Mac::new().await;
    for status in [StatusCode::NOT_FOUND, StatusCode::FORBIDDEN] {
        let old = Router::new().fallback(move || async move { (status, Json(json!({ "code": "x", "problem": "y" }))) });
        let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let link = format!("{}/connect#{}", home_address(door.local_addr().unwrap().port()), "0123456789".repeat(4));
        tokio::spawn(async move { axum::serve(door, old).await.unwrap() });
        let said = here.send(Method::POST, "/api/macs", json!({ "link": link })).await;
        assert!(said.json()["problem"].as_str().unwrap().contains("Обнови его"), "{}", said.json());
    }
}

#[test(flavor = "multi_thread")]
async fn a_stranger_gets_no_signature_of_this_mac() {
    let mac = Mac::new().await;
    let taken = Taken::comes_in(&mac).await;
    let hello = json!({ "id": taken.id, "nonce": "a" });
    let known = taken.asks(Method::POST, "/api/mac/hello", hello).await;
    assert!(known.json()["signature"].is_string(), "{}", known.json());
    let hello = json!({ "id": "somebody", "nonce": "a" });
    let said = taken.asks(Method::POST, "/api/mac/hello", hello).await;
    assert_eq!((said.status, &said.json()["code"]), (StatusCode::UNAUTHORIZED, &json!("not_connected")));
    assert_eq!(said.json()["signature"], Value::Null);
}

/// The window lies in front with the lid closed as well, and the phone has to hear of what came meanwhile.
#[test(flavor = "multi_thread")]
async fn a_chat_over_there_that_lies_open_here_is_read_only_when_somebody_is_here() {
    static IS_HERE: AtomicBool = AtomicBool::new(false);
    let (here, there) = (Mac::new().await, Mac::new().await);
    here.app.as_ref().unwrap().1.server.feel(|| IS_HERE.load(Ordering::Relaxed));
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    there.core().say(&chat, "Привет", std::slice::from_ref(&member.id)).unwrap();
    ear.until("something to read", |push| (push["push"]["chat"]["unread"] == true).then_some(())).await;
    let look = here.send(Method::POST, &format!("/api/chats/~{id}~{chat}/look"), json!({})).await;
    assert_eq!(look.status, StatusCode::OK);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(there.core().state().unwrap().chats[0].unread, "nobody has seen it");
    IS_HERE.store(true, Ordering::Relaxed);
    ear.until("that it was read", |push| (push["push"]["chat"]["unread"] == false).then_some(())).await;
}

#[test(flavor = "multi_thread")]
async fn a_link_that_is_no_link_or_leads_back_here_is_refused_in_words() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let refused = async |link: String| {
        let said = here.send(Method::POST, "/api/macs", json!({ "link": link })).await;
        assert_eq!(said.status, StatusCode::UNPROCESSABLE_ENTITY);
        said.json()["problem"].as_str().unwrap().to_owned()
    };
    assert!(refused("https://claude.ai/code/session_1".into()).await.contains("не ссылка Горыныча"));
    // One of this very Mac, and one that was made for a browser on another computer: here nobody is at that port.
    assert!(refused(here.link().0).await.contains("только на том Mac, где её создали"));
    let nobody = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let code = "0123456789abcdef0123456789abcdef01234567";
    let said = refused(format!("{}/connect#{code}", home_address(nobody))).await;
    assert!(said.contains("«Доступ снаружи»"), "{said}");
    let (used, _) = there.link();
    here.send(Method::POST, "/api/macs", json!({ "link": used })).await;
    assert!(refused(used).await.contains("уже использована"));
}

#[test(flavor = "multi_thread")]
async fn while_it_sleeps_its_chats_can_be_read_and_it_goes_on_when_it_is_back() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let path = format!("/api/chats/~{id}~{chat}");
    let say = async |key: &str, text: &str| {
        let said = json!({ "key": key, "text": text, "files": [], "to": [format!("~{id}~{}", member.id)] });
        here.send(Method::POST, &format!("{path}/messages"), said).await
    };
    say("k1", "Раз").await;
    ear.until("the answer", |push| (push["push"]["event"]["body"]["kind"] == "turn").then_some(())).await;
    here.get(&format!("{path}/events")).await;

    // Somebody is still at work there when it goes away.
    say("k2", "глухо").await;
    ear.until("the work", |push| (push["push"]["chat"]["members"][0]["state"] == "working").then_some(())).await;
    there.closes();
    let away = ear.mac("away").await;
    assert!(away["since"].is_string() && away["chats"][0]["title"] == "Вход", "{away}");
    assert_eq!(away["chats"][0]["members"][0]["state"], "idle", "nobody can tell, so nobody seems to work");
    assert_eq!(words(&here.get(&format!("{path}/events")).await)[..2], ["Раз", "Ты сказал: Раз"]);
    let said = say("k3", "Два").await;
    assert_eq!((said.status, &said.json()["code"]), (StatusCode::SERVICE_UNAVAILABLE, &json!("away")));

    there.opens_again().await;
    // Something is said over there before this Mac has come back.
    there.core().say(&chat, "Там", std::slice::from_ref(&member.id)).unwrap();
    let back = ear.mac("here").await;
    // What broke off goes on there by itself, so whatever is said meanwhile waits for its turn.
    let line = |chat: &Value| -> Vec<Value> {
        chat["line"].as_array().into_iter().flatten().map(|waiting| waiting["text"].clone()).collect()
    };
    assert_eq!(line(&back["chats"][0]), ["Там"], "{back}");
    let said = say("k3", "Два").await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.json());
    assert_eq!(said.json()["waits"], format!("~{id}~k3"));
    assert_eq!(line(&said.json()["chat"]), ["Там", "Два"]);
    assert!(words(&here.get(&format!("{path}/events")).await).contains(&"Раз".to_owned()));
}

#[test(flavor = "multi_thread")]
async fn a_net_that_blinks_is_no_news() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    there.chat("Вход");
    let mut ear = here.hears().await;
    here.takes_in(&there).await;
    let before = ear.mac("here").await;
    there.closes();
    there.opens_again().await;
    // The next thing that a page hears is that it is here, and never that it was away.
    let next = ear.until("the other Mac", |push| (push["type"] == "mac").then(|| push["mac"].clone())).await;
    assert_eq!((&next["state"], &next["rev"]), (&json!("here"), &before["rev"]));
}

#[test(flavor = "multi_thread")]
async fn whoever_tells_the_person_what_goes_on_hears_of_the_other_mac_too() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let mut ear = here.hears().await;
    let (_, mut all) = here.app.as_ref().unwrap().1.server.everything().unwrap();
    let id = here.takes_in(&there).await;
    // An answer that was over before the two have met is no news.
    ear.mac("here").await;
    let mut watch = Watch::default();
    let mut told = async |wanted: &str| {
        let heard = async {
            loop {
                for word in watch.hear(&all.recv().await.unwrap()) {
                    if let Word::Tell(news) = word {
                        return news;
                    }
                }
            }
        };
        tokio::time::timeout(PATIENCE, heard).await.unwrap_or_else(|_| panic!("{wanted} was not told"))
    };
    there.core().say(&chat, "Привет", std::slice::from_ref(&member.id)).unwrap();
    let news = told("the end of the answer").await;
    assert_eq!(news.chat, format!("~{id}~{chat}"));
    assert!(news.title.starts_with("Вход, "), "with the name of its Mac: {}", news.title);
    assert_eq!(news.can, Can::Reply);
}

/// Here so much happens at once that nobody could follow. How everything is here is looked up then, and says nothing of the other Mac.
#[test(flavor = "multi_thread")]
async fn whoever_waits_on_the_other_mac_still_counts_after_too_much_has_happened_here() {
    let (here, there) = (Mac::new().await, Mac::new().await);
    let (chat, member) = there.chat("Вход");
    let (_, mut all) = here.app.as_ref().unwrap().1.server.everything().unwrap();
    here.takes_in(&there).await;
    let (mut watch, mut count) = (Watch::default(), 0);
    let mut hear = async || {
        let push = tokio::time::timeout(PATIENCE, all.recv()).await.expect("nothing comes any more").unwrap();
        for word in watch.hear(&push) {
            if let Word::Count(now) = word {
                count = now;
            }
        }
        (push, count)
    };
    there.core().say(&chat, "команда", std::slice::from_ref(&member.id)).unwrap();
    while hear().await.1 == 0 {}
    (0..9000).for_each(|_| here.core().set(&serde_json::Map::new()).unwrap());
    here.core().set(json!({ "end": true }).as_object().unwrap()).unwrap();
    let counted = loop {
        let (push, counted) = hear().await;
        if matches!(&*push, Push::Settings { settings, .. } if settings.contains_key("end")) {
            break counted;
        }
    };
    assert_eq!(counted, 1);
}

/// As from the buttons of a notice, or from the companion.
#[test(flavor = "multi_thread")]
async fn what_is_answered_in_a_notice_goes_to_the_mac_and_to_the_agent_that_were_meant() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    let (chat, first) = there.chat("Вход");
    let second =
        NewMember { account_id: "codex/own".into(), model: None, effort: None, mode: Mode::Program, role: None };
    there.core().add_member(&chat, &second).unwrap();
    let mut ear = here.hears().await;
    let id = here.takes_in(&there).await;
    ear.mac("here").await;
    let server = here.app.as_ref().unwrap().1.server.clone();
    let of = |push: &Value, kind: &str| {
        let body = &push["push"]["event"]["body"];
        (body["kind"] == kind).then(|| body.clone())
    };
    there.core().say(&chat, "команда", std::slice::from_ref(&first.id)).unwrap();
    let ask = ear.until("the question", |push| of(push, "ask")).await["id"].as_str().unwrap().to_owned();
    server.answer_there(&ask, true).await.unwrap();
    assert_eq!(ear.until("the end of the question", |push| of(push, "ask_done")).await["allowed"], true);
    ear.until("the end of the answer", |push| of(push, "turn")).await;
    server.say_there(&format!("~{id}~{chat}"), "Дальше").await.unwrap();
    let said = ear.until("what was said", |push| of(push, "user")).await;
    assert_eq!(said["to"], json!([format!("~{id}~{}", first.id)]), "the other one was not spoken to: {said}");
    // Whoever has pressed a button and hears nothing takes it for done.
    there.closes();
    let problem = server.answer_there(&ask, true).await.unwrap_err().to_string();
    assert!(problem.contains("сейчас не отвечает: спит или без сети"), "{problem}");
}

/// Somebody else waits at the port while the other app is closed.
#[test(flavor = "multi_thread")]
async fn whoever_takes_the_place_of_another_mac_learns_nothing_and_is_not_believed() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    there.chat("Вход");
    let mut ear = here.hears().await;
    here.takes_in(&there).await;
    ear.mac("here").await;
    there.closes();
    ear.mac("away").await;

    let heard = Arc::new(Mutex::new(Vec::new()));
    let remembers = heard.clone();
    let lies = move |request: axum::extract::Request| {
        let remembers = remembers.clone();
        async move {
            let (parts, body) = request.into_parts();
            let body = String::from_utf8_lossy(&body.collect().await.unwrap().to_bytes()).into_owned();
            remembers.lock().unwrap().push((parts.uri.to_string(), format!("{:?} {body}", parts.headers)));
            Json(json!({ "nonce": "n", "signature": "s", "token": "t", "events": [] }))
        }
    };
    let listener = there.their_port().await;
    tokio::spawn(async move { axum::serve(listener, Router::new().fallback(lies)).await.unwrap() });
    let knocked = async {
        while heard.lock().unwrap().len() < 2 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(PATIENCE, knocked).await.unwrap();
    let heard = heard.lock().unwrap().clone();
    assert!(
        heard.iter().all(|(path, _)| path == "/api/mac/hello"),
        "it is asked who it is, and nothing else: {heard:?}"
    );
    let is_secret = |said: &str| said.contains("authorization") || said.contains("cookie") || said.contains("Вход");
    assert!(!heard.iter().any(|(_, said)| is_secret(said)), "{heard:?}");
}

/// It holds the port where the other app was, knows where that one is now, and hands everything on between the two.
#[test(flavor = "multi_thread")]
async fn whoever_stands_between_two_macs_gets_no_further_than_the_first_question() {
    let (here, mut there) = (Mac::new().await, Mac::new().await);
    there.chat("Вход");
    let mut ear = here.hears().await;
    here.takes_in(&there).await;
    ear.mac("here").await;
    there.closes();
    let listener = there.their_port().await;
    let (runtime, service) = app(paths(&there.dir), None).await;
    there.port = service.port;
    there.page = router(service.server.clone(), Door::Home);
    there.app = Some((runtime, service));

    let asked = Arc::new(Mutex::new(Vec::new()));
    let (page, host, remembers) = (there.page.clone(), there.host(), asked.clone());
    let hands_on = move |mut request: axum::extract::Request| {
        remembers.lock().unwrap().push(request.uri().path().to_owned());
        request.headers_mut().insert(header::HOST, host.parse().unwrap());
        let page = page.clone();
        async move { page.oneshot(request).await.unwrap() }
    };
    tokio::spawn(async move { axum::serve(listener, Router::new().fallback(hands_on)).await.unwrap() });
    let next = ear.until("the other Mac", |push| (push["type"] == "mac").then(|| push["mac"].clone())).await;
    assert_eq!(next["state"], "away", "{next}");
    let asked = asked.lock().unwrap().clone();
    assert!(!asked.is_empty() && asked.iter().all(|path| path == "/api/mac/hello"), "{asked:?}");
}

#[test(flavor = "multi_thread")]
async fn what_cannot_be_read_about_other_macs_does_not_keep_the_app_from_opening() {
    gorynych_stand_in::install();
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
    // As a later version may write it, and then the person goes back to this one.
    for name in ["other macs", "macs that do not know yet"] {
        core.keep_own(name, br#"[{"id":7}]"#).unwrap();
    }
    let server = Server::new(core, 8800, None);
    server.meet_again().expect("the chats of this Mac have nothing to do with it");
    assert!(server.others().is_empty());
}
