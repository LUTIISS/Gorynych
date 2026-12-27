//! The service as a browser sees it, with programs that only pretend.

mod phone;

use std::future::poll_fn;
use std::path::PathBuf;
use std::pin::pin;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, Once};
use std::task::Poll;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::model::{ChatChange, Mode, NewMember};
use gorynych_core::{Core, Paths};
use gorynych_server::{
    Door, Facts, Home, Outside, Server, Service, Update, Wish, home_door, home_of, new_link, push, router,
};
use http_body_util::BodyExt as _;
use phone::{Phone, client};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::test;
use tower::ServiceExt as _;

const HOST: &str = "try.gorynych.localhost:8800";
const OUTSIDE: &str = "hq.example.com";
const ORIGIN: &str = "https://hq.example.com";

struct Desk {
    /// What this Mac reaches, and what the connection to the outside will reach.
    home: Router,
    outside: Router,
    server: Arc<Server>,
    core: Arc<Core>,
    project: String,
    dir: tempfile::TempDir,
}

struct Said {
    status: StatusCode,
    cookie: Option<String>,
    headers: axum::http::HeaderMap,
    body: Value,
}

impl Said {
    fn new_cookie(&self) -> String {
        self.cookie.as_ref().unwrap_or_else(|| panic!("no cookie: {}", self.body)).split(';').next().unwrap().to_owned()
    }
}

/// The `git` of macOS looks for the real one when it is used for the first time after a start. On a slow Mac that takes longer than the core
/// waits for an answer, and here it would come in the middle of some test.
fn wake_git() {
    static ONCE: Once = Once::new();
    ONCE.call_once(|| drop(std::process::Command::new("git").arg("--version").output()));
}

impl Desk {
    async fn new() -> Self {
        gorynych_stand_in::install();
        wake_git();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Проект");
        std::fs::create_dir(&folder).unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        let server = Server::new(core.clone(), 8800, Some(ORIGIN));
        server.live_in("try");
        let [home, outside] = [Door::Home, Door::Outside].map(|door| router(server.clone(), door));
        Self { home, outside, server, core, project, dir }
    }

    async fn send(&self, request: Request<Body>) -> Said {
        self.through(&self.home, request).await
    }

    async fn through(&self, door: &Router, request: Request<Body>) -> Said {
        let answer = door.clone().oneshot(request).await.unwrap();
        let (status, headers) = (answer.status(), answer.headers().clone());
        let cookie = headers.get(header::SET_COOKIE).map(|value| value.to_str().unwrap().to_owned());
        let bytes = answer.into_body().collect().await.unwrap().to_bytes();
        let body = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes)));
        Said { status, cookie, headers, body }
    }

    async fn get(&self, cookie: &str, path: &str) -> Said {
        self.send(Request::get(path).header("host", HOST).header("cookie", cookie).body(Body::empty()).unwrap()).await
    }

    async fn post(&self, cookie: &str, path: &str, body: Value) -> Said {
        let request = Request::post(path).header("host", HOST).header("cookie", cookie).header("x-gorynych", "1");
        self.send(request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap()).await
    }

    /// Asks, and is gone before there is an answer: a phone in a train, a page that was closed.
    async fn ask_and_go(&self, cookie: &str, request: axum::http::request::Builder, body: Value) {
        let request = request.header("host", HOST).header("cookie", cookie).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap();
        let mut asked = pin!(self.send(request));
        poll_fn(|context| {
            let _ = asked.as_mut().poll(context);
            Poll::Ready(())
        })
        .await;
    }

    /// A request over the public address, as the tunnel brings it.
    async fn outside(&self, cookie: &str, path: &str, body: Value) -> Said {
        self.changes_outside(Request::post(path), cookie, body).await
    }

    async fn set_outside(&self, cookie: &str, changes: Value) -> Said {
        self.changes_outside(Request::patch("/api/settings"), cookie, changes).await
    }

    async fn changes_outside(&self, request: axum::http::request::Builder, cookie: &str, body: Value) -> Said {
        let request =
            request.header("host", OUTSIDE).header("origin", ORIGIN).header("cookie", cookie).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap();
        self.through(&self.outside, request).await
    }

    async fn look(&self, cookie: &str, path: &str) -> Said {
        let request = Request::get(path).header("host", OUTSIDE).header("cookie", cookie);
        self.through(&self.outside, request.body(Body::empty()).unwrap()).await
    }

    async fn show(&self, cookie: &str, phone: &Phone, question: &str) -> Said {
        let words = client("webauthn.get", question, ORIGIN);
        let (data, signature) = phone.sign(&words, OUTSIDE);
        let face = json!({ "id": BASE64.encode(&phone.id), "client": BASE64.encode(&words), "data": BASE64.encode(data),
            "signature": BASE64.encode(signature), "name": "iPhone, приложение" });
        self.outside(cookie, "/api/face/done", face).await
    }

    /// The service as a part of an app that does what it is asked and remembers it.
    fn app(&self) -> Arc<Mutex<Vec<PathBuf>>> {
        let shown = Arc::new(Mutex::new(Vec::new()));
        let done = shown.clone();
        self.server.belongs_to(Box::new(move |wish| match wish {
            Wish::Folder(chosen) => chosen.send(Some("/Users/me/site".into())).unwrap(),
            Wish::Renew => done.lock().unwrap().push("the newer version".into()),
            Wish::Restart => done.lock().unwrap().push("once more".into()),
            Wish::Microphone => done.lock().unwrap().push("the settings of the microphone".into()),
            Wish::Print => done.lock().unwrap().push("the printer".into()),
            Wish::Slate(wish) => done.lock().unwrap().push(format!("{wish:?}").into()),
            Wish::Reveal(path) | Wish::Open(path) | Wish::AirDrop(path) => done.lock().unwrap().push(path),
            // What is told about the door is in entrance.rs.
            Wish::Tell(_) | Wish::TakeBack(_) => {}
            Wish::Owner { tell, .. } => tell.send(false).unwrap(),
            Wish::Facts { at_login, tell } => {
                let facts =
                    Facts { at_login: at_login.unwrap_or_default(), notices: Some(true), keys: None, aside: None };
                tell.send(Ok(facts)).unwrap();
            }
        }));
        shown
    }

    /// Requests of the page in the window of the app.
    fn window(&self) -> impl AsyncFn(&str, &str, Value) -> Said {
        let key = self.server.window_key().unwrap();
        async move |method, path, body| {
            let request = Request::builder().method(method).uri(path).header("host", "127.0.0.1:8800");
            let request = request.header("user-agent", format!("Mozilla/5.0{key}")).header("x-gorynych", "1");
            let request = request.header("content-type", "application/json");
            self.send(request.body(Body::from(body.to_string())).unwrap()).await
        }
    }

    async fn question(&self) -> String {
        self.outside("", "/api/face", json!({})).await.body["challenge"].as_str().unwrap().to_owned()
    }

    /// The whole way in from outside: the link, then the face.
    async fn phone(&self, phone: &Phone) -> String {
        let said = self.outside("", "/api/pair", json!({ "code": self.code(), "name": "iPhone" })).await;
        let cookie = said.new_cookie();
        let asked = self.outside(&cookie, "/api/face/new", json!({})).await.body;
        let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), ORIGIN);
        let key = json!({ "client": BASE64.encode(words), "attestation": BASE64.encode(phone.attestation(OUTSIDE)) });
        let kept = self.outside(&cookie, "/api/face/new/done", key).await;
        assert_eq!(kept.status, StatusCode::OK, "{}", kept.body);
        cookie
    }

    /// Lets time pass for every device.
    fn later(&self, change: &str) {
        let db = rusqlite::Connection::open(self.dir.path().join("data/gorynych.db")).unwrap();
        db.execute(&format!("UPDATE device SET {change}"), []).unwrap();
    }

    /// Connects a device the way a person does, and gives its cookie.
    async fn device(&self, name: &str) -> String {
        let code = self.code();
        let said = self.post("", "/api/pair", json!({ "code": code, "name": name })).await;
        assert_eq!(said.status, StatusCode::OK);
        said.new_cookie()
    }

    /// Disconnects a device by its name, from the Mac.
    async fn disconnect(&self, mac: &str, name: &str) {
        let devices = self.get(mac, "/api/devices").await.body;
        let lost = devices.as_array().unwrap().iter().find(|device| device["name"] == name).unwrap()["id"].clone();
        let request = Request::delete(format!("/api/devices/{}", lost.as_str().unwrap()));
        let request = request.header("host", HOST).header("cookie", mac).header("x-gorynych", "1");
        assert_eq!(self.send(request.body(Body::empty()).unwrap()).await.status, StatusCode::OK);
    }

    fn code(&self) -> String {
        let (url, _) = new_link("http://x", |code, ends| self.core.add_link(code, ends, None)).unwrap();
        url.split_once('#').unwrap().1.to_owned()
    }
}

#[test(flavor = "multi_thread")]
async fn a_stranger_gets_nothing_but_the_page() {
    let desk = Desk::new().await;
    for path in
        ["/api/state", "/api/stream", "/api/folders", "/api/devices", "/api/chats/x/events", "/api/outside/pauses"]
    {
        let said = desk.get("gorynych=0123", path).await;
        assert_eq!(
            (said.status, said.body["code"].as_str()),
            (StatusCode::UNAUTHORIZED, Some("not_connected")),
            "{path}"
        );
    }
    let said = desk.post("", "/api/projects", json!({ "path": "/tmp" })).await;
    assert_eq!(said.status, StatusCode::UNAUTHORIZED);
    assert_eq!(desk.get("", "/api/hello").await.body, json!({ "connected": false, "needs": null }));
    let page = desk.get("", "/chat/some-chat").await;
    assert_eq!(page.status, StatusCode::OK);
    assert!(page.headers["content-type"].to_str().unwrap().starts_with("text/html"));
    assert!(page.headers["content-security-policy"].to_str().unwrap().contains("frame-ancestors 'none'"));
    assert_eq!(desk.get("", "/missing.js").await.status, StatusCode::NOT_FOUND);
}

#[test(flavor = "multi_thread")]
async fn a_phone_far_away_gets_large_files_pressed_and_never_comes_without_a_seal() {
    let desk = Desk::new().await;
    let page = desk.look("", "/").await;
    assert_eq!(page.headers["strict-transport-security"], "max-age=31536000");
    assert!(
        !desk.get("", "/").await.headers.contains_key("strict-transport-security"),
        "this Mac itself comes by http"
    );
    let html = page.body.as_str().unwrap();
    // Without a build of the page there is only a word about that.
    // The one that the page begins with. The small ones that come later stand in it as well.
    let scripts = html.split("src=\"").filter_map(|rest| rest.split('"').next());
    let Some(script) = scripts.filter(|one| one.starts_with("/assets/")).find(|one| one.ends_with(".js")) else {
        return;
    };
    let ask = async |reads: &str| {
        let request = Request::get(script).header("host", OUTSIDE).header("accept-encoding", reads);
        let answer = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!((answer.status(), &answer.headers()["content-type"]), (StatusCode::OK, &KIND));
        let pressed = answer.headers().get("content-encoding").cloned();
        assert_eq!(answer.headers().contains_key("vary"), pressed.is_some());
        (pressed, answer.into_body().collect().await.unwrap().to_bytes().len())
    };
    const KIND: axum::http::HeaderValue = axum::http::HeaderValue::from_static("text/javascript; charset=utf-8");
    let ((pressed, few), (whole, many)) = (ask("gzip, deflate, br").await, ask("gzip, deflate").await);
    assert_eq!((pressed.unwrap().to_str().unwrap(), whole), ("br", None));
    assert!(few * 3 < many, "{few} of {many}");
}

#[test(flavor = "multi_thread")]
async fn a_link_connects_one_device_once() {
    let desk = Desk::new().await;
    let code = desk.code();
    let first = desk.post("", "/api/pair", json!({ "code": code, "name": "iPhone" })).await;
    let cookie = first.cookie.unwrap();
    for part in ["HttpOnly", "SameSite=Strict", "Path=/"] {
        assert!(cookie.contains(part), "{cookie}");
    }
    let cookie = cookie.split(';').next().unwrap();
    assert_eq!(desk.get(cookie, "/api/hello").await.body, json!({ "connected": true, "needs": null }));
    let second = desk.post("", "/api/pair", json!({ "code": code, "name": "Чужой" })).await;
    assert_eq!((second.status, second.cookie), (StatusCode::GONE, None));
    let devices = desk.get(cookie, "/api/devices").await.body;
    assert_eq!(
        (devices.as_array().unwrap().len(), &devices[0]["name"], &devices[0]["current"]),
        (1, &json!("iPhone"), &json!(true))
    );
}

#[test(flavor = "multi_thread")]
async fn an_old_link_is_dead() {
    let desk = Desk::new().await;
    let (url, _) = new_link("http://x", |code, _| desk.core.add_link(code, 1, None)).unwrap();
    let code = url.split_once('#').unwrap().1;
    let said = desk.post("", "/api/pair", json!({ "code": code, "name": "x" })).await;
    assert_eq!(said.status, StatusCode::GONE);
}

#[test(flavor = "multi_thread")]
async fn over_the_public_address_the_cookie_never_travels_in_the_open() {
    let desk = Desk::new().await;
    let said = desk.outside("", "/api/pair", json!({ "code": desk.code(), "name": "iPhone" })).await;
    assert!(said.cookie.unwrap().ends_with("; Secure"));
    let mac = desk.device("Mac").await;
    let link = desk.post(&mac, "/api/devices/link", json!({})).await.body;
    assert!(link["url"].as_str().unwrap().starts_with("https://hq.example.com/connect#"), "{link}");
}

#[test(flavor = "multi_thread")]
async fn a_foreign_page_cannot_use_a_connected_browser() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let request = |host: &str| {
        Request::post("/api/chats")
            .header("host", host)
            .header("cookie", &cookie)
            .header("content-type", "application/json")
    };
    let body = || Body::from("{}");
    let form = desk.send(request(HOST).body(body()).unwrap()).await;
    assert_eq!(form.body["code"], "foreign_page");
    let script = desk
        .send(request(HOST).header("x-gorynych", "1").header("origin", "https://evil.example").body(body()).unwrap())
        .await;
    assert_eq!(script.body["code"], "foreign_page");
    // A name of theirs that points at this Mac.
    let renamed = Request::get("/api/state")
        .header("host", "evil.example:8800")
        .header("cookie", &cookie)
        .body(Body::empty())
        .unwrap();
    assert_eq!(desk.send(renamed).await.body["code"], "wrong_address");
}

#[test(flavor = "multi_thread")]
async fn a_chat_goes_from_the_request_to_the_stream() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }, { "accountId": "codex/own", "mode": "edits" }], "text": "привет" });
    let chat = desk.post(&cookie, "/api/chats", new.clone()).await.body;
    assert_eq!((&chat["title"], chat["members"].as_array().unwrap().len()), (&json!("привет"), 2));
    // The phone lost the answer and asks again.
    assert_eq!(desk.post(&cookie, "/api/chats", new).await.body["id"], chat["id"]);
    let mut stream = Stream::open(&desk, &cookie, "/api/stream?after=0").await;
    let first = stream.next().await.unwrap();
    assert_eq!((&first["type"], first["state"]["chats"].as_array().unwrap().len()), (&json!("snapshot"), 1));
    let mut answers = 0;
    while answers < 2 {
        let push = stream.next().await.unwrap();
        answers += usize::from(push["event"]["body"] == json!({ "kind": "answer", "text": "Ты сказал: привет" }));
    }
    let page = desk.get(&cookie, &format!("/api/chats/{}/events?limit=1", chat["id"].as_str().unwrap())).await.body;
    assert_eq!((page["events"].as_array().unwrap().len(), &page["more"]), (1, &json!(true)));
}

#[test(flavor = "multi_thread")]
async fn a_chat_is_found_thrown_away_brought_back_and_erased() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "Поставь ёлку" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let send = async |method: &str, path: &str, body: Value| {
        let request = Request::builder().method(method).uri(path).header("host", HOST).header("cookie", &cookie);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        desk.send(request.body(Body::from(body.to_string())).unwrap()).await
    };
    let path = format!("/api/chats/{chat}");
    let find = "/api/search?q=%D0%95%D0%9B%D0%9A%D0%A3";
    let found = desk.get(&cookie, find).await.body;
    assert_eq!((&found["hits"][0]["chatId"], &found["hits"][0]["marks"]), (&json!(chat), &json!([[8, 12]])), "{found}");
    let inside = desk.get(&cookie, &format!("{find}&chat={chat}")).await.body;
    assert!(
        inside["hits"].as_array().unwrap().iter().all(|hit| hit["seq"].is_i64()),
        "places in the chat, and no title: {inside}"
    );
    assert_eq!(desk.get(&cookie, &format!("{find}&chat=another")).await.body["hits"], json!([]));
    assert_eq!(send("DELETE", &path, json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY, "not from the list");
    assert!(send("PATCH", &path, json!({ "deleted": true })).await.body["deletedAt"].is_string());
    let in_the_trash = desk.get(&cookie, find).await.body["hits"].clone();
    assert_eq!(in_the_trash[0]["chatId"], json!(chat), "whoever looks for it may have thrown it away: {in_the_trash}");
    assert!(send("PATCH", &path, json!({ "deleted": false })).await.body["deletedAt"].is_null());
    send("PATCH", &path, json!({ "deleted": true })).await;
    assert_eq!(send("DELETE", &path, json!({})).await.status, StatusCode::OK);
    assert_eq!(desk.get(&cookie, find).await.body["hits"], json!([]), "erased for good");
    assert_eq!(send("DELETE", "/api/trash", json!({})).await.status, StatusCode::OK);
    assert_eq!(desk.get(&cookie, "/api/state").await.body["chats"], json!([]));
}

