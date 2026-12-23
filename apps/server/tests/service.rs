//! The service as a browser sees it, with programs that only pretend.

mod phone;

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use http_body_util::BodyExt as _;
use phone::{Phone, client};
use serde_json::{Value, json};
use shtab_core::{Core, Paths};
use shtab_server::{Server, Service, listen, new_link, router};
use tokio::test;
use tower::ServiceExt as _;

const HOST: &str = "localhost:8800";
const OUTSIDE: &str = "hq.example.com";
const ORIGIN: &str = "https://hq.example.com";

struct Desk {
    app: Router,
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

impl Desk {
    async fn new() -> Self {
        shtab_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Проект");
        std::fs::create_dir(&folder).unwrap();
        let core = Core::open(&Paths { data: dir.path().join("data") }).unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        let server = Server::new(core.clone(), 8800, Some("https://hq.example.com".into()));
        Self { app: router(server.clone()), server, core, project, dir }
    }

    async fn send(&self, request: Request<Body>) -> Said {
        let answer = self.app.clone().oneshot(request).await.unwrap();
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
        let request = Request::post(path).header("host", HOST).header("cookie", cookie).header("x-shtab", "1");
        self.send(request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap()).await
    }

    /// A request over the public address, as the tunnel brings it.
    async fn outside(&self, cookie: &str, path: &str, body: Value) -> Said {
        let request = Request::post(path)
            .header("host", OUTSIDE)
            .header("origin", ORIGIN)
            .header("cookie", cookie)
            .header("x-shtab", "1");
        self.send(request.header("content-type", "application/json").body(Body::from(body.to_string())).unwrap()).await
    }

    async fn look(&self, cookie: &str, path: &str) -> Said {
        self.send(Request::get(path).header("host", OUTSIDE).header("cookie", cookie).body(Body::empty()).unwrap())
            .await
    }

    async fn show(&self, cookie: &str, phone: &Phone, question: &str) -> Said {
        let words = client("webauthn.get", question, ORIGIN);
        let (data, signature) = phone.sign(&words, OUTSIDE);
        let face = json!({ "id": BASE64.encode(&phone.id), "client": BASE64.encode(&words), "data": BASE64.encode(data),
            "signature": BASE64.encode(signature), "name": "iPhone, приложение" });
        self.outside(cookie, "/api/face/done", face).await
    }

    async fn question(&self) -> String {
        self.outside("", "/api/face", json!({})).await.body["challenge"].as_str().unwrap().to_owned()
    }

    /// The whole way in from outside: the link, then the face.
    async fn phone(&self, phone: &Phone) -> String {
        let said = self.outside("", "/api/pair", json!({ "code": self.code(), "name": "iPhone" })).await;
        let cookie = said.cookie.unwrap().split(';').next().unwrap().to_owned();
        let asked = self.outside(&cookie, "/api/face/new", json!({})).await.body;
        let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), ORIGIN);
        let key = json!({ "client": BASE64.encode(words), "attestation": BASE64.encode(phone.attestation(OUTSIDE)) });
        let kept = self.outside(&cookie, "/api/face/new/done", key).await;
        assert_eq!(kept.status, StatusCode::OK, "{}", kept.body);
        cookie
    }

    /// Lets time pass for every device.
    fn later(&self, change: &str) {
        let db = rusqlite::Connection::open(self.dir.path().join("data/shtab.db")).unwrap();
        db.execute(&format!("UPDATE device SET {change}"), []).unwrap();
    }

    /// Connects a device the way a person does, and gives its cookie.
    async fn device(&self, name: &str) -> String {
        let code = self.code();
        let said = self.post("", "/api/pair", json!({ "code": code, "name": name })).await;
        assert_eq!(said.status, StatusCode::OK);
        said.cookie.unwrap().split(';').next().unwrap().to_owned()
    }

    fn code(&self) -> String {
        let (url, _) = new_link("http://x", |code, ends| self.core.add_link(code, ends)).unwrap();
        url.split_once('#').unwrap().1.to_owned()
    }
}