/// The person has gone away and left the chat open on the Mac. The window still lies in front, and until 0.12.1 everything that came there
/// counted as read: the phone heard nothing of the very chat that mattered most.
#[test(flavor = "multi_thread")]
async fn a_chat_that_lies_open_before_nobody_is_not_read_until_somebody_is_back() {
    let desk = Desk::new().await;
    let is_here = Arc::new(AtomicBool::new(false));
    let sense = is_here.clone();
    desk.server.feel(move || sense.load(Ordering::Relaxed));
    let (mac, phone) = (desk.device("Mac").await, desk.phone(&Phone::new(1)).await);
    let new =
        json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "привет" });
    let made = desk.post(&mac, "/api/chats", new).await.body;
    let chat = made["id"].as_str().unwrap().to_owned();
    let unread = async || desk.get(&mac, "/api/state").await.body["chats"][0]["unread"].clone();
    // How far the window shows the chat.
    let end = async || {
        let page = desk.get(&mac, &format!("/api/chats/{chat}/events?limit=1")).await.body;
        json!({ "seq": page["events"][0]["seq"] })
    };
    let until = async |wanted: bool| {
        let looked = async {
            while unread().await != wanted {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        tokio::time::timeout(Duration::from_secs(10), looked).await.expect("it stays as it was");
    };
    until(true).await;
    let path = format!("/api/chats/{chat}/look");
    assert_eq!(desk.post(&mac, &path, end().await).await.status, StatusCode::OK);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(unread().await, true, "nobody sits there");
    is_here.store(true, Ordering::Relaxed);
    until(false).await;

    // Whoever holds a phone in the hand is there.
    is_here.store(false, Ordering::Relaxed);
    let more = json!({ "key": "m", "text": "ещё", "to": [made["members"][0]["id"]] });
    assert_eq!(desk.post(&mac, &format!("/api/chats/{chat}/messages"), more).await.status, StatusCode::OK);
    until(true).await;
    assert_eq!(desk.outside(&phone, &path, end().await).await.status, StatusCode::OK);
    until(false).await;
}

#[test(flavor = "multi_thread")]
async fn whether_news_come_to_a_phone_can_be_read_and_a_no_is_remembered() {
    let desk = Desk::new().await;
    let (mac, phone) = (desk.device("Mac").await, desk.phone(&Phone::new(1)).await);
    let here = async || desk.look(&phone, "/api/push").await.body;
    let first = here().await;
    assert_eq!((&first["on"], &first["refused"], &first["last"]), (&json!(false), &json!(false), &Value::Null));
    assert_eq!(desk.get(&mac, "/api/push/phones").await.body, json!([]), "nobody has asked for any");
    // Nobody listens at this address, so the service does not answer.
    let keys = json!({ "p256dh": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "auth": "BTBZMqHH6r4Tts7J_aSIgg" });
    let mine = json!({ "endpoint": "http://127.0.0.1:9/phone", "keys": keys });
    assert_eq!(desk.outside(&phone, "/api/push", mine).await.status, StatusCode::OK);
    let id = desk
        .get(&mac, "/api/devices")
        .await
        .body
        .as_array()
        .unwrap()
        .iter()
        .find(|one| one["name"] == "iPhone")
        .unwrap()["id"]
        .clone();
    let tried = desk.post(&mac, "/api/push/try", json!({ "device": id })).await.body;
    assert!(tried["what"] == "try" && tried["status"].is_null() && tried["why"].is_string(), "{tried}");
    assert_eq!(here().await["last"], tried);
    let phones = desk.get(&mac, "/api/push/phones").await.body;
    assert_eq!((&phones[0]["name"], &phones[0]["on"], &phones[0]["last"]), (&json!("iPhone"), &json!(true), &tried));
    // A phone tries itself, and nobody else.
    let foreign = desk.get(&mac, "/api/devices").await.body[0]["id"].clone();
    if foreign != id {
        assert_eq!(
            desk.outside(&phone, "/api/push/try", json!({ "device": foreign })).await.status,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    let no = Request::delete("/api/push").header("host", OUTSIDE).header("cookie", &phone).header("x-gorynych", "1");
    desk.through(&desk.outside, no.body(Body::empty()).unwrap()).await;
    let after = here().await;
    assert_eq!(
        (&after["on"], &after["refused"]),
        (&json!(false), &json!(true)),
        "the page must not ask for another address"
    );
    let mine = json!({ "endpoint": "http://127.0.0.1:9/phone", "keys": keys });
    desk.outside(&phone, "/api/push", mine).await;
    assert_eq!(here().await["refused"], false);
}

#[test(flavor = "multi_thread")]
async fn a_disconnected_device_is_cut_off_at_once() {
    let desk = Desk::new().await;
    let (mac, phone) = (desk.device("Mac").await, desk.device("iPhone").await);
    let mut stream = Stream::open(&desk, &phone, "/api/stream").await;
    stream.next().await.unwrap();
    stream.has_begun().await;
    desk.disconnect(&mac, "iPhone").await;
    stream.ends().await;
    assert_eq!(desk.get(&phone, "/api/state").await.status, StatusCode::UNAUTHORIZED);
    assert_eq!(desk.get(&mac, "/api/state").await.status, StatusCode::OK);
}

#[test(flavor = "multi_thread")]
async fn a_refusal_is_in_words_for_the_person() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let said = desk.post(&cookie, "/api/projects", json!({ "path": "/nowhere" })).await;
    assert_eq!((said.status, &said.body["code"]), (StatusCode::UNPROCESSABLE_ENTITY, &json!("refused")));
    assert!(said.body["problem"].as_str().unwrap().contains("Такой папки нет"));
    assert_eq!(desk.get(&cookie, "/api/nothing").await.body["code"], "not_found");
    // Somebody else has ended that server a moment ago.
    let end = Request::delete("/api/left/1-1").header("host", HOST).header("cookie", &cookie).header("x-gorynych", "1");
    let said = desk.send(end.body(Body::empty()).unwrap()).await;
    assert_eq!((said.status, &said.body["code"]), (StatusCode::UNPROCESSABLE_ENTITY, &json!("refused")));
    assert_eq!(said.body["problem"], "Эта программа уже закончилась");
}

#[test(flavor = "multi_thread")]
async fn open_pages_hear_that_there_is_news_and_a_browser_beside_the_app_leaves_the_sound_to_the_app() {
    let desk = Desk::new().await;
    push::follow(&desk.server, push::Pace::default()).unwrap();
    let browser = desk.device("Mac").await;
    let mut browser = Stream::open(&desk, &browser, "/api/stream").await;
    let say = |text: &str| {
        let member =
            NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Ask, role: None };
        desk.core.create_chat(&desk.project, &[member], Some(text)).unwrap().id
    };
    for (text, sound) in [("привет", "ready"), ("ошибка", "wrong"), ("команда", "asks")] {
        let rings = json!({ "type": "rings", "chatId": say(text), "sound": sound });
        assert_eq!(browser.until("rings").await.last(), Some(&rings));
    }

    desk.app();
    let phone = desk.phone(&Phone::new(1)).await;
    let mut phone = Stream::through(&desk.outside, OUTSIDE, &phone, "/api/stream").await;
    let mut window = Stream::window(&desk, "/api/stream").await;
    let chat = say("привет");
    for page in [&mut phone, &mut window] {
        assert_eq!(page.until("rings").await.last().unwrap()["chatId"], json!(chat));
    }
    // One goes after the other, so a sound would have come first.
    desk.server.tell_update(Update { version: "9.0.0".into(), problem: None });
    let heard = browser.until("update").await;
    assert!(heard.iter().all(|push| push["type"] != "rings"), "{heard:?}");
}

#[test(flavor = "multi_thread")]
async fn how_the_app_itself_is_can_be_seen_from_everywhere_and_only_the_mac_acts() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let phone = desk.phone(&Phone::new(1)).await;
    std::fs::create_dir_all(desk.dir.path().join("data/drawn/x")).unwrap();
    for path in ["/api/health", "/api/health/disk", "/api/health/troubles"] {
        let (here, there) = (desk.get(&mac, path).await, desk.look(&phone, path).await);
        assert_eq!((here.status, there.status), (StatusCode::OK, StatusCode::OK), "{path}");
    }
    assert!(desk.look(&phone, "/api/health").await.body["since"].is_string());
    let said = desk.outside(&phone, "/api/health/free", json!({ "what": "disk" })).await;
    assert!(said.body["problem"].as_str().unwrap().contains("только на самом Mac"), "{}", said.body);
    assert!(desk.dir.path().join("data/drawn").exists());
    for what in ["memory", "disk"] {
        assert_eq!(desk.post(&mac, "/api/health/free", json!({ "what": what })).await.status, StatusCode::OK);
    }
    assert!(!desk.dir.path().join("data/drawn").exists());
}

#[test(flavor = "multi_thread")]
async fn when_the_page_does_not_open_a_plain_one_says_what_lives_and_shows_every_chat() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let phone = desk.phone(&Phone::new(1)).await;
    let member = |account: &str| NewMember {
        account_id: account.into(),
        model: None,
        effort: None,
        mode: Mode::Ask,
        role: None,
    };
    let words = "<script>alert(1)</script> & 'команда'";
    let members = [member("claude/own"), member("codex/own")];
    let chat = desk.core.create_chat(&desk.project, &members, Some(words)).unwrap();
    let title = Some("Чат <b>жирный</b>".to_owned());
    desk.core.change_chat(&chat.id, &ChatChange { title, ..ChatChange::default() }).unwrap();
    let ends = async {
        while desk.core.events(&chat.id, None, 100).unwrap().0.iter().filter(|event| event.member_id.is_some()).count()
            < 4
        {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(30), ends).await.unwrap();
    let place = format!("/state/chat/{}", chat.id);
    let read = async |cookie: &str, path: &str| desk.get(cookie, path).await.body.as_str().unwrap().to_owned();

    for path in ["/state", "/state/log", &place, &format!("{place}/markdown")] {
        for said in [read("", path).await, desk.look("", path).await.body.as_str().unwrap().to_owned()] {
            assert!(
                said.contains("Сначала войди") && !said.contains("alert") && !said.contains("жирный"),
                "{path}: {said}"
            );
        }
    }
    for page in [read(&mac, "/state").await, desk.look(&phone, "/state").await.body.as_str().unwrap().to_owned()] {
        assert!(page.contains("на месте, всего 1"), "{page}");
        // It is switched off, and nothing is wrong with that.
        assert!(page.contains("Дорога к телефону: <span>доступ снаружи выключен</span>"), "{page}");
        let places =
            ["Последние ошибки", "Скопировать отчёт", "Что живо", "Чаты простым текстом"].map(|words| page.find(words));
        assert!(places.iter().all(Option::is_some) && places.is_sorted(), "{places:?} {page}");
        assert!(
            page.contains("запущен сегодня в ") || page.contains("запущен вчера в ") || cfg!(not(target_os = "macos")),
            "{page}"
        );
        assert!(page.contains(&format!("href=\"{place}\"><u>Чат &lt;b&gt;жирный&lt;/b&gt;</u>")), "{page}");
        // Nothing of the built page is in it, and only the window of the app can begin anew.
        assert!(!page.contains("/assets/") && !page.contains("Перезапустить"), "{page}");
        assert!(page.contains("Gorynych ") && page.contains("disk: "), "the report: {page}");
    }
    let page = read(&mac, &place).await;
    assert!(page.contains("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &#39;команда&#39;"), "{page}");
    assert!(page.contains("<b>Claude</b>") && page.contains("Ты сказал: ") && page.contains("<b>Codex</b>"), "{page}");
    // What is written there goes to whom the person has spoken last.
    let [first, second] = [0, 1].map(|place| &chat.members[place].id);
    assert!(page.contains(&format!("data-to=\"[&quot;{first}&quot;,&quot;{second}&quot;]\"")), "{page}");
    let file = desk.get(&mac, &format!("{place}/markdown")).await;
    assert!(file.headers[header::CONTENT_DISPOSITION].to_str().unwrap().starts_with("attachment; filename*="));
    assert!(file.body.as_str().unwrap().starts_with("# Чат <b>жирный</b>\n\n- Папка: "), "{}", file.body);
    assert!(read(&mac, "/state/chat/nobody").await.contains("Этот чат не открылся"));

    let done = desk.app();
    let window = desk.window();
    assert!(window("GET", "/state", json!({})).await.body.as_str().unwrap().contains("Перезапустить"));
    assert_eq!(desk.post(&mac, "/api/app/restart", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(window("POST", "/api/app/restart", json!({})).await.status, StatusCode::OK);
    assert_eq!(*done.lock().unwrap(), [PathBuf::from("once more")]);
}

#[test(flavor = "multi_thread")]
async fn on_the_plain_page_somebody_who_waits_gets_a_yes_and_is_stopped() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let member = NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Ask, role: None };
    let chat = desk.core.create_chat(&desk.project, &[member], Some("команда")).unwrap();
    let place = format!("/state/chat/{}", chat.id);
    let wait = async {
        loop {
            let page = desk.get(&mac, &place).await.body.as_str().unwrap().to_owned();
            if page.contains("Разрешить") {
                return page;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    let page = tokio::time::timeout(Duration::from_secs(30), wait).await.unwrap();
    assert!(page.contains("rm -rf dist") && page.contains("data-goes-on") && page.contains("Остановить"), "{page}");
    // The buttons say themselves what they ask for.
    let ask = page.split("data-ask=\"").find(|part| part.starts_with("/api/asks/")).unwrap().split('"').next().unwrap();
    assert_eq!(desk.post(&mac, ask, json!({ "allow": true })).await.status, StatusCode::OK);
    let ends = async {
        while !desk.get(&mac, &place).await.body.as_str().unwrap().contains("Ответ был: да") {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(30), ends).await.unwrap();
    assert!(!desk.get(&mac, &place).await.body.as_str().unwrap().contains("Разрешить"), "it was answered");
}

/// Every other page stands still then, and nobody could say why.
#[test(flavor = "multi_thread")]
async fn while_somebody_holds_the_core_the_plain_page_comes_all_the_same_and_says_so() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let core = desk.core.clone();
    // Longer than the page waits.
    let holds = std::thread::spawn(move || core.stand_still(Duration::from_secs(6)));
    tokio::time::sleep(Duration::from_millis(200)).await;
    let page = desk.get(&mac, "/state").await.body.as_str().unwrap().to_owned();
    assert!(page.contains("Служба жива, но чаты не отвечают"), "{page}");
    holds.join().unwrap();
    assert!(desk.get(&mac, "/state").await.body.as_str().unwrap().contains("Чаты: <span class=\"good\">на месте"));
}

#[test(flavor = "multi_thread")]
async fn a_page_says_whether_anybody_can_see_it() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    // The window of the app is closed, and its page goes on listening.
    let mut window = Stream::open(&desk, &cookie, "/api/stream?page=window&seen=false").await;
    window.next().await.unwrap();
    assert!(!desk.core.somebody_looks());
    for seen in [true, false] {
        let said = desk.post(&cookie, "/api/page", json!({ "page": "window", "seen": seen })).await;
        assert_eq!((said.status, desk.core.somebody_looks()), (StatusCode::OK, seen));
    }
    // One from before this says nothing about itself, and is taken for one that is seen for as long as it listens.
    let mut other = Stream::open(&desk, &cookie, "/api/stream").await;
    other.next().await.unwrap();
    assert!(desk.core.somebody_looks());
    drop(other);
    assert!(!desk.core.somebody_looks());
}

#[test(flavor = "multi_thread")]
async fn folders_are_shown_inside_the_home_only() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let home = desk.get(&cookie, "/api/folders").await.body;
    assert!(home["parent"].is_null() && home["folders"].is_array(), "{home}");
    let names = home["folders"]
        .as_array()
        .unwrap()
        .iter()
        .map(|folder| folder["name"].as_str().unwrap().to_owned())
        .collect::<Vec<_>>();
    assert!(!names.iter().any(|name| name.starts_with('.') || name == "Library"), "{names:?}");
    for path in ["/etc", "/Users", "/"] {
        assert_eq!(
            desk.get(&cookie, &format!("/api/folders?path={path}")).await.status,
            StatusCode::UNPROCESSABLE_ENTITY,
            "{path}"
        );
    }
}

#[test(flavor = "multi_thread")]
async fn a_folder_is_reached_by_a_path_or_a_name_or_the_window_of_macos() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let home = std::env::home_dir().unwrap();
    let there = desk.get(&cookie, "/api/folders?path=~").await.body;
    assert_eq!((&there["path"], &there["home"]), (&json!(home), &json!(home)));
    let found = desk.get(&cookie, "/api/folders/find?q=%20").await.body;
    assert_eq!(found["folders"], json!([]), "nothing is wanted, nothing is found");
    // The window of macOS can only be shown to whoever sits in front of it.
    desk.app();
    assert_eq!(
        desk.post(&cookie, "/api/folders/choose", json!({})).await.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "a browser"
    );
    let window = desk.window();
    assert_eq!(window("POST", "/api/folders/choose", json!({})).await.body, json!({ "path": "/Users/me/site" }));
}

#[test(flavor = "multi_thread")]
async fn a_phone_can_ask_for_a_copy_but_only_the_mac_brings_something_back_or_chooses_the_folder() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let phone = desk.phone(&Phone::new(7)).await;
    let member =
        NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Program, role: None };
    let chat = desk.core.create_chat(&desk.project, &[member], None).unwrap();
    desk.core.change_chat(&chat.id, &ChatChange { title: Some("Вход".into()), ..ChatChange::default() }).unwrap();

    assert_eq!(desk.outside(&phone, "/api/copies", json!({})).await.status, StatusCode::OK);
    let copies = loop {
        let copies = desk.look(&phone, "/api/copies").await.body;
        if copies["list"].as_array().is_some_and(|list| !list.is_empty()) && copies["doing"].is_null() {
            break copies;
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    };
    assert_eq!((&copies["isUsual"], &copies["problem"]), (&json!(true), &Value::Null));
    let name = copies["list"][0]["name"].as_str().unwrap().replace(' ', "%20");
    let inside = desk.look(&phone, &format!("/api/copies/{name}")).await.body;
    assert_eq!((&inside["chats"], &inside["missing"]), (&json!(1), &json!(0)));

    let back = format!("/api/copies/{name}/return");
    let refused = desk.outside(&phone, &back, json!({})).await;
    assert_eq!(refused.body["problem"], "Это можно сделать только на самом Mac");
    assert_eq!(desk.post(&mac, &back, json!({})).await.status, StatusCode::OK);
    let choose = |host: &str, cookie: &str| {
        let request =
            Request::put("/api/copies/folder").header("host", host).header("origin", format!("https://{host}"));
        let request =
            request.header("cookie", cookie).header("x-gorynych", "1").header("content-type", "application/json");
        request.body(Body::from(json!({ "path": null }).to_string())).unwrap()
    };
    let refused = desk.through(&desk.outside, choose(OUTSIDE, &phone)).await;
    assert_eq!(refused.body["problem"], "Это можно сделать только на самом Mac");

    // The Finder stands before whoever has the window of the app.
    let shown = desk.app();
    assert_eq!(
        desk.post(&mac, "/api/copies/reveal", json!({})).await.status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "a browser"
    );
    let window = desk.window();
    let which = json!({ "name": copies["list"][0]["name"] });
    assert_eq!(window("POST", "/api/copies/reveal", which).await.status, StatusCode::OK);
    assert_eq!(
        window("POST", "/api/copies/reveal", json!({ "name": "../gorynych.db" })).await.body["problem"],
        "Такой копии нет"
    );
    assert!(shown.lock().unwrap()[0].ends_with(copies["list"][0]["name"].as_str().unwrap()));

    // All chats as files, for whoever wants to take them away.
    let packed = desk.look(&phone, "/api/chats.zip").await;
    assert_eq!(
        (packed.status, &packed.headers[header::CONTENT_TYPE]),
        (StatusCode::OK, &"application/zip".parse().unwrap())
    );
    assert!(packed.headers[header::CONTENT_DISPOSITION].to_str().unwrap().ends_with(".zip"));
    assert!(packed.body.as_str().unwrap().starts_with("PK"));
    assert_eq!(desk.look("", "/api/chats.zip").await.status, StatusCode::UNAUTHORIZED, "a stranger");
}