#[test(flavor = "multi_thread")]
async fn a_stranger_gets_nothing_but_the_page() {
    let desk = Desk::new().await;
    for path in ["/api/state", "/api/stream", "/api/folders", "/api/devices", "/api/chats/x/events"] {
        let said = desk.get("shtab=0123", path).await;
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
    let (url, _) = new_link("http://x", |code, _| desk.core.add_link(code, 1)).unwrap();
    let code = url.split_once('#').unwrap().1;
    let said = desk.post("", "/api/pair", json!({ "code": code, "name": "x" })).await;
    assert_eq!(said.status, StatusCode::GONE);
}

#[test(flavor = "multi_thread")]
async fn over_the_public_address_the_cookie_never_travels_in_the_open() {
    let desk = Desk::new().await;
    let body = json!({ "code": desk.code(), "name": "iPhone" }).to_string();
    let request = Request::post("/api/pair").header("host", "hq.example.com").header("x-shtab", "1");
    let said = desk.send(request.header("content-type", "application/json").body(Body::from(body)).unwrap()).await;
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
        .send(request(HOST).header("x-shtab", "1").header("origin", "https://evil.example").body(body()).unwrap())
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
async fn a_disconnected_device_is_cut_off_at_once() {
    let desk = Desk::new().await;
    let (mac, phone) = (desk.device("Mac").await, desk.device("iPhone").await);
    let mut stream = Stream::open(&desk, &phone, "/api/stream").await;
    stream.next().await.unwrap();
    let devices = desk.get(&mac, "/api/devices").await.body;
    let lost = devices.as_array().unwrap().iter().find(|device| device["name"] == "iPhone").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let request = Request::delete(format!("/api/devices/{lost}"))
        .header("host", HOST)
        .header("cookie", &mac)
        .header("x-shtab", "1");
    assert_eq!(desk.send(request.body(Body::empty()).unwrap()).await.status, StatusCode::OK);
    while stream.next().await.is_some() {}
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
async fn from_outside_a_link_is_not_enough() {
    let desk = Desk::new().await;
    let said = desk.outside("", "/api/pair", json!({ "code": desk.code(), "name": "iPhone" })).await;
    let cookie = said.cookie.unwrap().split(';').next().unwrap().to_owned();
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
    assert_eq!(desk.show(&cookie, &phone, &desk.question().await).await.status, StatusCode::OK);
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::OK);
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
    let installed = said.cookie.unwrap().split(';').next().unwrap().to_owned();
    assert_eq!(desk.look(&installed, "/api/state").await.status, StatusCode::OK);
    let mac = desk.device("Mac").await;
    let devices = desk.get(&mac, "/api/devices").await.body;
    let lost = devices.as_array().unwrap().iter().find(|device| device["name"] == "iPhone").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let request = Request::delete(format!("/api/devices/{lost}"))
        .header("host", HOST)
        .header("cookie", &mac)
        .header("x-shtab", "1");
    desk.send(request.body(Body::empty()).unwrap()).await;
    for cookie in [&safari, &installed] {
        assert_eq!(desk.look(cookie, "/api/state").await.body["code"], "not_connected");
    }
    assert_eq!(desk.show("", &phone, &desk.question().await).await.status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(desk.get(&mac, "/api/state").await.status, StatusCode::OK);
}

#[test(flavor = "multi_thread")]
async fn what_opens_the_door_wider_asks_for_the_face_again() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.phone(&phone).await;
    desk.later("proven = proven - 400");
    for path in ["/api/devices/link", "/api/projects", "/api/accounts"] {
        let said = desk.outside(&cookie, path, json!({})).await;
        assert_eq!((said.status, &said.body["code"]), (StatusCode::FORBIDDEN, &json!("show_face")), "{path}");
    }
    assert_eq!(desk.look(&cookie, "/api/state").await.status, StatusCode::OK);
    desk.show(&cookie, &phone, &desk.question().await).await;
    assert_eq!(desk.outside(&cookie, "/api/devices/link", json!({})).await.status, StatusCode::OK);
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
    let (name, value) = desk.server.window_cookie().unwrap();
    let window = format!("{name}={value}");
    assert_eq!(desk.get(&window, "/api/hello").await.body["connected"], true);
    assert_eq!(desk.get(&window, "/api/state").await.status, StatusCode::OK);
    // Nobody has connected it, so there is nothing to show among the devices and nothing to take away.
    assert_eq!(desk.get(&window, "/api/devices").await.body, json!([]));
    assert_eq!(desk.look(&window, "/api/state").await.status, StatusCode::UNAUTHORIZED);
    assert!(desk.server.window_cookie().is_none(), "there is one window and one key");
}

#[test(flavor = "multi_thread")]
async fn a_second_start_on_the_same_data_leaves_the_first_alone() {
    shtab_stand_in::install();
    let dir = tempfile::tempdir().unwrap();
    let paths = Paths { data: dir.path().join("data") };
    let first = Service::start(&paths, listen(0).await.unwrap(), None).await.unwrap();
    let second = Service::start(&paths, listen(0).await.unwrap(), None).await;
    assert_eq!(second.err().unwrap().to_string(), "Штаб уже работает");
    assert!(listen(first.port).await.unwrap_err().to_string().contains("занят"));

    use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
    let mut line = tokio::net::TcpStream::connect(("127.0.0.1", first.port)).await.unwrap();
    let ask = format!("GET /api/hello HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", first.port);
    line.write_all(ask.as_bytes()).await.unwrap();
    let mut answer = String::new();
    line.read_to_string(&mut answer).await.unwrap();
    assert!(answer.starts_with("HTTP/1.1 200") && answer.contains(r#""connected":false"#), "{answer}");

    drop(first);
    Service::start(&paths, listen(0).await.unwrap(), None).await.unwrap();
}

/// Reads the events of the stream one by one.
struct Stream {
    body: Body,
    text: String,
}

impl Stream {
    async fn open(desk: &Desk, cookie: &str, path: &str) -> Self {
        let request = Request::get(path).header("host", HOST).header("cookie", cookie).body(Body::empty()).unwrap();
        let answer = desk.app.clone().oneshot(request).await.unwrap();
        assert_eq!(answer.headers()["content-type"], "text/event-stream");
        Self { body: answer.into_body(), text: String::new() }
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