#[test(flavor = "multi_thread")]
async fn only_the_window_of_the_app_reaches_the_app() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let version = desk.get(&cookie, "/api/app").await.body;
    assert_eq!(version, json!({ "version": env!("CARGO_PKG_VERSION") }));
    let done = desk.app();
    let window = desk.window();
    assert_eq!(desk.get(&cookie, "/api/app").await.body, version, "a browser");
    let known = window("GET", "/api/app", json!({})).await.body;
    assert_eq!(known["window"], json!({ "atLogin": false, "notices": true }));
    assert_eq!(window("PATCH", "/api/app", json!({ "atLogin": true })).await.body["atLogin"], true);
    let reveal = format!("/api/projects/{}/reveal", desk.project);
    assert_eq!(desk.post(&cookie, &reveal, json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(window("POST", &reveal, json!({})).await.status, StatusCode::OK);
    assert_eq!(window("POST", "/api/projects/other/reveal", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    // Working copies of the project as well, but not any folder that a page can name.
    let any = window("POST", &format!("{reveal}?path=/etc"), json!({})).await;
    assert_eq!(any.body["problem"], "Такой рабочей копии у проекта нет");
    assert!(matches!(done.lock().unwrap().as_slice(), [path] if path.ends_with("Проект")), "{done:?}");
    done.lock().unwrap().clear();
    let microphone = "/api/app/microphone";
    assert_eq!(desk.post(&cookie, microphone, json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY, "a browser");
    assert_eq!(window("POST", microphone, json!({})).await.status, StatusCode::OK);
    assert_eq!(*done.lock().unwrap(), [PathBuf::from("the settings of the microphone")]);
    done.lock().unwrap().clear();
    assert_eq!(desk.post(&cookie, "/api/app/print", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(window("POST", "/api/app/print", json!({})).await.status, StatusCode::OK);
    assert_eq!(*done.lock().unwrap(), [PathBuf::from("the printer")]);
    done.lock().unwrap().clear();

    // The slate of the companion on the desktop.
    let slate = "/api/app/slate";
    let chat = json!({ "wish": { "chat": "c-1" } });
    assert_eq!(desk.post(&cookie, slate, chat.clone()).await.status, StatusCode::UNPROCESSABLE_ENTITY, "a browser");
    for wish in [json!({ "wish": "close" }), chat] {
        assert_eq!(window("POST", slate, wish).await.status, StatusCode::OK);
    }
    assert!(!window("POST", slate, json!({ "wish": "dance" })).await.status.is_success());
    assert_eq!(*done.lock().unwrap(), ["Close", "Chat(\"c-1\")"].map(PathBuf::from));
    done.lock().unwrap().clear();

    // A newer version: everybody hears of it, and only the window of the app lets it take its place.
    let renew = "/api/app/update";
    let none = window("POST", renew, json!({})).await;
    assert_eq!(none.body["problem"], "Новой версии нет");
    let mut stream = Stream::open(&desk, &cookie, "/api/stream").await;
    let mut tell = async |problem: Option<&str>| {
        let update = Update { version: "9.0.0".into(), problem: problem.map(str::to_owned) };
        desk.server.tell_update(update.clone());
        let heard = async {
            loop {
                if let Some(push) = stream.next().await.filter(|push| push["type"] == "update") {
                    return push["update"].clone();
                }
            }
        };
        let heard = tokio::time::timeout(Duration::from_secs(10), heard).await.unwrap();
        assert_eq!(heard, serde_json::to_value(update).unwrap());
    };
    tell(Some("Подпись не наша")).await;
    assert_eq!(window("POST", renew, json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY, "it was no good");
    tell(None).await;
    assert_eq!(desk.get(&cookie, "/api/app").await.body["update"], json!({ "version": "9.0.0" }));
    let mut later = Stream::open(&desk, &cookie, "/api/stream").await;
    assert_eq!(later.next().await.unwrap()["type"], "snapshot");
    assert_eq!(later.next().await.unwrap()["update"]["version"], "9.0.0", "a page that has come later");
    assert_eq!(desk.post(&cookie, renew, json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY, "a browser");
    assert!(done.lock().unwrap().is_empty());
    assert_eq!(window("POST", renew, json!({})).await.status, StatusCode::OK);
    assert_eq!(done.lock().unwrap().as_slice(), [PathBuf::from("the newer version")]);
}

#[test(flavor = "multi_thread")]
async fn parts_checks_skills_and_repeats_go_through() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let send = async |method: &str, path: &str, body: Value| {
        let request = Request::builder().method(method).uri(path).header("host", HOST).header("cookie", &cookie);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        desk.send(request.body(Body::from(body.to_string())).unwrap()).await
    };
    let state = desk.get(&cookie, "/api/state").await.body;
    let names: Vec<&str> =
        state["roles"].as_array().unwrap().iter().map(|role| role["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["Исполнитель", "Проверяющий", "Планировщик", "Дизайнер"]);
    let role = send("POST", "/api/roles", json!({ "name": "Поэт", "words": "Стихами" })).await.body;
    let path = format!("/api/roles/{}", role["id"].as_str().unwrap());
    let changed = send("PUT", &path, json!({ "name": "Поэт", "words": "Прозой", "mode": "plan" })).await.body;
    assert_eq!((&changed["id"], &changed["words"], &changed["mode"]), (&role["id"], &json!("Прозой"), &json!("plan")));
    let members = json!([{ "accountId": "claude/own", "role": role["id"] }, { "accountId": "codex/own" }]);
    let chat =
        send("POST", "/api/chats", json!({ "key": "k", "projectId": desk.project, "members": members })).await.body;
    assert_eq!(chat["members"][0]["role"], role["id"]);
    let (id, by) = (chat["id"].as_str().unwrap(), &chat["members"][1]["id"]);
    let path = format!("/api/chats/{id}");
    let checked = send("PATCH", &path, json!({ "check": { "by": by, "rounds": 2 }, "stage": "готово" })).await.body;
    assert_eq!((&checked["check"]["by"], &checked["stage"]), (by, &json!("готово")));
    let same = send("PATCH", &path, json!({ "title": "Стихи" })).await.body;
    assert_eq!((&same["check"], &same["title"]), (&checked["check"], &json!("Стихи")), "what is not named stays");
    let without = send("PATCH", &path, json!({ "check": null, "stage": null })).await.body;
    assert!(without["check"].is_null() && without["stage"].is_null());
    let member = format!("/api/members/{}", chat["members"][0]["id"].as_str().unwrap());
    assert!(send("PATCH", &member, json!({ "role": "" })).await.body["role"].is_null());
    let skills = desk.get(&cookie, &format!("/api/projects/{}/skills", desk.project)).await.body;
    assert!(skills.as_array().unwrap().iter().any(|skill| skill["name"] == "compact"), "{skills}");
    let rule = json!({ "kind": "at", "time": "09:30", "days": [1, 5] });
    let new = json!({ "chatId": id, "text": "привет", "to": [by], "rule": rule });
    let repeat = send("POST", "/api/repeats", new).await.body;
    assert!(repeat["on"] == true && repeat["next"].is_string(), "{repeat}");
    let path = format!("/api/repeats/{}", repeat["id"].as_str().unwrap());
    let off =
        json!({ "chatId": id, "text": "привет", "to": [by], "rule": { "kind": "every", "minutes": 60 }, "on": false });
    assert!(send("PUT", &path, off).await.body["next"].is_null());
    let now = format!("{path}/now");
    let said = send("POST", &now, json!({ "key": "now" })).await.body;
    assert!(said["seq"].is_number(), "{said}");
    assert_eq!(send("POST", &now, json!({ "key": "now" })).await.body, said, "once per key");
    assert!(send("POST", "/api/repeats/nothing/now", json!({ "key": "other" })).await.body["problem"].is_string());
    assert_eq!(send("DELETE", &path, json!({})).await.status, StatusCode::OK);
    assert_eq!(desk.get(&cookie, "/api/state").await.body["repeats"], json!([]));
}

#[test(flavor = "multi_thread")]
async fn how_far_agents_go_is_set_everywhere_in_a_project_and_with_a_new_chat() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let put = async |path: &str, bounds: Value| {
        let request = Request::put(path).header("host", HOST).header("cookie", &mac).header("x-gorynych", "1");
        desk.send(request.header("content-type", "application/json").body(Body::from(bounds.to_string())).unwrap())
            .await
    };
    let project = desk.project.clone();
    assert_eq!(put("/api/bounds", json!({ "finish": "commit" })).await.status, StatusCode::OK);
    let words = json!({ "words": "Миграции не трогай" });
    assert_eq!(put(&format!("/api/projects/{project}/bounds"), words.clone()).await.status, StatusCode::OK);
    let new = json!({ "key": "k", "projectId": project, "members": [{ "accountId": "claude/own" }], "bounds": { "finish": "draft" } });
    let chat = desk.post(&mac, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let bounds = async || desk.get(&mac, "/api/state").await.body["bounds"].clone();
    let all = json!({ "everywhere": { "finish": "commit" }, "projects": { &project: words }, "chats": { &chat: { "finish": "draft" } } });
    assert_eq!(bounds().await, all);

    assert_eq!(put(&format!("/api/chats/{chat}/bounds"), json!({})).await.status, StatusCode::OK);
    assert_eq!(bounds().await["chats"], json!({}), "what is empty is not set any more");
    for (path, wrong) in
        [("/api/chats/nowhere/bounds", json!({})), ("/api/bounds", json!({ "words": "я".repeat(4001) }))]
    {
        let refused = put(path, wrong).await;
        assert_eq!(
            (refused.status, &refused.body["code"]),
            (StatusCode::UNPROCESSABLE_ENTITY, &json!("refused")),
            "{path}"
        );
    }
    // A line that nobody knows is not taken for none.
    assert!(put("/api/bounds", json!({ "finish": "merge" })).await.status.is_client_error());
    assert_eq!(bounds().await["everywhere"], json!({ "finish": "commit" }));
    let never = json!({ "finish": "commit", "never": { "main": false, "web": true } });
    assert_eq!(put("/api/bounds", never.clone()).await.status, StatusCode::OK);
    assert_eq!(bounds().await["everywhere"], never);
    // What was never refused cannot be allowed.
    let member = desk.get(&mac, "/api/state").await.body["chats"][0]["members"][0]["id"].as_str().unwrap().to_owned();
    let answer = desk.post(&mac, &format!("/api/refusals/{member}:1"), json!({ "always": true })).await;
    assert_eq!(
        (answer.status, &answer.body["problem"]),
        (StatusCode::UNPROCESSABLE_ENTITY, &json!("На это уже ответили"))
    );
}

#[test(flavor = "multi_thread")]
async fn a_model_and_its_effort_are_chosen_with_a_chat_and_for_one_member_and_all_can_go_back_to_the_usual() {
    let desk = Desk::new().await;
    let phone = desk.phone(&Phone::new(1)).await;
    let send = async |method: &str, path: &str, body: Value| {
        desk.changes_outside(Request::builder().method(method).uri(path), &phone, body).await
    };
    let members =
        json!([{ "accountId": "claude/own", "model": "opus", "effort": "max" }, { "accountId": "codex/own" }]);
    let new = json!({ "key": "k", "projectId": desk.project, "members": members });
    let chat = send("POST", "/api/chats", new).await.body;
    let claude = chat["members"][0].clone();
    assert_eq!((&claude["model"], &claude["effort"]), (&json!("opus"), &json!("max")));
    assert!(chat["members"][1].get("effort").is_none(), "as usual is said by saying nothing");

    let path = format!("/api/members/{}", claude["id"].as_str().unwrap());
    let changed = send("PATCH", &path, json!({ "effort": "low" })).await.body;
    assert_eq!((&changed["model"], &changed["effort"]), (&json!("opus"), &json!("low")), "the other one stays");
    let others = async || desk.look(&phone, "/api/minds/others?provider=claude").await.body;
    assert_eq!(others().await, json!([{ "id": claude["id"], "model": "opus", "effort": "low" }]));
    let had = send("POST", "/api/minds/everywhere", json!({ "provider": "claude" })).await.body;
    assert_eq!(had, json!([{ "id": claude["id"], "model": "opus", "effort": "low" }]));
    assert_eq!(others().await, json!([]));
    let member = async || desk.look(&phone, "/api/state").await.body["chats"][0]["members"][0].clone();
    assert!(member().await.get("effort").is_none() && member().await.get("model").is_none());
    assert_eq!(send("POST", "/api/minds/back", had).await.status, StatusCode::OK);
    assert_eq!(member().await["effort"], "low");
    let back = send("PATCH", &path, json!({ "effort": "", "model": "" })).await.body;
    assert!(back.get("effort").is_none() && back.get("model").is_none(), "empty is as usual: {back}");
    assert!(send("POST", "/api/minds/everywhere", json!({ "provider": "nobody" })).await.status.is_client_error());
}

#[test(flavor = "multi_thread")]
async fn a_message_waits_is_changed_and_goes_before_the_others() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let send = async |method: &str, path: &str, body: Value| {
        let request = Request::builder().method(method).uri(path).header("host", HOST).header("cookie", &cookie);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        desk.send(request.body(Body::from(body.to_string())).unwrap()).await
    };
    let members = json!([{ "accountId": "codex/own" }]);
    let new = json!({ "key": "k", "projectId": desk.project, "members": members, "text": "медленно 400" });
    let chat = send("POST", "/api/chats", new).await.body;
    let (id, to) = (chat["id"].as_str().unwrap(), &chat["members"][0]["id"]);
    let say = async |key: &str, text: &str| {
        let message = json!({ "key": key, "text": text, "to": [to] });
        send("POST", &format!("/api/chats/{id}/messages"), message).await.body
    };
    let texts = |chat: &Value| {
        let line = chat["line"].as_array().unwrap_or_else(|| panic!("there is no line: {chat}"));
        line.iter().map(|one| one["text"].clone()).collect::<Vec<_>>()
    };
    let sent = say("a", "раз").await;
    let so_far = desk.get(&cookie, &format!("/api/chats/{id}/events")).await.body;
    assert_eq!(sent["waits"], "a", "under the name it has here: {sent}, after {so_far}");
    assert_eq!(texts(&sent["chat"]), ["раз"]);
    assert_eq!(say("b", "два").await["waits"], "b");
    let again = say("a", "раз").await;
    assert_eq!(
        (&again["waits"], texts(&again["chat"])),
        (&json!("a"), vec![json!("раз"), json!("два")]),
        "a phone that has lost the answer asks again, and hears how it is now"
    );
    let (first, second) = ("a", "b");
    let changed = send("PATCH", &format!("/api/line/{first}"), json!({ "text": "раз и ещё", "before": "" })).await.body;
    assert_eq!(texts(&changed), ["два", "раз и ещё"]);
    assert_eq!(texts(&send("DELETE", &format!("/api/line/{second}"), json!({})).await.body), ["раз и ещё"]);
    let back = send("PATCH", &format!("/api/line/{second}"), json!({ "back": true })).await.body;
    assert_eq!(texts(&back), ["два", "раз и ещё"]);
    let first = send("POST", &format!("/api/line/{first}/first"), json!({})).await.body;
    assert_eq!((texts(&first)[0].as_str(), first["line"][0]["first"].as_bool()), (Some("раз и ещё"), Some(true)));
    assert_eq!(send("POST", &format!("/api/chats/{id}/line"), json!({})).await.status, StatusCode::OK);
    assert_eq!(send("PATCH", "/api/line/nobody", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        send("POST", &format!("/api/chats/{id}/line"), json!({ "then": true })).await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[test(flavor = "multi_thread")]
async fn what_was_begun_on_the_phone_waits_on_the_mac_until_it_is_sent() {
    let desk = Desk::new().await;
    let (phone, mac) = (desk.device("iPhone").await, desk.device("Mac").await);
    let send = async |cookie: &str, method: &str, path: &str, body: Value| {
        let request = Request::builder().method(method).uri(path).header("host", HOST).header("cookie", cookie);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        desk.send(request.body(Body::from(body.to_string())).unwrap()).await
    };
    let members = json!([{ "accountId": "codex/own" }]);
    let new =
        json!({ "words": "Новый чат про вкл", "version": { "page": "p", "change": 1 }, "choice": { "kind": "new" } });
    let kept = send(&phone, "PUT", "/api/begun/one", new).await.body;
    assert_eq!((&kept["id"], &kept["device"], &kept["chatId"]), (&json!("one"), &json!("iPhone"), &Value::Null));
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    assert_eq!(stream.next().await.unwrap()["state"]["begun"][0]["words"], "Новый чат про вкл");
    let later = json!({ "words": "Другое", "version": { "page": "m", "change": 1 } });
    let said = send(&mac, "PUT", "/api/begun/one", later).await;
    assert_eq!((said.status, &said.body["code"]), (StatusCode::CONFLICT, &json!("elsewhere")), "it was not read there");

    let make = json!({ "key": "k", "projectId": desk.project, "members": members, "begun": "one" });
    let chat = send(&mac, "POST", "/api/chats", make).await.body;
    let mut hear = async |kind: &str| loop {
        let push = stream.next().await.unwrap();
        if push["type"] == kind {
            return push;
        }
    };
    assert_eq!(hear("begun_gone").await["id"], "one");
    let id = chat["id"].as_str().unwrap();
    let words = json!({ "chatId": id, "words": "привет", "version": { "page": "p", "change": 2 } });
    send(&phone, "PUT", "/api/begun/two", words.clone()).await;
    assert_eq!(hear("begun").await["begun"]["words"], "привет");
    let message = json!({ "key": "m", "text": "привет", "to": [chat["members"][0]["id"]], "begun": "two" });
    send(&mac, "POST", &format!("/api/chats/{id}/messages"), message).await;
    assert_eq!(hear("begun_gone").await["id"], "two");
    let said = send(&phone, "PUT", "/api/begun/two", words).await;
    assert_eq!((said.status, &said.body["code"]), (StatusCode::CONFLICT, &json!("over")));
    let words = json!({ "chatId": id, "words": "Не нужно", "version": { "page": "p", "change": 3 } });
    send(&phone, "PUT", "/api/begun/three", words).await;
    assert_eq!(send(&mac, "DELETE", "/api/begun/three", json!({})).await.status, StatusCode::OK);
    assert_eq!(hear("begun_gone").await["id"], "three");
}

#[test(flavor = "multi_thread")]
async fn what_the_person_often_says_goes_through() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    let mut chats = Vec::new();
    for key in ["k1", "k2", "k3"] {
        let members = json!([{ "accountId": "codex/own" }]);
        let new = json!({ "key": key, "projectId": desk.project, "members": members, "text": "сначала план" });
        chats.push(desk.post(&cookie, "/api/chats", new).await.body);
    }
    // Two of them are a few days old.
    let store = rusqlite::Connection::open(desk.dir.path().join("data/gorynych.db")).unwrap();
    for chat in &chats[..2] {
        let older = "UPDATE event SET at = strftime('%Y-%m-%dT%H:%M:%fZ', at, '-3 days') WHERE chat = ?";
        store.execute(older, [chat["id"].as_str()]).unwrap();
    }
    let first = desk.get(&cookie, &format!("/api/projects/{}/replies", desk.project)).await.body;
    let expected = json!([{ "words": "Сначала план", "by": "said", "times": 3, "sign": "start" }]);
    assert_eq!(first, expected);
    assert_eq!(desk.get(&cookie, "/api/replies").await.body, expected);
    let id = chats[0]["id"].as_str().unwrap();
    assert_eq!(desk.get(&cookie, &format!("/api/chats/{id}/replies")).await.body, json!([]), "nothing is said there");

    let change = async |body: Value| {
        let request = Request::patch("/api/replies").header("host", HOST).header("cookie", &cookie);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        desk.send(request.body(Body::from(body.to_string())).unwrap()).await
    };
    assert_eq!(change(json!({ "do": "never", "words": "Сначала план" })).await.body, json!([]));
    assert_eq!(change(json!({ "do": "back" })).await.body, expected);
    assert_eq!(change(json!({ "do": "forget" })).await.body, json!([]));
    assert_eq!(change(json!({ "do": "learn" })).await.status, StatusCode::UNPROCESSABLE_ENTITY);

    let to = &chats[0]["members"][0]["id"];
    let press = json!({ "key": "k4", "text": "Дальше", "to": [to], "offered": true });
    desk.post(&cookie, &format!("/api/chats/{id}/messages"), press).await;
    let is_marked = async || {
        let page = desk.get(&cookie, &format!("/api/chats/{id}/events")).await.body;
        page["events"].as_array().unwrap().iter().any(|event| event["body"]["offered"] == json!(true))
    };
    // The first answer may still be written, and then it waits for the end of it.
    let marked = async {
        while !is_marked().await {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(20), marked).await.expect("it is said with its mark");
}

/// Asks through the door that the tunnel uses, as a phone on the other side of the world.
#[test]
async fn the_board_of_a_team_and_a_card_on_it_go_through() {
    let desk = Desk::new().await;
    let world = json!({
        "login": "me",
        "repositories": { "studio/site": { "issues": [{
            "number": 7, "title": "Подвал", "url": "https://github.com/studio/site/issues/7", "updatedAt": "2026-12-24T10:00:00Z",
            "labels": { "nodes": [] }, "assignees": { "nodes": [{ "login": "me" }] },
        }] } },
        "boards": { "PVT_1": {
            "title": "Сайт", "options": [["a", "Ready", "BLUE"], ["b", "Done", "GREEN"]],
            "items": [{ "id": "card/+=7", "option": "a", "url": "https://github.com/studio/site/issues/7" }],
        } },
    });
    let place = desk.core.data().join("quiet/.gh");
    std::fs::create_dir_all(&place).unwrap();
    std::fs::write(place.join("world.json"), world.to_string()).unwrap();
    let mac = desk.device("Mac").await;
    assert_eq!(desk.get("", "/api/tasks").await.status, StatusCode::UNAUTHORIZED, "tasks are nothing for a stranger");
    let mine = desk.get(&mac, "/api/tasks").await.body;
    assert_eq!((&mine["me"], &mine["tasks"][0]["stands"][0]["column"]), (&json!("me"), &json!("Ready")));
    let board = desk.get(&mac, "/api/boards/PVT_1?all=false").await.body;
    assert_eq!((&board["columns"][1]["name"], &board["cards"][0]["column"]), (&json!("Done"), &json!("a")));
    let move_to = |column: Value| {
        let request = Request::patch("/api/boards/PVT_1/cards/card%2F%2B%3D7").header(header::HOST, HOST);
        let request = request.header(header::COOKIE, &mac).header(header::CONTENT_TYPE, "application/json");
        request.header("x-gorynych", "1").body(Body::from(json!({ "column": column }).to_string())).unwrap()
    };
    assert_eq!(desk.send(move_to(json!("b"))).await.status, StatusCode::OK);
    assert_eq!(desk.get(&mac, "/api/boards/PVT_1?all=true").await.body["cards"][0]["column"], "b");
    let refused = desk.send(move_to(json!("zz"))).await;
    assert!(!refused.status.is_success() && refused.body["problem"].is_string(), "{}", refused.body);
    std::fs::write(
        place.join("world.json"),
        json!({ "login": "me", "mayMove": false, "boards": world["boards"] }).to_string(),
    )
    .unwrap();
    assert_eq!(desk.send(move_to(json!("a"))).await.body["code"], "may_not_move", "the page offers the way out");
}

#[tokio::test]
async fn a_task_is_read_and_its_picture_comes_through_the_mac() {
    let desk = Desk::new().await;
    let world = json!({ "login": "me", "repositories": { "studio/site": { "issues": [{
        "number": 7, "title": "Подвал", "url": "https://github.com/studio/site/issues/7", "updatedAt": "2026-12-24T10:00:00Z",
        "labels": { "nodes": [] }, "assignees": { "nodes": [] }, "body": "Добавить телефон",
    }] } } });
    let place = desk.core.data().join("quiet/.gh");
    std::fs::create_dir_all(place.join("pictures")).unwrap();
    std::fs::write(place.join("world.json"), world.to_string()).unwrap();
    std::fs::write(place.join("pictures/a-b-c"), b"\x89PNG\r\n\x1a\nthe rest").unwrap();
    let mac = desk.device("Mac").await;
    let text = "/api/tasks/text?url=https%3A%2F%2Fgithub.com%2Fstudio%2Fsite%2Fissues%2F7";
    let picture = "/api/tasks/picture?url=https%3A%2F%2Fgithub.com%2Fuser-attachments%2Fassets%2Fa-b-c";
    for path in [text, picture] {
        assert_eq!(desk.get("", path).await.status, StatusCode::UNAUTHORIZED, "nothing for a stranger: {path}");
    }
    let read = desk.get(&mac, text).await.body;
    assert_eq!((&read["body"], &read["task"]["number"]), (&json!("Добавить телефон"), &json!(7)));
    let seen = desk.get(&mac, picture).await;
    assert_eq!((seen.status, seen.headers[header::CONTENT_TYPE].to_str().unwrap()), (StatusCode::OK, "image/png"));
    assert_eq!(seen.headers[header::CACHE_CONTROL], "private, max-age=3600");
    let take = Request::put("/api/tasks/mine").header(header::HOST, HOST).header(header::COOKIE, &mac);
    let take = take.header(header::CONTENT_TYPE, "application/json").header("x-gorynych", "1");
    let mine = json!({ "url": "https://github.com/studio/site/issues/7", "mine": true });
    assert_eq!(desk.send(take.body(Body::from(mine.to_string())).unwrap()).await.status, StatusCode::OK);
    assert_eq!(desk.get(&mac, text).await.body["task"]["mine"], true);
    let elsewhere = desk.get(&mac, "/api/tasks/picture?url=https%3A%2F%2Fexample.com%2Fa.png").await;
    assert!(!elsewhere.status.is_success() && elsewhere.body["problem"].is_string(), "{}", elsewhere.body);
}

async fn knock(desk: &Desk, host: &str) -> String {
    let mut door = tokio::net::UnixStream::connect(desk.dir.path().join("data/outside/door")).await.unwrap();
    let asked = format!("GET /api/hello HTTP/1.1\r\nhost: {host}\r\nconnection: close\r\n\r\n");
    door.write_all(asked.as_bytes()).await.unwrap();
    let mut said = String::new();
    door.read_to_string(&mut said).await.unwrap();
    said
}

async fn until_step(stream: &mut Stream, step: &str) -> Value {
    let mut heard = Vec::new();
    let wait = async {
        loop {
            let push = stream.next().await.unwrap();
            if push["type"] == "outside" {
                heard.push(push["outside"].clone());
                if push["outside"]["step"] == step {
                    return push["outside"].clone();
                }
            }
        }
    };
    // A stream that goes on is alive for ever.
    match tokio::time::timeout(Duration::from_secs(15), wait).await {
        Ok(found) => found,
        Err(_) => panic!("waited for {step} and heard {heard:?}"),
    }
}

#[test(flavor = "multi_thread")]
async fn the_way_from_outside_opens_once_the_person_has_signed_in_and_again_after_a_break() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    desk.server.open_outside_again();
    assert_eq!(desk.get(&mac, "/api/outside").await.body, json!({ "step": "off" }));
    let said = desk.post(&mac, "/api/outside/try", json!({})).await;
    assert_eq!(
        (said.status, &said.body["code"]),
        (StatusCode::UNPROCESSABLE_ENTITY, &json!("refused")),
        "nothing to try"
    );
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    assert_eq!(desk.post(&mac, "/api/outside", json!({ "on": true })).await.body["step"], "starting");
    let asked = until_step(&mut stream, "sign_in").await;
    assert_eq!(asked["url"], "https://login.example.com/a/1");
    let node = desk.dir.path().join("data/outside/node");
    std::fs::write(node.join("signed-in"), "").unwrap();
    assert_eq!(until_step(&mut stream, "open").await["address"], "https://gorynych.example.ts.net");
    // Two windows want to know at once whether a phone gets in, and one question is enough for both.
    let [one, other] = [(); 2].map(|()| desk.post(&mac, "/api/outside/try", json!({})));
    let (one, other) = tokio::join!(one, other);
    let tried = json!({ "net": true, "relay": "Frankfurt", "outer": { "took": 612 }, "inner": { "why": "refused" } });
    assert_eq!((one.body, other.body), (tried.clone(), tried));
    let said = knock(&desk, "gorynych.example.ts.net").await;
    assert!(said.starts_with("HTTP/1.1 200") && said.contains(r#""needs":"link_or_face""#), "{said}");
    assert!(
        knock(&desk, "gorynych.localhost:8800").await.starts_with("HTTP/1.1 421"),
        "it is not the door of this Mac"
    );
    // Links lead there now, and a browser on this Mac still gets one of its own.
    let link = desk.post(&mac, "/api/devices/link", json!({})).await.body;
    assert!(link["url"].as_str().unwrap().starts_with("https://gorynych.example.ts.net/connect#"), "{link}");
    let link = desk.post(&mac, "/api/devices/link?here=true", json!({})).await.body;
    assert!(link["url"].as_str().unwrap().starts_with("http://try.gorynych.localhost:8800/connect#"), "{link}");
    std::fs::write(node.join("break"), "").unwrap();
    assert_eq!(until_step(&mut stream, "broken").await["problem"], "the relay is gone");
    until_step(&mut stream, "open").await;
    // The next start of the service opens it by itself, and what was closed stays closed.
    let next = Server::new(desk.core.clone(), 8800, None);
    desk.server.close_outside(false).unwrap();
    next.open_outside_again();
    assert_eq!(next.outside(), Outside::Off);
    // Nobody answers at the address any more, so a link does not lead there.
    let link = desk.post(&mac, "/api/devices/link", json!({})).await.body;
    assert!(link["url"].as_str().unwrap().starts_with("http://try.gorynych.localhost:8800/connect#"), "{link}");
}

/// On GitHub the page had asked, then the way broke, and only then did its stream begin. It showed the old state from then on.
#[test(flavor = "multi_thread")]
async fn a_page_that_begins_to_listen_hears_at_once_how_the_way_is() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    desk.server.open_outside_again();
    assert_eq!(desk.get(&mac, "/api/outside").await.body["step"], "off");
    desk.server.open_outside().unwrap();
    let changed = async {
        while desk.get(&mac, "/api/outside").await.body["step"] != "sign_in" {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), changed).await.expect("it waits for the person");
    // From now on nothing changes any more.
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    until_step(&mut stream, "sign_in").await;
}

#[test(flavor = "multi_thread")]
async fn what_a_phone_has_written_down_while_it_did_not_get_through_lies_beside_what_the_mac_has_noticed() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let phone = desk.phone(&Phone::new(1)).await;
    std::fs::create_dir_all(desk.dir.path().join("data/outside")).unwrap();
    let now = jiff::Timestamp::now();
    let ago = |seconds: i64| (now - jiff::SignedDuration::from_secs(seconds)).to_string();
    let miss =
        json!({ "from": ago(1200), "to": ago(180), "why": "refused", "how": "refused", "device": "somebody else" });
    let diary = json!({ "now": now.to_string(), "misses": [miss] });
    let tell = async |cookie: &str| desk.outside(cookie, "/api/outside/misses", diary.clone()).await.status;
    assert_eq!(tell("").await, StatusCode::UNAUTHORIZED, "nobody hears a stranger");
    assert_eq!(tell(&phone).await, StatusCode::OK);
    // On this Mac there is no way that could break.
    desk.post(&mac, "/api/outside/misses", diary.clone()).await;
    let known = async || desk.get(&mac, "/api/outside/pauses").await.body["misses"].clone();
    let told = known().await;
    assert_eq!((told.as_array().unwrap().len(), &told[0]["name"]), (1, &json!("iPhone")), "{told}");
    assert_eq!((&told[0]["why"], &told[0]["how"]), (&json!("refused"), &json!("refused")));
    desk.disconnect(&mac, "iPhone").await;
    assert!(known().await[0]["name"].is_null(), "a phone that is gone has no name");
}

#[test(flavor = "multi_thread")]
async fn only_whoever_is_far_away_is_told_what_the_mac_runs_on() {
    let desk = Desk::new().await;
    let phone = desk.phone(&Phone::new(1)).await;
    let mut stream = Stream::through(&desk.outside, OUTSIDE, &phone, "/api/stream").await;
    let told = async {
        loop {
            let push = stream.next().await.unwrap();
            if push["type"] == "power" {
                return push["battery"].is_boolean();
            }
        }
    };
    assert!(tokio::time::timeout(Duration::from_secs(10), told).await.expect("it is told at once"));
    let mac = desk.device("Mac").await;
    let mut here = Stream::open(&desk, &mac, "/api/stream").await;
    let first = [here.next().await, here.next().await].map(|push| push.unwrap()["type"].clone());
    assert_eq!(first, ["snapshot", "outside"]);
    // Whatever comes next on this Mac, it is not that.
    let next = tokio::time::timeout(Duration::from_millis(500), here.next()).await;
    assert!(next.is_err() || next.unwrap().unwrap()["type"] != "power");
}

#[test(flavor = "multi_thread")]
async fn the_end_of_the_app_leaves_time_for_a_goodbye_and_the_way_opens_again_at_the_next_start() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    desk.server.open_outside().unwrap();
    until_step(&mut stream, "sign_in").await;
    let folder = desk.dir.path().join("data/outside");
    std::fs::write(folder.join("node/signed-in"), "").unwrap();
    until_step(&mut stream, "open").await;
    desk.server.close().await;
    // Without it an open page waits for half a minute before it asks whether the Mac is still there.
    assert!(folder.join("node/goodbye").exists(), "the program was ended in the middle of a word");

    // An update that has taken 20 seconds.
    let kept = folder.join("pauses.json");
    let mut said: Value = serde_json::from_slice(&std::fs::read(&kept).unwrap()).unwrap();
    assert!(said["closed"].is_string(), "{said}");
    assert!(desk.get(&mac, "/api/outside/pauses").await.body["closed"].is_null(), "how long it takes nobody knows yet");
    said["closed"] = json!((jiff::Timestamp::now() - jiff::SignedDuration::from_secs(20)).to_string());
    std::fs::write(&kept, said.to_string()).unwrap();
    let told = starts_again(&desk, &mac).await;
    let all = told["pauses"].as_array().unwrap();
    assert_eq!((all.len(), all[0]["why"].as_str()), (1, Some("closed")), "{told}");
}

/// The next start of the app. Gives what is known about the time before, once the way is open again.
async fn starts_again(desk: &Desk, mac: &str) -> Value {
    let next = Server::new(desk.core.clone(), 8800, None);
    next.open_outside_again();
    let told = async {
        loop {
            let told = desk.get(mac, "/api/outside/pauses").await.body;
            if told["pauses"] != json!([]) {
                return told;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    let told = tokio::time::timeout(Duration::from_secs(10), told).await.expect("it opens again by itself");
    assert!(matches!(next.outside(), Outside::Open { .. }));
    told
}

/// No power, a fallen system or a killed app: nobody has said goodbye. A phone that did not get through at that time must not
/// be told that the Mac has noticed nothing.
#[test(flavor = "multi_thread")]
async fn after_a_sudden_end_of_the_mac_it_is_known_since_when_nobody_could_come_in() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    desk.server.open_outside().unwrap();
    until_step(&mut stream, "sign_in").await;
    let folder = desk.dir.path().join("data/outside");
    std::fs::write(folder.join("node/signed-in"), "").unwrap();
    until_step(&mut stream, "open").await;
    let kept = folder.join("pauses.json");
    let mut said: Value = serde_json::from_slice(&std::fs::read(&kept).unwrap()).unwrap();
    assert!(said["open"].is_string() && said["closed"].is_null(), "{said}");
    assert!(desk.get(&mac, "/api/outside/pauses").await.body["open"].is_null(), "that is nobody's business");
    desk.server.close().await;
    // As it lay there before that, half an hour ago.
    let then = jiff::Timestamp::now() - jiff::SignedDuration::from_mins(30);
    said["open"] = json!(then.to_string());
    std::fs::write(&kept, said.to_string()).unwrap();
    let told = starts_again(&desk, &mac).await;
    assert_eq!((&told["pauses"][0]["why"], &told["pauses"][0]["from"]), (&json!("closed"), &said["open"]), "{told}");
}

#[test(flavor = "multi_thread")]
async fn one_can_read_when_a_phone_could_not_have_come_in_and_why() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let pauses = async || desk.get(&mac, "/api/outside/pauses").await.body;
    assert_eq!(pauses().await, json!({ "pauses": [], "misses": [] }), "nobody has looked yet");
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    desk.server.open_outside().unwrap();
    until_step(&mut stream, "sign_in").await;
    let node = desk.dir.path().join("data/outside/node");
    std::fs::write(node.join("signed-in"), "").unwrap();
    until_step(&mut stream, "open").await;
    let first = pauses().await;
    assert!(first["since"].is_string() && first["pauses"] == json!([]), "{first}");

    let now = jiff::Timestamp::now().round(jiff::Unit::Second).unwrap();
    let ago = |seconds| (now - jiff::SignedDuration::from_secs(seconds)).to_string();
    let noticed = json!({ "from": ago(90), "to": ago(19), "why": "memory", "load": 132 });
    std::fs::write(node.join("pause.new"), noticed.to_string()).unwrap();
    std::fs::rename(node.join("pause.new"), node.join("pause")).unwrap();
    // An open page hears that there is something to ask for. The first word may still be the one that the way is open.
    until_step(&mut stream, "open").await;
    while pauses().await["pauses"] == json!([]) {
        until_step(&mut stream, "open").await;
    }
    assert_eq!(pauses().await, json!({ "since": first["since"], "pauses": [noticed], "misses": [] }));
    // A break that is healed at once is not worth a word.
    std::fs::write(node.join("break"), "").unwrap();
    until_step(&mut stream, "broken").await;
    until_step(&mut stream, "open").await;
    assert_eq!(pauses().await["pauses"], json!([noticed]));
}

#[test(flavor = "multi_thread")]
async fn a_new_address_can_be_had_right_after_the_old_one_was_given_back() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    let sign_in = || std::fs::write(desk.dir.path().join("data/outside/node/signed-in"), "").unwrap();
    desk.server.open_outside().unwrap();
    until_step(&mut stream, "sign_in").await;
    sign_in();
    until_step(&mut stream, "open").await;
    desk.server.close_outside(true).unwrap();
    // The program is still saying goodbye, and takes its folder along when it is done.
    desk.server.open_outside().unwrap();
    until_step(&mut stream, "sign_in").await;
    sign_in();
    until_step(&mut stream, "open").await;
    assert!(knock(&desk, "gorynych.example.ts.net").await.starts_with("HTTP/1.1 200"));
    assert!(desk.dir.path().join("data/outside/on").exists(), "and it opens again after a restart");
}

#[test(flavor = "multi_thread")]
async fn a_phone_asks_for_news_and_loses_them_with_its_key() {
    let desk = Desk::new().await;
    let phone = desk.phone(&Phone::new(1)).await;
    let before = desk.look(&phone, "/api/push").await.body;
    assert_eq!((&before["on"], before["key"].as_str().unwrap().len()), (&json!(false), 87));
    let keys = json!({ "p256dh": before["key"], "auth": "BTBZMqHH6r4Tts7J_aSIgg" });
    let ask = async |endpoint: &str| {
        desk.outside(&phone, "/api/push", json!({ "endpoint": endpoint, "expirationTime": null, "keys": keys })).await
    };
    for elsewhere in [
        "https://192.168.1.1/admin",
        "http://web.push.apple.com/abc",
        "https://192.168.1.1:8443?x.push.apple.com/",
        "https://evil.example#.push.apple.com/x",
        "https://web.push.apple.com:8443/x",
        "https://web.push.apple.com@evil.example/x",
        "https://evil.example\\.push.apple.com/x",
    ] {
        assert_eq!(ask(elsewhere).await.status, StatusCode::UNPROCESSABLE_ENTITY, "{elsewhere}");
    }
    assert_eq!(ask("https://web.push.apple.com/abc").await.status, StatusCode::OK);
    let after = desk.look(&phone, "/api/push").await.body;
    assert_eq!((&after["on"], &after["key"]), (&json!(true), &before["key"]));
    let mac = desk.device("Mac").await;
    assert_eq!(desk.get(&mac, "/api/push").await.body["on"], false, "each device for itself");
    desk.disconnect(&mac, "iPhone").await;
    assert!(desk.core.pushes().unwrap().is_empty(), "a lost phone hears nothing");
}

#[test(flavor = "multi_thread")]
async fn only_the_mac_itself_opens_and_gives_up_the_way_from_outside() {
    let desk = Desk::new().await;
    let mac = desk.device("Mac").await;
    let phone = desk.phone(&Phone::new(1)).await;
    desk.server.open_outside_again();
    let said = desk.outside(&phone, "/api/outside", json!({ "on": true })).await;
    assert!(said.body["problem"].as_str().unwrap().contains("только на самом Mac"), "{}", said.body);
    let mut stream = Stream::open(&desk, &mac, "/api/stream").await;
    desk.post(&mac, "/api/outside", json!({ "on": true })).await;
    until_step(&mut stream, "sign_in").await;
    let request = Request::delete("/api/outside").header("host", HOST).header("cookie", &mac).header("x-gorynych", "1");
    assert_eq!(desk.send(request.body(Body::empty()).unwrap()).await.body, json!({ "step": "off" }));
    let folder = desk.dir.path().join("data/outside");
    let is_gone = async {
        while folder.exists() || !folder.with_extension("forgotten").exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), is_gone).await.expect("the keys of the Mac are still there");
}

#[test(flavor = "multi_thread")]
async fn a_setting_a_look_and_speech_go_through() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let request =
        Request::patch("/api/settings").header("host", HOST).header("cookie", &cookie).header("x-gorynych", "1");
    let request = request.header("content-type", "application/json").body(Body::from(r#"{"palette":"plum"}"#)).unwrap();
    assert_eq!(desk.send(request).await.status, StatusCode::OK);
    let state = desk.get(&cookie, "/api/state").await.body;
    assert_eq!(state["settings"], json!({ "language": "system", "palette": "plum" }));
    assert_eq!((&state["voice"]["ready"], &state["voice"]["size"]), (&json!(false), &json!(574_041_195)));
    let new =
        json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "привет" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    assert_eq!(
        desk.post(&cookie, &format!("/api/chats/{chat}/look"), json!({ "seq": 1 })).await.status,
        StatusCode::OK
    );
    // Ten minutes of speech are more than any other request may bring.
    let mut sound = b"RIFF".to_vec();
    sound.resize(20 * 1024 * 1024, 0);
    let request = Request::post("/api/voice?language=ru").header("host", HOST).header("cookie", &cookie);
    let said = desk.send(request.header("x-gorynych", "1").body(Body::from(sound)).unwrap()).await;
    assert!(said.body["problem"].as_str().unwrap().contains("скачай модель"), "{}", said.body);
}

#[test(flavor = "multi_thread")]
async fn the_overview_of_a_chat_goes_through() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let new =
        json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "привет" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let path = format!("/api/chats/{chat}/brief");
    let empty = json!({ "about": "", "stands": "", "left": [], "done": [], "decided": [], "seq": 0 });
    assert_eq!(desk.get(&cookie, &path).await.body, empty);
    let change = async |change: Value| {
        let request = Request::patch(&path).header("host", HOST).header("cookie", &cookie).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json").body(Body::from(change.to_string()));
        desk.send(request.unwrap()).await.body
    };
    let brief = change(json!({ "do": "about", "text": "Вход без пароля" })).await;
    assert_eq!((&brief["about"], &brief["byHand"]), (&json!("Вход без пароля"), &json!(true)));
    let brief = change(json!({ "do": "add", "list": "left", "text": "Спросить Аню" })).await;
    assert_eq!((&brief["left"][0]["text"], &brief["left"][0]["byHand"]), (&json!("Спросить Аню"), &json!(true)));
    let refused = change(json!({ "do": "add", "list": "next", "text": "Из другой сводки" })).await;
    assert_eq!(refused["problem"], "Здесь такого списка нет");
    // Nobody has agreed to it, so a list that is only looked at costs nothing.
    let asked = desk.post(&cookie, "/api/briefs", json!({ "chats": [chat], "ifOld": true })).await;
    assert_eq!((asked.status, asked.body), (StatusCode::OK, json!({})));
    assert_eq!(desk.get(&cookie, &path).await.body.get("making"), None);
    let traces = desk.get(&cookie, &format!("/api/chats/{chat}/traces")).await.body;
    assert_eq!((&traces["commits"], &traces["loose"]), (&json!([]), &json!(0)));
    // Whoever has written a moment ago has not been away.
    assert_eq!(desk.post(&cookie, "/api/here", json!({})).await.body, json!({}));
}

#[test(flavor = "multi_thread")]
async fn what_somebody_says_comes_in_pieces_and_goes_back_as_text() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let send = async |method: &str, path: &str, sound: Vec<u8>| {
        let request = Request::builder().method(method).uri(path).header("host", HOST);
        let request = request.header("cookie", &cookie).header("x-gorynych", "1");
        desk.send(request.body(Body::from(sound)).unwrap()).await.body
    };
    let sound: Vec<u8> =
        gorynych_stand_in::sound::say(1..=7).into_iter().flat_map(|sample| sample.to_le_bytes()).collect();
    let refused = send("POST", "/api/voice/a?at=0&last=true&language=ru", sound.clone()).await;
    assert!(refused["problem"].as_str().unwrap().contains("скачай модель"), "{refused}");

    let models = desk.dir.path().join("data/models");
    std::fs::create_dir_all(&models).unwrap();
    std::fs::write(models.join("ggml-large-v3-turbo-q5_0.bin"), "weights").unwrap();
    let (first, second) = sound.split_at(20_000);
    let taken = send("POST", "/api/voice/a?at=0&language=ru&words=Gorynych", first.to_vec()).await;
    assert_eq!(taken["have"], 10_000);
    let taken = send("POST", "/api/voice/a?at=10000&last=true", second.to_vec()).await;
    assert_eq!((&taken["text"], &taken["done"]), (&json!("1 2 3 4 5. 6 7."), &json!(true)));
    assert_eq!(send("DELETE", "/api/voice/a", Vec::new()).await, json!({}));
    assert_eq!(send("POST", "/api/voice/a?at=10000", second.to_vec()).await["have"], 0, "it is forgotten");

    // From a phone it comes in a quarter of the size: a silence of a second.
    let small = [vec![0, 0, 0, 1], vec![0; 8000]].concat();
    let taken = send("POST", "/api/voice/b?at=0&last=true&small=true", small).await;
    assert_eq!((&taken["have"], &taken["text"]), (&json!(16_000), &json!("")));
    let refused = send("POST", "/api/voice/c?at=0&small=true", vec![0, 0]).await;
    assert_eq!(refused["problem"], "Это не запись голоса");
}

#[test(flavor = "multi_thread")]
async fn a_message_is_changed_once_however_often_the_page_asks_and_its_old_way_can_be_read() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "который раз" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body;
    let (id, member) = (chat["id"].as_str().unwrap().to_owned(), chat["members"][0]["id"].as_str().unwrap().to_owned());
    let events = async || desk.get(&cookie, &format!("/api/chats/{id}/events")).await.body["events"].take();
    let of = |events: &Value, kind: &str| {
        let events = events.as_array().unwrap().iter().filter(|event| event["body"]["kind"] == kind);
        events.map(|event| event["body"]["text"].clone()).collect::<Vec<_>>()
    };
    let ended = async || {
        while desk.core.state().unwrap().chats[0].outcome.is_none() || of(&events().await, "turn").is_empty() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    ended().await;
    let seq = events().await[0]["seq"].clone();
    let messages = format!("/api/chats/{id}/messages");
    let changed = json!({ "key": "k2", "text": "иначе", "to": [member], "instead": seq });
    let first = desk.post(&cookie, &messages, changed.clone()).await.body;
    assert_eq!(desk.post(&cookie, &messages, changed).await.body, first);
    ended().await;
    assert_eq!(of(&events().await, "user"), ["иначе"]);
    let state = desk.get(&cookie, "/api/state").await.body;
    let versions = &state["chats"][0]["versions"];
    assert_eq!((&versions[0]["seq"], versions[0]["ways"].as_array().unwrap().len()), (&first["seq"], 2), "{versions}");
    let way = format!("/api/chats/{id}/ways/{}", versions[0]["ways"][0].as_str().unwrap());
    let view = desk.get(&cookie, &way).await.body;
    assert_eq!((&view["from"], of(&view["events"], "answer")), (&seq, vec![json!("раз 1")]));

    let again = format!("/api/members/{member}/answer");
    assert_eq!(desk.post(&cookie, &again, json!({ "key": "k3", "seq": first["seq"] })).await.status, StatusCode::OK);
    let refused = desk.post(&cookie, &again, json!({ "key": "k4", "seq": 999 })).await;
    assert_eq!((refused.status, &refused.body["code"]), (StatusCode::UNPROCESSABLE_ENTITY, &json!("refused")));
    assert_eq!(desk.post(&cookie, &way, json!({})).await.status, StatusCode::OK);
    assert_eq!(of(&events().await, "user"), ["который раз"]);

    let fork = json!({ "key": "k5", "seq": seq, "answers": true });
    let own = desk.post(&cookie, &format!("/api/chats/{id}/branch"), fork).await.body;
    assert_eq!((&own["branch"]["chatId"], &own["branch"]["seq"]), (&json!(id), &seq), "{own}");
    assert_eq!(desk.get("", &way).await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn what_somebody_has_asked_for_is_done_to_its_end_also_when_they_are_gone() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().join("Проект");
    let git = |words: &[&str]| {
        let mut run = std::process::Command::new("git");
        run.env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_COMMITTER_DATE", "2026-12-01T12:00:00Z")
            .arg("-C")
            .arg(&folder);
        run.args(["-c", "user.name=T", "-c", "user.email=t@example.invalid"]).args(words);
        assert!(run.output().unwrap().status.success(), "{words:?}");
    };
    std::fs::write(folder.join("a.txt"), "one\ntwo\n").unwrap();
    std::fs::write(folder.join(".gitattributes"), "a.txt filter=slow\n").unwrap();
    git(&["init", "-q", "-b", "main"]);
    git(&["add", "-A"]);
    git(&["commit", "-q", "-m", "x"]);
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "который раз" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body;
    let (id, member) = (chat["id"].as_str().unwrap().to_owned(), chat["members"][0]["id"].as_str().unwrap().to_owned());
    let events = async || desk.get(&cookie, &format!("/api/chats/{id}/events")).await.body["events"].take();
    let has = async |kind: &str| events().await.as_array().unwrap().iter().any(|event| event["body"]["kind"] == kind);
    async fn until(what: &str, is_so: impl AsyncFn() -> bool) {
        for _ in 0..750 {
            if is_so().await {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        panic!("waited too long for {what}");
    }
    until("the answer", async || has("turn").await).await;

    // The lines are in the file, and the chat has to say whose they are.
    std::fs::write(folder.join("a.txt"), "one\n2\n").unwrap();
    let changes = format!("/api/chats/{id}/changes");
    let file = desk.get(&cookie, &changes).await.body["files"][0].take();
    let lines = json!({ "path": file["path"], "version": file["version"], "from": 2, "to": 2, "lines": ["two"] });
    desk.ask_and_go(&cookie, Request::patch(&changes), lines).await;
    until("a word about the lines", async || has("tool").await).await;
    assert_eq!(std::fs::read_to_string(folder.join("a.txt")).unwrap(), "one\ntwo\n");

    // The old answer goes aside, and then somebody has to say that a new one is wanted.
    let (again, seq) = (format!("/api/members/{member}/answer"), events().await[0]["seq"].clone());
    let once_more = json!({ "key": "k2", "seq": seq });
    let ways = async || {
        let state = desk.get(&cookie, "/api/state").await.body;
        state["chats"][0]["versions"][0]["ways"].as_array().map_or(0, Vec::len)
    };
    desk.ask_and_go(&cookie, Request::post(&again), once_more.clone()).await;
    until("another answer", async || ways().await == 2 && has("turn").await).await;
    // The page has heard nothing of it, and asks the same again.
    assert_eq!(desk.post(&cookie, &again, once_more).await.status, StatusCode::OK);
    assert_eq!(ways().await, 2);

    // git that is ended in the middle leaves half a copy behind, and nobody can make it again under this name.
    git(&["config", "filter.slow.smudge", "sleep 1; cat"]);
    let trees = format!("/api/projects/{}/trees", desk.project);
    desk.ask_and_go(&cookie, Request::post(&trees), json!({ "branch": "side" })).await;
    let copy = desk.dir.path().join("Проект-trees/side/a.txt");
    let is_begun = folder.join(".git/worktrees/side/locked");
    until("a whole copy", async || copy.exists() && !is_begun.exists()).await;
    assert_eq!(std::fs::read_to_string(copy).unwrap(), "one\ntwo\n");
}

#[test(flavor = "multi_thread")]
async fn files_go_back_with_a_message_or_alone_and_can_be_undone_from_a_page() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().join("Проект");
    std::fs::write(folder.join("a.txt"), "one").unwrap();
    let read = |name: &str| std::fs::read_to_string(folder.join(name)).unwrap_or_default();
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": "пиши: a.txt ONE" });
    let chat = desk.post(&cookie, "/api/chats", new).await.body;
    let (id, member) = (chat["id"].as_str().unwrap().to_owned(), chat["members"][0]["id"].clone());
    let events = async || desk.get(&cookie, &format!("/api/chats/{id}/events")).await.body["events"].take();
    let returned = async || {
        let events = events().await;
        let of = events.as_array().unwrap().iter().filter(|event| event["body"]["kind"] == "returned");
        of.map(|event| event["body"].clone()).collect::<Vec<_>>()
    };
    let ended = async |many: usize| {
        let turns =
            |events: Value| events.as_array().unwrap().iter().filter(|one| one["body"]["kind"] == "turn").count();
        while turns(events().await) < many {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    ended(1).await;
    let seq = events().await[0]["seq"].clone();
    let before = format!("/api/chats/{id}/before");
    let list = desk.get(&cookie, &format!("{before}?seq={seq}")).await.body;
    let file = &list["files"][0];
    assert_eq!(
        (list["files"].as_array().unwrap().len(), &file["name"], &file["how"], &file["ours"]),
        (1, &json!("a.txt"), &json!("back"), &json!(true)),
        "{list}"
    );

    let wanted = json!([{ "name": "a.txt", "version": file["version"] }]);
    let wish = json!({ "key": "k2", "seq": seq, "files": wanted, "rest": true });
    let done = desk.post(&cookie, &before, wish.clone()).await;
    assert_eq!((done.status, &done.body["files"]), (StatusCode::OK, &json!(["a.txt"])), "{}", done.body);
    assert_eq!(read("a.txt"), "one");
    std::fs::write(folder.join("a.txt"), "by hand").unwrap();
    assert_eq!(desk.post(&cookie, &before, wish).await.body, done.body, "the same request does nothing twice");
    assert_eq!(read("a.txt"), "by hand");
    std::fs::write(folder.join("a.txt"), "one").unwrap();
    let undo = json!({ "key": "k3", "moment": done.body["moment"] });
    let undone = desk.post(&cookie, &format!("{before}/undo"), undo).await;
    assert_eq!(undone.status, StatusCode::OK, "{}", undone.body);
    assert_eq!(read("a.txt"), "ONE");
    let told = returned().await;
    assert_eq!((told.len(), &told[1]["undoes"]), (2, &told[0]["moment"]), "{told:?}");

    // Together with a message, and only when nobody has been there meanwhile.
    let messages = format!("/api/chats/{id}/messages");
    let list = desk.get(&cookie, &format!("{before}?seq={seq}")).await.body;
    let wanted = json!([{ "name": "a.txt", "version": list["files"][0]["version"] }]);
    let say = |key: &str| json!({ "key": key, "text": "Иначе", "to": [member], "instead": seq, "returns": { "files": wanted, "rest": true } });
    std::fs::write(folder.join("a.txt"), "by hand").unwrap();
    let refused = desk.post(&cookie, &messages, say("k4")).await;
    assert_eq!((refused.status, &refused.body["code"]), (StatusCode::CONFLICT, &json!("changed")), "{}", refused.body);
    std::fs::write(folder.join("a.txt"), "ONE").unwrap();
    let list = desk.get(&cookie, &format!("{before}?seq={seq}")).await.body;
    assert_eq!(list["files"][0]["by"], json!([{ "who": "you" }]), "it was in the hands of the person");
    let said = desk.post(&cookie, &messages, say("k5")).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.body);
    assert_eq!((read("a.txt"), returned().await.len()), ("one".into(), 3));

    let old = desk.get(&cookie, &format!("{before}?seq={seq}")).await;
    assert_eq!(old.status, StatusCode::UNPROCESSABLE_ENTITY, "that message is not in the chat any more: {}", old.body);

    let change = async |request: axum::http::request::Builder, body: Value| {
        let request = request.header("host", HOST).header("cookie", &cookie).header("x-gorynych", "1");
        let request = request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap();
        assert_eq!(desk.send(request).await.status, StatusCode::OK);
    };
    let last = format!("{before}?seq={}", said.body["seq"]);
    let size = async || desk.get(&cookie, "/api/before").await.body["bytes"].as_i64().unwrap();
    assert_eq!(desk.get(&cookie, &last).await.body, json!({ "files": [] }));
    assert!(size().await > 0);
    // A press by mistake costs nothing, and somebody who wants the room says so.
    change(Request::patch("/api/settings"), json!({ "filesBack": false })).await;
    assert_eq!(desk.get(&cookie, &last).await.body["no"], "off");
    change(Request::patch("/api/settings"), json!({ "filesBack": null })).await;
    assert_eq!(desk.get(&cookie, &last).await.body, json!({ "files": [] }));
    change(Request::delete("/api/before"), json!({})).await;
    assert_eq!(size().await, 0);
    assert_eq!(desk.get(&cookie, &last).await.body["no"], "never");
    assert_eq!(desk.get("", &last).await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn a_picture_goes_in_with_a_message_and_comes_back_as_nothing_but_a_picture() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let send = async |path: &str, bytes: &[u8]| {
        let request = Request::post(path).header("host", HOST).header("cookie", &cookie).header("x-gorynych", "1");
        desk.send(request.body(Body::from(bytes.to_vec())).unwrap()).await
    };
    let png = b"\x89PNG\r\n\x1a\n and what it shows";
    let picture = send("/api/files?name=%D0%BC%D0%B0%D0%BA%D0%B5%D1%82.png&width=80&height=60", png).await.body;
    assert_eq!((&picture["name"], &picture["picture"]), (&json!("макет.png"), &json!({ "width": 80, "height": 60 })));
    let page = send("/api/files?name=a.html&width=10&height=10", b"<script>alert(1)</script>").await.body;
    assert_eq!(page["picture"], Value::Null);
    let too_much = send("/api/files?name=film.mov", &vec![0; 30 * 1024 * 1024 + 1]).await;
    assert!(too_much.body["problem"].as_str().unwrap().contains("больше 30 МБ"), "{}", too_much.body);
    let photo = send("/api/files?name=photo.heic&width=4032&height=3024", &[1; 5000]).await.body;
    let copy = format!("/api/files/{}/copy?width=2000&height=1500", photo["id"].as_str().unwrap());
    assert_eq!(send(&copy, png).await.body["picture"]["width"], 2000);

    let files = json!([picture["id"], page["id"], photo["id"]]);
    let new =
        json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "files": files });
    let chat = desk.post(&cookie, "/api/chats", new).await.body;
    assert_eq!(chat["title"], "макет.png");
    let events = desk.get(&cookie, &format!("/api/chats/{}/events", chat["id"].as_str().unwrap())).await.body;
    assert_eq!(events["events"][0]["body"]["files"].as_array().unwrap().len(), 3);

    let look = async |file: &Value, how: &str| {
        desk.get(&cookie, &format!("/api/files/{}{how}", file["id"].as_str().unwrap())).await.headers
    };
    let shown = look(&picture, "").await;
    assert_eq!(
        (&shown["content-type"], &shown["cache-control"]),
        (&"image/png".parse().unwrap(), &"private, max-age=3600".parse().unwrap())
    );
    assert_eq!(shown["content-disposition"], "inline; filename*=UTF-8''%D0%BC%D0%B0%D0%BA%D0%B5%D1%82.png");
    // It would run as a page of ours.
    let kept = look(&page, "").await;
    assert_eq!(kept["content-type"], "application/octet-stream");
    assert!(kept["content-disposition"].to_str().unwrap().starts_with("attachment;"));
    assert_eq!(look(&photo, "?small=true").await["content-type"], "image/png");
    assert_eq!(look(&photo, "").await["content-type"], "application/octet-stream");
    let stranger = desk.get("", &format!("/api/files/{}", picture["id"].as_str().unwrap())).await;
    assert_eq!(stranger.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn a_file_that_an_agent_names_is_shown_and_nothing_of_it_runs() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().canonicalize().unwrap().join("Проект");
    let put = |name: &str, bytes: &[u8]| std::fs::write(folder.join(name), bytes).unwrap();
    put("Отчёт.pdf", include_bytes!("../../../crates/draw/fixtures/deck.pdf"));
    put("страница.html", b"<script>alert(1)</script>");
    put("значок.svg", b"<svg width=\"2\" height=\"1\" onload=\"alert(1)\"/>");
    let whole = |name: &str| folder.join(name).to_str().unwrap().to_owned();
    let words = format!("Файл: {}", whole("Отчёт.pdf"));
    let new =
        json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "text": words });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let at = |what: &str, path: &str| {
        let path: String = path.bytes().map(|byte| format!("%{byte:02X}")).collect();
        format!("/api/chats/{chat}/papers/{what}path={path}")
    };

    let events = desk.get(&cookie, &format!("/api/chats/{chat}/events")).await.body;
    let seq = events["events"][0]["seq"].clone();
    let named = desk.post(&cookie, &format!("/api/chats/{chat}/papers"), json!({ "seqs": [seq] })).await.body;
    let paper = &named["papers"][seq.to_string()][0];
    assert_eq!((&paper["name"], &paper["kind"], &paper["said"]), (&json!("Отчёт.pdf"), &json!("pdf"), &paper["path"]));
    let deck = paper["path"].as_str().unwrap();
    // Only macOS draws.
    if cfg!(target_os = "macos") {
        let sight = desk.get(&cookie, &at("look?", deck)).await.body;
        assert_eq!(sight["sizes"], json!([[960.0, 540.0], [960.0, 540.0], [540.0, 960.0]]));
        let page = desk.get(&cookie, &at("page?page=2&width=400&", deck)).await;
        assert_eq!((page.status, &page.headers["content-type"]), (StatusCode::OK, &"image/png".parse().unwrap()));
        assert_eq!(page.headers["cache-control"], "private, max-age=3600");
    }

    let locked = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";
    // A foreign page would run as one of ours. It is only handed over, and so is a drawing for whoever wants to keep it.
    for (what, name, kind, way) in [
        ("file?", "страница.html", "application/octet-stream", "attachment;"),
        ("file?", "значок.svg", "image/svg+xml", "inline;"),
        ("file?save=true&", "значок.svg", "application/octet-stream", "attachment;"),
    ] {
        let said = desk.get(&cookie, &at(what, &whole(name))).await;
        assert_eq!((said.status, said.headers["content-type"].to_str().unwrap()), (StatusCode::OK, kind), "{name}");
        assert!(said.headers["content-disposition"].to_str().unwrap().starts_with(way), "{name}");
        assert_eq!(said.headers["content-security-policy"], locked);
        assert_eq!(said.headers["x-content-type-options"], "nosniff");
    }
    assert_eq!(
        desk.get(&cookie, &at("text?", &whole("страница.html"))).await.body["text"],
        "<script>alert(1)</script>"
    );

    let part =
        Request::get(at("file?", deck)).header("host", HOST).header("cookie", &cookie).header("range", "bytes=0-7");
    let part = desk.send(part.body(Body::empty()).unwrap()).await;
    assert_eq!((part.status, &part.body), (StatusCode::PARTIAL_CONTENT, &json!("%PDF-1.3")));
    let size = std::fs::metadata(deck).unwrap().len();
    assert_eq!(part.headers["content-range"], format!("bytes 0-7/{size}"));

    // Every refusal says why, and the page has a sign for each.
    for (path, code) in [("/etc/hosts", "not_named"), (&whole("нет.pdf"), "gone"), (&whole(".env"), "secret")] {
        let said = desk.get(&cookie, &at("look?", path)).await;
        assert_eq!((said.status, said.body["code"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some(code)), "{path}");
        assert!(said.body["problem"].as_str().unwrap().len() > 20);
    }
    for path in [at("look?", deck), at("page?", deck), at("text?", deck), at("file?", deck)] {
        assert_eq!(desk.get("", &path).await.status, StatusCode::UNAUTHORIZED, "a stranger");
    }
}

#[test(flavor = "multi_thread")]
async fn a_device_goes_through_the_folder_of_a_project_and_a_chat_moves_to_another_one() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().canonicalize().unwrap().join("Проект");
    std::fs::create_dir(folder.join("src")).unwrap();
    std::fs::write(folder.join("src/план.md"), "# План").unwrap();
    std::fs::write(folder.join(".env"), "TOKEN=1").unwrap();
    let project = |rest: &str| format!("/api/projects/{}/{rest}", desk.project);

    let tree = desk.post(&cookie, &project("files"), json!({ "open": ["src"] })).await.body;
    let names = |way: &str| {
        let items = tree["folders"][way]["items"].as_array().unwrap();
        items.iter().map(|item| item["name"].as_str().unwrap().to_owned()).collect::<Vec<_>>()
    };
    assert_eq!((names(""), names("src")), (vec!["src".into(), ".env".into()], vec!["план.md".into()]));
    assert_eq!(tree["folders"][""]["items"][1]["secret"], true);
    let again = desk.post(&cookie, &project("files"), json!({ "open": ["src"], "known": tree["version"] })).await.body;
    assert_eq!((&again["version"], again.get("folders")), (&tree["version"], None), "nothing is another one");
    let found = desk.get(&cookie, &project("files/find?q=%D0%BF%D0%BB%D0%B0%D0%BD")).await.body;
    assert_eq!(found, json!({ "files": [{ "way": "src/план.md", "kind": "markdown" }] }));
    assert_eq!(desk.get(&cookie, &project("files/changed")).await.body, json!({ "files": [] }));

    // Whatever lies there opens, and nothing else does.
    let words = |path: &str| {
        let path: String = path.bytes().map(|byte| format!("%{byte:02X}")).collect();
        project(&format!("papers/text?path={path}"))
    };
    let plan = folder.join("src/план.md");
    assert_eq!(desk.get(&cookie, &words(plan.to_str().unwrap())).await.body["text"], "# План");
    let secret = folder.join(".env");
    for (path, code) in [("/etc/hosts", "not_named"), (secret.to_str().unwrap(), "secret")] {
        let said = desk.get(&cookie, &words(path)).await;
        assert_eq!((said.status, said.body["code"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, Some(code)), "{path}");
    }

    // Without git there is one folder and nothing to tidy up.
    let copies = desk.get(&cookie, &project("worktrees")).await.body;
    assert_eq!(copies, json!({ "server": false, "copies": [], "branches": [] }));
    let gone = Request::delete(project("trees?path=/nowhere")).header("host", HOST).header("cookie", &cookie);
    let gone = gone.header("x-gorynych", "1").header("content-type", "application/json");
    let said = desk.send(gone.body(Body::from(r#"{"lose":[".env"]}"#)).unwrap()).await;
    assert_eq!((said.status, said.body["problem"].is_string()), (StatusCode::UNPROCESSABLE_ENTITY, true));

    let other = desk.dir.path().canonicalize().unwrap().join("Другой");
    std::fs::create_dir(&other).unwrap();
    let other = desk.core.add_project(other.to_str().unwrap()).unwrap().id;
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "codex/own" }] });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let to = |project: &str| json!({ "moves": [{ "chatId": chat, "projectId": project }] });
    let went =
        |from: &str| json!({ "back": [{ "chatId": chat, "projectId": from }], "waits": [], "stayed": [], "made": [] });
    let moved = desk.post(&cookie, "/api/chats/move", to(&other)).await;
    assert_eq!((moved.status, moved.body), (StatusCode::OK, went(&desk.project)));
    let events = desk.get(&cookie, &format!("/api/chats/{chat}/events")).await.body;
    let body = &events["events"][0]["body"];
    assert_eq!(
        (&body["kind"], &body["from"]["name"], &body["to"]["projectId"]),
        (&json!("moved"), &json!("Проект"), &json!(other))
    );
    // What each chat of such a folder is about.
    let sorting = desk.get(&cookie, "/api/sorting").await.body;
    assert_eq!(sorting, json!([{ "projectId": other, "places": [], "stays": [{ "chatId": chat, "among": [] }] }]));
    let back = desk.post(&cookie, "/api/chats/move", to(&desk.project)).await;
    assert_eq!((back.status, back.body), (StatusCode::OK, went(&other)));
    for (path, body) in [(project("files"), json!({ "open": [] })), ("/api/chats/move".into(), to(&other))] {
        assert_eq!(desk.post("", &path, body).await.status, StatusCode::UNAUTHORIZED, "a stranger");
    }
    let sorting = "/api/sorting".to_owned();
    for path in
        [project("files/find?q=a"), project("files/changed"), project("worktrees"), words("/etc/hosts"), sorting]
    {
        assert_eq!(desk.get("", &path).await.status, StatusCode::UNAUTHORIZED, "a stranger");
    }
}

#[test(flavor = "multi_thread")]
async fn a_page_a_table_a_sound_and_a_folder_are_shown_and_what_is_foreign_in_them_stays_locked_in() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().canonicalize().unwrap().join("Проект");
    let put = |name: &str, bytes: &[u8]| std::fs::write(folder.join(name), bytes).unwrap();
    put("страница.html", "<h1>Привет</h1><script>alert(1)</script><img src=https://example.com/a.png>".as_bytes());
    put("смета.csv", "Работа;Часы\nШапка;12,5\n".as_bytes());
    let sound = b"RIFF\x24\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x40\x1f\0\0\x40\x1f\0\0\x01\0\x08\0data\0\0\0\0";
    put("запись.wav", sound);
    let whole = |name: &str| folder.join(name).to_str().unwrap().to_owned();
    let new = json!({
        "key": "k1",
        "projectId": desk.project,
        "members": [{ "accountId": "claude/own" }],
        "text": format!("Смета: {}", whole("смета.csv")),
    });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let at = |what: &str, path: &str| {
        let path: String = path.bytes().map(|byte| format!("%{byte:02X}")).collect();
        format!("/api/chats/{chat}/papers/{what}?path={path}")
    };
    let page = desk.get(&cookie, &at("locked", &whole("страница.html"))).await;
    assert_eq!((page.status, &page.body), (StatusCode::OK, &json!("<h1>Привет</h1><img>")));
    assert_eq!(page.headers["content-type"], "text/html; charset=utf-8");
    // Also when somebody opens the address by itself, nothing runs and nothing is loaded.
    let rules = page.headers["content-security-policy"].to_str().unwrap();
    assert!(
        rules.starts_with("default-src 'none';") && rules.ends_with("; frame-ancestors 'self'; sandbox"),
        "{rules}"
    );
    assert_eq!(
        (&page.headers["x-dns-prefetch-control"], &page.headers["cache-control"]),
        (&"off".parse().unwrap(), &"no-store".parse().unwrap())
    );

    let table = desk.get(&cookie, &at("table", &whole("смета.csv"))).await.body;
    assert_eq!(table, json!({ "sheets": [], "rows": [["Работа", "Часы"], ["Шапка", "12,5"]] }));
    let sound = desk.get(&cookie, &at("file", &whole("запись.wav"))).await.headers;
    assert_eq!(
        (&sound["content-type"], &sound["accept-ranges"]),
        (&"audio/wav".parse().unwrap(), &"bytes".parse().unwrap())
    );
    assert!(sound["content-disposition"].to_str().unwrap().starts_with("inline;"));

    let inside = desk.get(&cookie, &at("inside", folder.to_str().unwrap())).await.body;
    let first = json!({ "name": "запись.wav", "kind": "sound", "size": 44, "path": whole("запись.wav") });
    assert_eq!((&inside["entries"][0], inside["entries"].as_array().unwrap().len()), (&first, 3));
    let all = desk.get(&cookie, &format!("/api/chats/{chat}/papers")).await.body;
    let given = &all["papers"][0];
    assert_eq!(
        (&given["name"], &given["kind"], &given["how"]),
        (&json!("смета.csv"), &json!("table"), &json!("given"))
    );
    assert_eq!((all["papers"].as_array().unwrap().len(), given.get("memberId")), (1, None));
    for path in ["locked", "table", "inside"].map(|what| at(what, &whole("смета.csv"))) {
        assert_eq!(desk.get("", &path).await.status, StatusCode::UNAUTHORIZED, "a stranger");
    }
    assert_eq!(desk.get("", &format!("/api/chats/{chat}/papers")).await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn only_on_the_mac_itself_a_file_opens_in_its_program() {
    let desk = Desk::new().await;
    let cookie = desk.device("iPhone").await;
    let folder = desk.dir.path().canonicalize().unwrap().join("Проект");
    for name in ["a.pdf", "b.sh"] {
        std::fs::write(folder.join(name), "x").unwrap();
    }
    std::os::unix::fs::symlink(folder.join("b.sh"), folder.join("c.pdf")).unwrap();
    let new = json!({ "key": "k1", "projectId": desk.project, "members": [{ "accountId": "claude/own" }] });
    let chat = desk.post(&cookie, "/api/chats", new).await.body["id"].as_str().unwrap().to_owned();
    let path = format!("/api/chats/{chat}/papers/open");
    let shown = desk.app();
    let asks = |name: &str, show: bool| json!({ "path": folder.join(name), "show": show });
    assert!(
        desk.post(&cookie, &path, asks("a.pdf", false)).await.body["problem"].is_string(),
        "a phone shows nothing there"
    );
    let window = desk.window();
    for (name, show, status) in [
        ("a.pdf", false, StatusCode::OK),
        ("b.sh", true, StatusCode::OK),
        ("b.sh", false, StatusCode::UNPROCESSABLE_ENTITY),
        // It is called like a document and leads to a script.
        ("c.pdf", false, StatusCode::UNPROCESSABLE_ENTITY),
        ("d.pdf", true, StatusCode::UNPROCESSABLE_ENTITY),
    ] {
        assert_eq!(window("POST", &path, asks(name, show)).await.status, status, "{name} {show}");
    }
    assert_eq!(*shown.lock().unwrap(), [folder.join("a.pdf"), folder.join("b.sh")]);
}

#[test(flavor = "multi_thread")]
async fn from_outside_a_link_is_not_enough() {
    let desk = Desk::new().await;
    let said = desk.outside("", "/api/pair", json!({ "code": desk.code(), "name": "iPhone" })).await;
    let cookie = said.new_cookie();
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "make_key");
    assert_eq!(desk.look(&cookie, "/api/hello").await.body, json!({ "connected": false, "needs": "make_key" }));
    // Whoever finds this cookie later cannot make a key of his own with it.
    desk.later("born = born - 700");
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "not_connected");
    assert_eq!(desk.outside(&cookie, "/api/face/new", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::OK);
    assert_eq!(desk.look(&cookie, "/api/hello").await.body, json!({ "connected": true, "needs": null }));
}

#[test(flavor = "multi_thread")]
async fn a_stolen_cookie_is_of_no_use_after_a_while() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    desk.later("used = used - 3700, proven = proven - 3700");
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "show_face");
    assert_eq!(
        desk.show(&cookie, &Phone::new(2), &desk.question().await).await.status,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::UNAUTHORIZED);
    let stolen = cookie;
    let cookie = desk.show(&stolen, &phone, &desk.question().await).await.new_cookie();
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::OK);
    // The face of the owner must not bring the copy back to life.
    assert_eq!(desk.look(&stolen, "/api/state").await.body["code"], "not_connected");
    // Even a page in constant use asks once a day.
    desk.later("proven = proven - 90000");
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "show_face");
}

#[test(flavor = "multi_thread")]
async fn an_answer_to_a_question_works_once() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    let question = desk.question().await;
    assert_eq!(desk.show(&cookie, &phone, &question).await.status, StatusCode::OK);
    assert_eq!(desk.show(&cookie, &phone, &question).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(desk.show(&cookie, &phone, "made-up").await.status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[test(flavor = "multi_thread")]
async fn the_page_on_the_home_screen_comes_in_with_the_same_face_and_is_lost_with_the_phone() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let safari = desk.phone(&phone).await;
    assert_eq!(desk.look("", "/api/hello").await.body["needs"], "link_or_face");
    let said = desk.show("", &phone, &desk.question().await).await;
    let installed = said.new_cookie();
    assert_eq!(desk.look(&installed, "/api/state").await.status, StatusCode::OK);
    let mac = desk.device("Mac").await;
    desk.disconnect(&mac, "iPhone").await;
    for cookie in [&safari, &installed] {
        assert_eq!(desk.look(cookie, "/api/state").await.body["code"], "not_connected");
    }
    // The page then tells the phone not to offer this key any more.
    assert_eq!(desk.show("", &phone, &desk.question().await).await.body["code"], "forgotten_key");
    assert_eq!(desk.get(&mac, "/api/state").await.status, StatusCode::OK);
}

#[test(flavor = "multi_thread")]
async fn what_opens_the_door_wider_asks_for_the_face_again() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    desk.later("proven = proven - 400");
    // Whoever signs in as somebody else gets every word that is said to an agent from then on.
    let sign_ins = ["/api/accounts/claude%2Fown/login", "/api/tasks/login"];
    for path in ["/api/devices/link", "/api/projects", "/api/accounts", "/api/sessions/bring"].iter().chain(&sign_ins) {
        let said = desk.outside(&cookie, path, json!({})).await;
        assert_eq!((said.status, &said.body["code"]), (StatusCode::FORBIDDEN, &json!("show_face")), "{path}");
    }
    let stays = desk.changes_outside(Request::patch("/api/devices/link"), &cookie, json!({ "guest": false })).await;
    assert_eq!((stays.status, &stays.body["code"]), (StatusCode::FORBIDDEN, &json!("show_face")));
    // What a folder starts by itself runs without a question from then on. A no needs nothing.
    let trusts = async |allow: bool| {
        let word = json!({ "version": "x", "allow": allow });
        desk.outside(&cookie, &format!("/api/projects/{}/trust", desk.project), word).await
    };
    assert_eq!(trusts(true).await.body["code"], "show_face");
    assert_ne!(trusts(false).await.body["code"], "show_face");
    // Whoever lets new conversations come by themselves lets their projects in as well. To stop it needs nothing.
    let bring_new = json!("2026-12-01T00:00:00Z");
    for (value, wanted) in [(bring_new.clone(), StatusCode::FORBIDDEN), (Value::Null, StatusCode::OK)] {
        let said = desk.set_outside(&cookie, json!({ "bringNew": value })).await;
        assert_eq!(said.status, wanted, "{}", said.body);
    }
    assert_eq!(desk.set_outside(&cookie, json!({ "theme": "dark" })).await.status, StatusCode::OK);
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::OK);
    let cookie = desk.show(&cookie, &phone, &desk.question().await).await.new_cookie();
    assert_eq!(desk.outside(&cookie, "/api/devices/link", json!({})).await.status, StatusCode::OK);
    assert_eq!(desk.set_outside(&cookie, json!({ "bringNew": bring_new })).await.status, StatusCode::OK);
}

/// Whoever has picked up an open phone cannot let an agent do everything without a question.
#[test(flavor = "multi_thread")]
async fn from_outside_an_agent_stops_asking_only_behind_a_face() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    let begin = async |cookie: &str, key: &str, mode: &str| {
        let member = json!({ "accountId": "claude/own", "mode": mode });
        desk.outside(cookie, "/api/chats", json!({ "key": key, "projectId": desk.project, "members": [member] })).await
    };
    let chat = begin(&cookie, "k1", "ask").await.body;
    let (chat, member) = (chat["id"].as_str().unwrap(), chat["members"][0]["id"].as_str().unwrap());
    let change = async |cookie: &str, change: Value| {
        desk.changes_outside(Request::patch(format!("/api/members/{member}")), cookie, change).await
    };
    let full = json!({ "accountId": "claude/own", "mode": "full" });
    desk.later("proven = proven - 400");
    for said in [
        change(&cookie, json!({ "mode": "full" })).await,
        begin(&cookie, "k2", "full").await,
        desk.outside(&cookie, &format!("/api/chats/{chat}/members"), full).await,
        desk.set_outside(&cookie, json!({ "mode": "full" })).await,
    ] {
        assert_eq!((said.status, &said.body["code"]), (StatusCode::FORBIDDEN, &json!("show_face")), "{}", said.body);
    }
    let state = desk.core.state().unwrap();
    let modes: Vec<_> = state.chats.iter().flat_map(|chat| &chat.members).map(|member| member.mode).collect();
    assert_eq!((modes, state.settings.get("mode")), (vec![Mode::Ask], None), "nothing of it has happened");
    // A mode that asks about whatever could do harm needs no face, and neither does another model.
    assert_eq!(change(&cookie, json!({ "mode": "auto" })).await.status, StatusCode::OK);

    let cookie = desk.show(&cookie, &phone, &desk.question().await).await.new_cookie();
    assert_eq!(change(&cookie, json!({ "mode": "full" })).await.status, StatusCode::OK);
    desk.later("proven = proven - 400");
    assert_eq!(change(&cookie, json!({ "mode": "full" })).await.status, StatusCode::OK, "it is so already");
    assert_eq!(begin(&cookie, "k3", "full").await.status, StatusCode::FORBIDDEN, "another one is another matter");
    // What the person has made the usual mode is given to every new chat anyway.
    desk.core.set(json!({ "mode": "full" }).as_object().unwrap()).unwrap();
    assert_eq!(begin(&cookie, "k4", "full").await.status, StatusCode::OK);
}

#[test(flavor = "multi_thread")]
async fn on_the_mac_itself_no_face_is_asked() {
    let desk = Desk::new().await;
    let cookie = desk.device("Mac").await;
    desk.later("used = 0, proven = 0, born = 0");
    assert_eq!(desk.get(&cookie, "/api/state").await.status, StatusCode::OK);
    assert_eq!(desk.post(&cookie, "/api/devices/link", json!({})).await.status, StatusCode::OK);
    assert_eq!(desk.post(&cookie, "/api/face", json!({})).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    // A cookie of the Mac is no key for the public address.
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::UNAUTHORIZED);
}

#[test(flavor = "multi_thread")]
async fn the_window_of_the_app_comes_in_by_itself_and_only_on_the_mac() {
    let desk = Desk::new().await;
    let key = desk.server.window_key().unwrap();
    let look = async |door: &Router, host: &str, path: &str| {
        let request = Request::get(path).header("host", host).header("user-agent", format!("Mozilla/5.0{key}"));
        desk.through(door, request.body(Body::empty()).unwrap()).await
    };
    let number = "127.0.0.1:8800";
    assert_eq!(look(&desk.home, number, "/api/hello").await.body["connected"], true);
    assert_eq!(look(&desk.home, number, "/api/state").await.status, StatusCode::OK);
    assert_eq!(look(&desk.home, number, "/chat/1").await.status, StatusCode::OK);
    // Nobody has connected it, so there is nothing to show among the devices and nothing to take away.
    assert_eq!(look(&desk.home, number, "/api/devices").await.body, json!([]));
    assert_eq!(look(&desk.outside, OUTSIDE, "/api/state").await.status, StatusCode::UNAUTHORIZED);
    assert!(desk.server.window_key().is_none(), "there is one window and one key");
}

/// Browsers send a cookie to every port of a name, and `localhost` belongs to every program on this Mac.
#[test(flavor = "multi_thread")]
async fn a_browser_gets_its_key_only_under_a_name_of_our_own() {
    let desk = Desk::new().await;
    // Also a name from an earlier start: whoever has listened there while the app was closed may have left something behind in the browser.
    for host in
        ["localhost:8800", "127.0.0.1:8800", "[::1]:8800", "gorynych.localhost:8800", "old.gorynych.localhost:8800"]
    {
        let request = Request::get("/chat/1?a=b").header("host", host).body(Body::empty()).unwrap();
        let page = desk.send(request).await;
        let words = page.body.as_str().unwrap();
        assert!(page.status == StatusCode::OK && words.contains("Открой Горыныча из его меню"), "{host}: {words}");
        assert!(!words.contains("/assets/"), "nothing of the real page is there: {host}");
        let body = json!({ "code": desk.code(), "name": "x" }).to_string();
        let request = Request::post("/api/pair").header("host", host).header("x-gorynych", "1");
        let said = desk.send(request.header("content-type", "application/json").body(Body::from(body)).unwrap()).await;
        assert_eq!((said.body["code"].as_str(), said.cookie), (Some("wrong_address"), None), "{host}");
    }
    let mac = desk.device("Mac").await;
    assert_eq!(desk.get(&mac, "/api/state").await.status, StatusCode::OK);
    let link = desk.post(&mac, "/api/devices/link?here=true", json!({})).await.body;
    assert!(link["url"].as_str().unwrap().starts_with("http://try.gorynych.localhost:8800/connect#"), "{link}");

    // The app has been closed and opened again, and with that it has another name. The old cookie opens nothing there either.
    let next = Server::new(desk.core.clone(), 8800, None);
    let host = next.home().trim_start_matches("http://").to_owned();
    assert_ne!(host, HOST);
    for host in [host.as_str(), HOST] {
        let request =
            Request::get("/api/state").header("host", host).header("cookie", &mac).body(Body::empty()).unwrap();
        let said = desk.through(&router(next.clone(), Door::Home), request).await;
        assert_eq!(said.status, StatusCode::UNAUTHORIZED, "{host}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_request_from_outside_cannot_call_itself_one_of_this_mac() {
    let desk = Desk::new().await;
    let cookie = desk.phone(&Phone::new(1)).await;
    desk.later("proven = 0");
    for host in [HOST, "127.0.0.1:8800", "localhost:8800", ""] {
        let request = Request::get("/api/state").header("host", host).header("cookie", &cookie);
        let said = desk.through(&desk.outside, request.body(Body::empty()).unwrap()).await;
        assert_eq!(said.body["code"], "wrong_address", "{host}");
    }
    let whole = Request::get(format!("{ORIGIN}/api/state")).header("cookie", &cookie).body(Body::empty()).unwrap();
    assert_ne!(desk.through(&desk.outside, whole).await.status, StatusCode::OK);
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "show_face");
}

#[test(flavor = "multi_thread")]
async fn strangers_who_ask_a_lot_do_not_push_out_the_person() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    let question = desk.question().await;
    for _ in 0..300 {
        desk.question().await;
    }
    assert_eq!(desk.show(&cookie, &phone, &question).await.status, StatusCode::OK);
}

/// The helper lets four hundred of them in at once, and until the end of what each brings the service holds it in memory.
#[test(flavor = "multi_thread")]
async fn whoever_has_no_right_yet_cannot_make_the_mac_hold_much() {
    let desk = Desk::new().await;
    for path in ["/api/pair", "/api/face/done", "/api/face/new/done"] {
        let said = desk.outside("", path, json!({ "code": "x".repeat(100_000), "name": "x" })).await;
        assert_eq!(said.status, StatusCode::PAYLOAD_TOO_LARGE, "{path}");
    }
}

#[test(flavor = "multi_thread")]
async fn a_link_that_a_lost_device_has_made_is_dead_too() {
    let desk = Desk::new().await;
    let (mac, phone) = (desk.device("Mac").await, desk.device("iPhone").await);
    let mut codes = Vec::new();
    for cookie in [&phone, &mac] {
        let link = desk.post(cookie, "/api/devices/link", json!({})).await.body;
        codes.push(link["url"].as_str().unwrap().split_once('#').unwrap().1.to_owned());
    }
    desk.disconnect(&mac, "iPhone").await;
    let mut tries = Vec::new();
    for code in codes {
        tries.push(desk.post("", "/api/pair", json!({ "code": code, "name": "x" })).await.status);
    }
    assert_eq!(tries, [StatusCode::GONE, StatusCode::OK]);
}

/// Every browser and installed page of one phone has a stream, and many of them are cut at the same moment.
#[test(flavor = "multi_thread")]
async fn a_lost_phone_hears_nothing_more_however_many_pages_it_has_open() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let mut pages = vec![desk.phone(&phone).await];
    for _ in 0..24 {
        pages.push(desk.show("", &phone, &desk.question().await).await.new_cookie());
    }
    let mut streams = Vec::new();
    for cookie in &pages {
        let mut stream = Stream::through(&desk.outside, OUTSIDE, cookie, "/api/stream").await;
        stream.has_begun().await;
        streams.push(stream);
    }
    let mac = desk.device("Mac").await;
    let opening = pages[0].clone();
    // One more page that opens at this very moment.
    let (late, ()) = tokio::join!(
        async {
            let mut late = Vec::new();
            for _ in 0..40 {
                let request = Request::get("/api/stream").header("host", OUTSIDE).header("cookie", &opening);
                let answer = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
                if answer.status() == StatusCode::OK {
                    late.push(Stream { body: answer.into_body(), text: String::new() });
                }
                tokio::task::yield_now().await;
            }
            late
        },
        desk.disconnect(&mac, "iPhone"),
    );
    for mut stream in streams.into_iter().chain(late) {
        stream.ends().await;
    }
}

#[test(flavor = "multi_thread")]
async fn an_open_page_closes_when_the_face_was_shown_too_long_ago() {
    let desk = Desk::new().await;
    let cookie = desk.phone(&Phone::new(1)).await;
    let mut stream = Stream::through(&desk.outside, OUTSIDE, &cookie, "/api/stream").await;
    stream.next().await.unwrap();
    let mac = desk.device("Mac").await;
    desk.device("iPad").await;
    desk.later("proven = proven - 90000");
    // It looks every few minutes, and whenever somebody is disconnected.
    desk.disconnect(&mac, "iPad").await;
    stream.ends().await;
}

#[test(flavor = "multi_thread")]
async fn a_second_start_on_the_same_data_leaves_the_first_alone() {
    gorynych_stand_in::install();
    let dir = tempfile::tempdir().unwrap();
    let paths = Paths::new(dir.path().join("data"));
    let first = Service::start(&paths, Home::anywhere().await.unwrap(), false).await.unwrap();
    let second = Service::start(&paths, Home::anywhere().await.unwrap(), false).await;
    assert!(second.err().unwrap().to_string().contains("уже работает"));
    assert!(Home::at(first.port).await.err().unwrap().to_string().contains("занят"));

    use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
    // Both addresses that the name means are ours, so nobody else can wait at one of them.
    for address in ["127.0.0.1", "::1"] {
        let mut line = tokio::net::TcpStream::connect((address, first.port)).await.unwrap();
        let host = format!("gorynych.localhost:{}", first.port);
        let ask = format!("GET /api/hello HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
        line.write_all(ask.as_bytes()).await.unwrap();
        let mut answer = String::new();
        line.read_to_string(&mut answer).await.unwrap();
        assert!(answer.starts_with("HTTP/1.1 200") && answer.contains(r#""connected":false"#), "{answer}");
    }
    // Accounts are looked at again and again only while a page is open, and here there has never been one.
    assert!(!first.server.core.somebody_looks());
    let home = first.server.home();
    assert_eq!(home_of(&paths).unwrap(), home, "the command line names the port that it really has");
    drop(first);

    // Without an app there is no menu that leads a browser in, so its name stays and the browser with it.
    let name = |home: &str| home.split(':').nth(1).unwrap().to_owned();
    let next = Service::start(&paths, Home::anywhere().await.unwrap(), false).await.unwrap();
    assert_eq!(name(&next.server.home()), name(&home));
    let core = &next.server.core;
    core.add_link("code", jiff::Timestamp::now().as_second() + 60, None).unwrap();
    core.connect_device("code", "Chrome", "token").unwrap().unwrap();
    drop(next);
    let next = Service::start(&paths, Home::anywhere().await.unwrap(), false).await.unwrap();
    assert_eq!(next.server.core.devices("").unwrap().len(), 1);
    drop(next);
    // The app takes another one with each start, and whoever came in under the old one is a stranger.
    let app = Service::start(&paths, Home::anywhere().await.unwrap(), true).await.unwrap();
    assert_ne!(name(&app.server.home()), name(&home));
    assert!(app.server.core.devices("").unwrap().is_empty() && home_of(&paths).unwrap() == app.server.home());
}

/// One request after another over the same real line.
async fn over(line: &mut tokio::net::TcpStream, path: &str, more: &str) -> String {
    let ask = format!("GET {path} HTTP/1.1\r\nHost: {HOST}\r\n{more}\r\n");
    line.write_all(ask.as_bytes()).await.unwrap();
    let mut said = Vec::new();
    loop {
        let text = String::from_utf8_lossy(&said).into_owned();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let long = head.lines().find_map(|one| one.to_lowercase().strip_prefix("content-length: ")?.parse().ok());
            if body.len() >= long.unwrap_or(0) {
                return text;
            }
        }
        assert!(line.read_buf(&mut said).await.unwrap() > 0, "it ended in the middle: {text}");
    }
}

/// Another account can listen at any port under our name, and a connected browser hands it this cookie.
#[test(flavor = "multi_thread")]
async fn a_program_of_another_account_gets_nothing_here_whatever_cookie_it_has_caught() {
    use std::net::SocketAddr;
    let desk = Desk::new().await;
    let cookie = format!("Cookie: {}\r\n", desk.device("Safari").await);
    let window = format!("User-Agent: Mozilla/5.0{}\r\n", desk.server.window_key().unwrap());
    let open = async |is_ours: fn(SocketAddr, SocketAddr) -> bool| {
        let door = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let there = door.local_addr().unwrap();
        tokio::spawn(axum::serve(door, home_door(desk.server.clone(), is_ours)).into_future());
        async move || tokio::net::TcpStream::connect(there).await.unwrap()
    };

    let theirs = open(|_, _| false).await;
    for path in ["/api/hello", "/api/state", "/api/devices", "/api/no-such-thing"] {
        let said = over(&mut theirs().await, path, &cookie).await;
        assert!(said.starts_with("HTTP/1.1 403") && said.contains(r#""code":"other_account""#), "{path}: {said}");
        assert!(said.to_lowercase().contains("connection: close"), "{said}");
    }
    let said = over(&mut theirs().await, "/", &cookie).await;
    assert!(
        said.starts_with("HTTP/1.1 403") && said.contains("<h1>Горыныч открыт в другой учётной записи</h1>"),
        "{said}"
    );
    // The window of the app stays in by its own key, whatever macOS says about its line.
    let said = over(&mut theirs().await, "/api/state", &window).await;
    assert!(said.starts_with("HTTP/1.1 200"), "{said}");

    static ASKED: AtomicUsize = AtomicUsize::new(0);
    let ours = open(|_, _| ASKED.fetch_add(1, Ordering::Relaxed) < 9).await;
    let mut line = ours().await;
    for _ in 0..3 {
        let said = over(&mut line, "/api/state", &cookie).await;
        assert!(said.starts_with("HTTP/1.1 200"), "{said}");
    }
    assert_eq!(ASKED.load(Ordering::Relaxed), 1, "once for a line, and not for each request");
    over(&mut ours().await, "/api/hello", "").await;
    assert_eq!(ASKED.load(Ordering::Relaxed), 2);
}

/// A browser on this Mac hands its cookie to any program that listens under our name. With it one could make a key at the public address.
#[test(flavor = "multi_thread")]
async fn the_cookie_of_a_browser_on_this_mac_opens_nothing_from_outside() {
    let desk = Desk::new().await;
    let cookie = desk.device("Safari").await;
    assert_eq!(desk.get(&cookie, "/api/state").await.status, StatusCode::OK);
    let hello = desk.look(&cookie, "/api/hello").await.body;
    assert_eq!(hello, json!({ "connected": false, "needs": "link_or_face" }));
    assert_eq!(desk.look(&cookie, "/api/state").await.body["code"], "not_connected");
    let asked = desk.outside(&cookie, "/api/face/new", json!({})).await;
    assert_eq!((asked.status, asked.body["challenge"].as_str()), (StatusCode::UNPROCESSABLE_ENTITY, None));
}

#[test(flavor = "multi_thread")]
async fn a_port_that_somebody_holds_at_the_other_address_is_not_ours() {
    let theirs = tokio::net::TcpListener::bind(("::1", 0)).await.unwrap();
    let port = theirs.local_addr().unwrap().port();
    assert!(Home::at(port).await.is_err());
}

/// Reads the events of the stream one by one.
struct Stream {
    body: Body,
    text: String,
}

impl Stream {
    async fn open(desk: &Desk, cookie: &str, path: &str) -> Self {
        Self::through(&desk.home, HOST, cookie, path).await
    }

    async fn through(door: &Router, host: &str, cookie: &str, path: &str) -> Self {
        Self::begin(door, Request::get(path).header("host", host).header("cookie", cookie)).await
    }

    /// Of the page in the window of the app.
    async fn window(desk: &Desk, path: &str) -> Self {
        let name = format!("Mozilla/5.0{}", desk.server.window_key().unwrap());
        Self::begin(&desk.home, Request::get(path).header("host", "127.0.0.1:8800").header("user-agent", name)).await
    }

    async fn begin(door: &Router, request: axum::http::request::Builder) -> Self {
        let answer = door.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(answer.headers()["content-type"], "text/event-stream");
        Self { body: answer.into_body(), text: String::new() }
    }

    /// Everything up to the first one of this kind, which is the last.
    async fn until(&mut self, kind: &str) -> Vec<Value> {
        let mut said: Vec<Value> = Vec::new();
        let comes = async {
            while said.last().is_none_or(|push| push["type"] != kind) {
                said.push(self.next().await.unwrap());
            }
        };
        tokio::time::timeout(Duration::from_secs(10), comes).await.unwrap_or_else(|_| panic!("no {kind} comes"));
        said
    }

    /// Reads what comes at the beginning. There a line looks by itself whether it may stay, and after that only every five minutes: whoever
    /// wants to see that it is cut off must not be content with that look.
    async fn has_begun(&mut self) {
        while let Ok(Some(_)) = tokio::time::timeout(Duration::from_millis(50), self.next()).await {}
    }

    /// It may still say what was on its way. A stream that goes on is alive for ever, with a word every 15 seconds.
    async fn ends(&mut self) {
        let end = async { while self.next().await.is_some() {} };
        tokio::time::timeout(Duration::from_secs(10), end).await.expect("the stream goes on");
    }

    async fn next(&mut self) -> Option<Value> {
        loop {
            if let Some((event, rest)) = self.text.split_once("\n\n") {
                let data = event
                    .lines()
                    .find_map(|line| line.strip_prefix("data: "))
                    .map(|data| serde_json::from_str(data).unwrap());
                self.text = rest.to_owned();
                match data {
                    Some(data) => return Some(data),
                    None => continue,
                }
            }
            let frame = tokio::time::timeout(Duration::from_secs(15), self.body.frame())
                .await
                .expect("the stream is silent")?;
            self.text.push_str(std::str::from_utf8(&frame.unwrap().into_data().unwrap()).unwrap());
        }
    }
}

/// A look into the file changes nothing, and the colours are nobody's danger. Skills, rules and modes are.
#[test(flavor = "multi_thread")]
async fn from_outside_a_profile_opens_no_door_without_a_face() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    let set = |changes: Value| desk.core.set(changes.as_object().unwrap()).unwrap();
    set(json!({ "theme": "dark", "allowed": ["github/push"] }));
    let file = desk.look(&cookie, "/api/profile/file?without=skills").await;
    let name = file.headers[header::CONTENT_DISPOSITION].to_str().unwrap();
    assert!(name.starts_with("attachment") && name.ends_with(".gorynych"), "{name}");
    let packed = desk.core.profile_file(&std::collections::BTreeSet::new()).unwrap();
    set(json!({ "theme": null, "allowed": null }));

    let request = Request::post("/api/profile/look").header("host", OUTSIDE).header("origin", ORIGIN);
    let request = request.header("cookie", &cookie).header("x-gorynych", "1");
    let request = request.header("content-type", "application/octet-stream").body(Body::from(packed)).unwrap();
    let inside = desk.through(&desk.outside, request).await.body;
    assert_eq!(inside["own"], true, "{inside}");
    desk.later("proven = proven - 400");
    let take = |items: Value| json!({ "id": inside["id"], "items": items });
    let refused = desk.outside(&cookie, "/api/profile/take", take(json!([["allowed", "github/push"]]))).await;
    assert_eq!((refused.status, &refused.body["code"]), (StatusCode::FORBIDDEN, &json!("show_face")));
    let taken = desk.outside(&cookie, "/api/profile/take", take(json!([["look", "theme"]]))).await;
    assert_eq!((taken.status, &taken.body["parts"]), (StatusCode::OK, &json!({ "look": 1 })));
    let settings = desk.core.state().unwrap().settings;
    assert_eq!((settings["theme"].as_str(), settings.get("allowed")), (Some("dark"), None));
    assert_eq!(desk.outside(&cookie, "/api/profile/back", json!({})).await.body, json!({ "back": 1, "kept": 0 }));
}

/// A new project needs a face that was shown just now (docs/api.md, "The face"), and
/// this request makes one of any folder in which somebody has ever talked to an agent, the whole home folder too.
#[test(flavor = "multi_thread")]
async fn a_conversation_from_a_terminal_does_not_make_a_project_without_a_face() {
    let desk = Desk::new().await;
    let cookie = desk.phone(&Phone::new(1)).await;
    desk.later("proven = proven - 400");
    let elsewhere = desk.dir.path().canonicalize().unwrap().join("Личное");
    std::fs::create_dir(&elsewhere).unwrap();
    let id = "a0000000-0000-4000-8000-000000000009";
    let drawer = desk.dir.path().join("data/home/.claude/projects/-some-folder");
    std::fs::create_dir_all(&drawer).unwrap();
    let line = json!({"type":"user","uuid":"1","parentUuid":null,"isSidechain":false,"timestamp":"2026-12-20T10:00:01.000Z","cwd":elsewhere,
        "entrypoint":"cli","origin":{"kind":"human"},"message":{"role":"user","content":"Раз"}});
    std::fs::write(drawer.join(format!("{id}.jsonl")), format!("{line}\n")).unwrap();
    let before = desk.core.state().unwrap().projects.len();
    let refused = desk.outside(&cookie, "/api/projects", json!({ "path": elsewhere })).await;
    assert_eq!(refused.body["code"], "show_face", "the usual way");
    let wish = json!({ "provider": "claude", "accountId": "claude/own", "id": id, "mode": "full" });
    let said = desk.outside(&cookie, "/api/sessions/open", wish).await;
    let after = desk.core.state().unwrap().projects.len();
    assert_eq!((said.body["code"].as_str(), after), (Some("show_face"), before), "{}", said.status);
}
