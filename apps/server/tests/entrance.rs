//! Whoever wants to get in without a phone or without the Mac, in every way that there is, and how that is told. A password is never enough
//! by itself. What of it is only counted and compared is tested beside the code (`book.rs`, `knocks.rs`, `password.rs`, `visits.rs`).

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64;
use gorynych_core::{Core, Paths};
use gorynych_server::{Cost, Door, Pace, Server, Wish, new_link, router};
use http_body_util::BodyExt as _;
use serde_json::{Value, json};
use tokio::test;
use tower::util::ServiceExt as _;

#[path = "phone/mod.rs"]
mod phone;
use phone::{Phone, client};

const OUTSIDE: &str = "hq.example.com";
const ORIGIN: &str = "https://hq.example.com";
const PASSWORD: &str = "зелёный чайник поёт";
const CHROME: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

/// Nobody waits in a test for longer than he has to.
const QUICK: Pace =
    Pace { cost: Cost { memory: 64, rounds: 1 }, no: 20, asks: 60, letters: 60, stays: 3600, rests: [900, 1800, 3600] };

/// Its name, title and text, as it was told on the Mac. Without a title: it was taken back.
type Told = (String, String, String);

struct Desk {
    home: Router,
    outside: Router,
    core: Arc<Core>,
    project: String,
    told: Arc<Mutex<Vec<Told>>>,
    /// What the person does when macOS asks for a finger.
    finger: Arc<Mutex<bool>>,
    window: String,
    dir: tempfile::TempDir,
}

struct Said {
    status: StatusCode,
    cookie: Option<String>,
    body: Value,
}

impl Said {
    fn new_cookie(&self) -> String {
        self.cookie.as_ref().unwrap_or_else(|| panic!("no cookie: {}", self.body)).split(';').next().unwrap().to_owned()
    }

    fn is(&self, status: StatusCode, code: &str) {
        assert_eq!((self.status, self.body["code"].as_str()), (status, Some(code)), "{}", self.body);
    }

    /// Everything that a stranger may learn from it.
    fn is_no(&self) {
        self.is(StatusCode::FORBIDDEN, "no_entry");
        assert_eq!(self.body, json!({ "code": "no_entry", "problem": "Не подошло" }));
        assert!(self.cookie.is_none());
    }
}

impl Desk {
    async fn new() -> Self {
        Self::at(QUICK).await
    }

    async fn at(pace: Pace) -> Self {
        gorynych_stand_in::install();
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Проект");
        std::fs::create_dir(&folder).unwrap();
        let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
        let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
        Self::over(core, project, pace, dir)
    }

    /// The same data after a start of the app: nothing is left of what the service only had in its memory.
    fn again(self, pace: Pace) -> Self {
        let Self { core, project, dir, .. } = self;
        Self::over(core, project, pace, dir)
    }

    fn over(core: Arc<Core>, project: String, pace: Pace, dir: tempfile::TempDir) -> Self {
        let server = Server::new(core.clone(), 8800, Some(ORIGIN));
        server.live_in("try");
        server.entrance.hurry(pace);
        let (told, finger) = (Arc::<Mutex<Vec<Told>>>::default(), Arc::new(Mutex::new(true)));
        let (hears, touches) = (Arc::clone(&told), Arc::clone(&finger));
        server.belongs_to(Box::new(move |wish| match wish {
            Wish::Tell(news) => hears.lock().unwrap().push((news.name, news.title, news.text)),
            Wish::TakeBack(name) => hears.lock().unwrap().push((name, String::new(), String::new())),
            Wish::Owner { why, tell } => {
                assert!(why.contains("пароль") || why.contains("коды"), "{why}");
                let _ = tell.send(*touches.lock().unwrap());
            }
            _ => panic!("nobody has asked for that"),
        }));
        let window = format!("Mozilla/5.0{}", server.window_key().unwrap());
        let [home, outside] = [Door::Home, Door::Outside].map(|door| router(server.clone(), door));
        Self { home, outside, core, project, told, finger, window, dir }
    }

    async fn through(&self, door: &Router, request: Request<Body>) -> Said {
        let answer = door.clone().oneshot(request).await.unwrap();
        let status = answer.status();
        let cookie = answer.headers().get(header::SET_COOKIE).map(|value| value.to_str().unwrap().to_owned());
        let bytes = answer.into_body().collect().await.unwrap().to_bytes();
        let body = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!(String::from_utf8_lossy(&bytes)));
        Said { status, cookie, body }
    }

    /// Over the public address.
    async fn far(&self, method: &str, cookie: &str, path: &str, body: Value) -> Said {
        let request = Request::builder().method(method).uri(path).header("host", OUTSIDE).header("origin", ORIGIN);
        let request = request.header("cookie", cookie).header("x-gorynych", "1").header("user-agent", CHROME);
        let request = request.header("content-type", "application/json").body(Body::from(body.to_string()));
        self.through(&self.outside, request.unwrap()).await
    }

    async fn post(&self, cookie: &str, path: &str, body: Value) -> Said {
        self.far("POST", cookie, path, body).await
    }

    /// The page in the window of the app.
    async fn near(&self, path: &str, body: Value) -> Said {
        let request = Request::post(path).header("host", "127.0.0.1:8800").header("user-agent", &self.window);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        self.through(&self.home, request.body(Body::from(body.to_string())).unwrap()).await
    }

    fn code(&self) -> String {
        let (url, _) = new_link("http://x", |code, ends| self.core.add_link(code, ends, None)).unwrap();
        url.split_once('#').unwrap().1.to_owned()
    }

    /// The whole way in from outside with a link: the link, then the key.
    async fn device(&self, phone: &Phone) -> String {
        let said = self.post("", "/api/pair", json!({ "code": self.code(), "name": "iPhone" })).await;
        self.with_a_key(&said.new_cookie(), phone).await
    }

    async fn with_a_key(&self, cookie: &str, phone: &Phone) -> String {
        let asked = self.post(cookie, "/api/face/new", json!({})).await.body;
        let words = client("webauthn.create", asked["challenge"].as_str().unwrap(), ORIGIN);
        let key = json!({ "client": BASE64.encode(words), "attestation": BASE64.encode(phone.attestation(OUTSIDE)) });
        let kept = self.post(cookie, "/api/face/new/done", key).await;
        assert_eq!(kept.status, StatusCode::OK, "{}", kept.body);
        cookie.to_owned()
    }

    async fn show(&self, cookie: &str, phone: &Phone) -> String {
        let question = self.post("", "/api/face", json!({})).await.body["challenge"].as_str().unwrap().to_owned();
        let words = client("webauthn.get", &question, ORIGIN);
        let (data, signature) = phone.sign(&words, OUTSIDE);
        let face = json!({ "id": BASE64.encode(&phone.id), "client": BASE64.encode(&words), "data": BASE64.encode(data),
            "signature": BASE64.encode(signature), "name": "iPhone, приложение" });
        self.post(cookie, "/api/face/done", face).await.new_cookie()
    }

    /// Lets time pass for every device.
    fn later(&self, change: &str) {
        let db = rusqlite::Connection::open(self.dir.path().join("data/gorynych.db")).unwrap();
        db.execute(&format!("UPDATE device SET {change}"), []).unwrap();
    }

    /// Sets the password in the window, and gives the codes.
    async fn password(&self) -> Vec<String> {
        let said = self.near("/api/entrance/password", json!({ "new": PASSWORD })).await;
        assert_eq!(said.status, StatusCode::OK, "{}", said.body);
        serde_json::from_value(said.body["codes"].clone()).unwrap()
    }

    async fn enter(&self, password: &str, code: &str, guest: bool) -> Said {
        self.post("", "/api/entrance/enter", json!({ "password": password, "code": code, "guest": guest })).await
    }

    /// What a page hears first of all, up to the question at the door.
    async fn asked(&self, cookie: &str) -> Value {
        let request = Request::get("/api/stream").header("host", OUTSIDE).header("cookie", cookie);
        let mut body = self.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap().into_body();
        let heard = async {
            loop {
                let frame = body.frame().await.unwrap().unwrap().into_data().unwrap();
                let said = String::from_utf8_lossy(&frame).into_owned();
                if let Some(at) = said.find(r#"{"type":"knock""#) {
                    let words = said[at..].lines().next().unwrap();
                    return serde_json::from_str::<Value>(words).unwrap()["knock"].clone();
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(5), heard).await.expect("nobody was asked")
    }

    fn told(&self) -> Vec<String> {
        self.told
            .lock()
            .unwrap()
            .iter()
            .filter(|(_, title, _)| !title.is_empty())
            .map(|(name, ..)| name.clone())
            .collect()
    }

    /// Everybody who may come in, as the settings show it.
    async fn list(&self, cookie: &str) -> Vec<Value> {
        let all = self.far("GET", cookie, "/api/devices", json!({})).await.body;
        all.as_array().unwrap().clone()
    }
}

#[test(flavor = "multi_thread")]
async fn a_wrong_password_says_nothing_about_what_was_wrong() {
    let desk = Desk::new().await;
    // Nobody has set one, and nobody is told so.
    desk.enter(PASSWORD, "", false).await.is_no();
    let codes = desk.password().await;
    assert!(codes.len() == 8 && codes.iter().all(|code| code.len() == 19), "{codes:?}");
    desk.enter("зелёный чайник молчит", "", false).await.is_no();
    desk.enter("зелёный чайник молчит", &codes[0], false).await.is_no();
    desk.enter(PASSWORD, "7KQ4 9FMT H3VX 6RDP", false).await.is_no();
    let state = desk.far("GET", "", "/api/state", json!({})).await;
    state.is(StatusCode::UNAUTHORIZED, "not_connected");
    // On the Mac itself there is a window, and a link.
    let at_home =
        Request::post("/api/entrance/enter").header("host", "try.gorynych.localhost:8800").header("x-gorynych", "1");
    let body = Body::from(json!({ "password": PASSWORD }).to_string());
    let said = desk.through(&desk.home, at_home.header("content-type", "application/json").body(body).unwrap()).await;
    said.is(StatusCode::UNPROCESSABLE_ENTITY, "refused");
}

#[test(flavor = "multi_thread")]
async fn every_no_takes_as_long_as_the_others() {
    let desk = Desk::at(Pace { no: 400, ..QUICK }).await;
    let took = async |password: &str, code: &str| {
        let began = Instant::now();
        desk.enter(password, code, false).await.is_no();
        began.elapsed().as_millis()
    };
    let none_is_set = took(PASSWORD, "").await;
    desk.password().await;
    let all = [none_is_set, took("неверный пароль", "").await, took(PASSWORD, "2222 2222 2222 2222").await];
    assert!(all.iter().all(|took| (400..650).contains(took)), "{all:?}");
}

#[test(flavor = "multi_thread")]
async fn a_strange_computer_comes_in_when_a_device_names_the_number_on_its_screen() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    desk.password().await;
    let said = desk.enter(PASSWORD, "", true).await;
    let (ticket, number) = (said.body["asks"]["ticket"].clone(), said.body["asks"]["number"].clone());
    assert!(said.status == StatusCode::OK && said.cookie.is_none() && number.is_u64(), "{}", said.body);
    let knock = desk.asked(&cookie).await;
    assert_eq!(
        (&knock["name"], &knock["guest"], &knock["again"]),
        (&json!("Chrome на Windows"), &json!(true), &json!(false))
    );
    assert!(
        knock["choices"].as_array().unwrap().contains(&number) && !knock.to_string().contains(ticket.as_str().unwrap())
    );

    // The face was shown long ago, so a thief who holds the open phone lets nobody in.
    desk.later("proven = proven - 400");
    let answer = json!({ "id": knock["id"], "number": number });
    desk.post(&cookie, "/api/entrance/answer", answer.clone()).await.is(StatusCode::FORBIDDEN, "show_face");
    let cookie = desk.show(&cookie, &phone).await;
    let yes = desk.post(&cookie, "/api/entrance/answer", answer.clone()).await;
    assert_eq!((yes.status, yes.body), (StatusCode::OK, json!({ "in": true })));
    desk.post(&cookie, "/api/entrance/answer", answer).await.is(StatusCode::GONE, "over");

    let let_in = desk.post("", "/api/entrance/wait", json!({ "ticket": ticket })).await;
    let words = let_in.cookie.clone().unwrap();
    assert!(words.contains("HttpOnly") && words.contains("Secure") && !words.contains("Max-Age"), "{words}");
    let guest = let_in.new_cookie();
    assert_eq!(desk.far("GET", &guest, "/api/state", json!({})).await.status, StatusCode::OK);
    let hello = desk.far("GET", &guest, "/api/hello", json!({})).await.body;
    assert_eq!((&hello["connected"], &hello["guest"]["takesOffUntil"]), (&json!(true), &Value::Null), "{hello}");
    // It asks once more when the answer got lost, and is still one guest.
    let again = desk.post("", "/api/entrance/wait", json!({ "ticket": ticket })).await.new_cookie();
    assert_eq!(desk.far("GET", &guest, "/api/state", json!({})).await.status, StatusCode::UNAUTHORIZED);
    let list = desk.list(&again).await;
    assert_eq!(list.len(), 2);
    assert!(list[0]["endsAt"].is_string() && list[0]["current"] == true && list[1].get("endsAt").is_none(), "{list:?}");
    assert_eq!(desk.told().iter().filter(|name| name.starts_with("door:in:")).count(), 2, "the phone, and one guest");
}

#[test(flavor = "multi_thread")]
async fn whoever_stays_gets_what_a_link_gives_and_has_to_make_a_key() {
    let desk = Desk::new().await;
    let codes = desk.password().await;
    let said = desk.enter(PASSWORD, &codes[2].to_lowercase(), false).await;
    let code = said.body["code"].clone();
    assert!(said.cookie.is_none() && code.is_string(), "{}", said.body);
    let paired = desk.post("", "/api/pair", json!({ "code": code, "name": "Ноутбук" })).await.new_cookie();
    let hello = desk.far("GET", &paired, "/api/hello", json!({})).await.body;
    assert_eq!(hello, json!({ "connected": false, "needs": "make_key" }));
    desk.far("GET", &paired, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "make_key");
    let cookie = desk.with_a_key(&paired, &Phone::new(3)).await;
    assert_eq!(desk.far("GET", &cookie, "/api/state", json!({})).await.status, StatusCode::OK);
    desk.post("", "/api/pair", json!({ "code": code, "name": "Ещё один" })).await.is(StatusCode::GONE, "bad_link");
    let told = desk.told();
    // That there is a password now was done right here, so the Mac says nothing of it.
    assert!(told.len() == 2 && told[0] == "door:code" && told[1].starts_with("door:in:"), "{told:?}");
}

#[test(flavor = "multi_thread")]
async fn a_wrong_number_and_this_is_not_me_let_nobody_in() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    let codes = desk.password().await;
    let knock = async || {
        let said = desk.enter(PASSWORD, "", false).await.body["asks"].clone();
        (said["ticket"].clone(), said["number"].as_u64().unwrap(), desk.asked(&cookie).await)
    };
    let (ticket, number, asked) = knock().await;
    let other =
        asked["choices"].as_array().unwrap().iter().filter_map(Value::as_u64).find(|one| *one != number).unwrap();
    let said = desk.post(&cookie, "/api/entrance/answer", json!({ "id": asked["id"], "number": other })).await;
    assert_eq!(said.body, json!({ "in": false }));
    let heard = desk.post("", "/api/entrance/wait", json!({ "ticket": ticket })).await;
    assert_eq!((heard.body, heard.cookie), (json!({ "state": "wrong_number" }), None));
    let late = json!({ "id": asked["id"], "number": number });
    desk.post(&cookie, "/api/entrance/answer", late).await.is(StatusCode::GONE, "over");

    // "This is not me" needs no face: whoever holds the phone may always shut the door.
    let (ticket, _, asked) = knock().await;
    desk.later("proven = proven - 400");
    let said = desk.post(&cookie, "/api/entrance/refuse", json!({ "id": asked["id"] })).await;
    assert_eq!(said.status, StatusCode::OK, "{}", said.body);
    let heard = desk.post("", "/api/entrance/wait", json!({ "ticket": ticket })).await;
    assert_eq!(heard.body, json!({ "state": "not_me" }));
    let stands = desk.far("GET", &cookie, "/api/entrance", json!({})).await.body;
    assert_eq!(stands["shut"], true, "{stands}");
    // The one who has the password is not told that it is right.
    desk.enter(PASSWORD, "", false).await.is_no();
    // With a code it still opens: the person may be far from the Mac, and that one nobody else has.
    assert!(desk.enter(PASSWORD, &codes[0], true).await.cookie.is_some());
    desk.post(&cookie, "/api/entrance/open", json!({})).await.is(StatusCode::FORBIDDEN, "show_face");
    desk.password_changes("другой чайник свистит").await;
    let stands = desk.far("GET", &cookie, "/api/entrance", json!({})).await.body;
    assert_eq!((&stands["shut"], &stands["codes"]["left"]), (&json!(false), &json!(7)), "{stands}");
}

impl Desk {
    async fn password_changes(&self, new: &str) {
        let said = self.near("/api/entrance/password", json!({ "new": new })).await;
        assert_eq!((said.status, said.body), (StatusCode::OK, json!({})), "the codes stay as they are");
    }
}

#[test(flavor = "multi_thread")]
async fn a_question_that_nobody_answers_ends_and_is_counted() {
    let desk = Desk::at(Pace { asks: 1, ..QUICK }).await;
    desk.password().await;
    for _ in 0..4 {
        desk.enter("неверный пароль", "", false).await.is_no();
    }
    let said = desk.enter(PASSWORD, "", false).await.body["asks"].clone();
    let heard = desk.post("", "/api/entrance/wait", json!({ "ticket": said["ticket"] })).await;
    assert_eq!((heard.body, heard.cookie), (json!({ "state": "late" }), None));
    let rests = async {
        while !desk.told().contains(&"door:rests".to_owned()) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(5), rests).await.expect("whoever knows the password could ring all night");
    assert!(desk.enter(PASSWORD, "", false).await.body["wait"].is_u64());
}

#[test(flavor = "multi_thread")]
async fn of_two_at_once_only_the_second_is_asked_about_and_both_sides_know() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    let first = desk.enter(PASSWORD, "", true).await.body["asks"].clone();
    let asked = desk.asked(&cookie).await;
    let waits = desk.post("", "/api/entrance/wait", json!({ "ticket": first["ticket"] }));
    let second = async {
        tokio::time::sleep(Duration::from_millis(100)).await;
        desk.enter(PASSWORD, "", true).await.body["asks"].clone()
    };
    let (heard, second) = tokio::join!(waits, second);
    assert_eq!(heard.body, json!({ "state": "replaced" }));
    let now = desk.asked(&cookie).await;
    assert!(now["again"] == true && now["id"] != asked["id"], "{now}");
    let old = json!({ "id": asked["id"], "number": first["number"] });
    desk.post(&cookie, "/api/entrance/answer", old).await.is(StatusCode::GONE, "over");
    let yes = desk.post(&cookie, "/api/entrance/answer", json!({ "id": now["id"], "number": second["number"] })).await;
    assert_eq!(yes.body, json!({ "in": true }));
    assert!(desk.post("", "/api/entrance/wait", json!({ "ticket": first["ticket"] })).await.cookie.is_none());
    assert!(desk.post("", "/api/entrance/wait", json!({ "ticket": second["ticket"] })).await.cookie.is_some());
}

#[test(flavor = "multi_thread")]
async fn a_code_lets_in_once_also_when_two_come_in_the_same_moment() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    let codes = desk.password().await;
    let all = futures_util::future::join_all((0..4).map(|_| desk.enter(PASSWORD, &codes[0], true))).await;
    assert_eq!(all.iter().filter(|said| said.cookie.is_some()).count(), 1);
    all.iter().filter(|said| said.cookie.is_none()).for_each(Said::is_no);
    desk.enter(PASSWORD, &codes[0], true).await.is_no();
    let stands = desk.far("GET", &cookie, "/api/entrance", json!({})).await.body;
    assert_eq!((&stands["codes"]["left"], &stands["codes"]["of"]), (&json!(7), &json!(8)), "{stands}");
    assert!(stands["codes"]["usedAt"].is_string());
}

#[test(flavor = "multi_thread")]
async fn the_door_rests_after_five_also_over_a_restart_and_only_a_code_goes_through() {
    let mut desk = Desk::new().await;
    let codes = desk.password().await;
    for _ in 0..4 {
        desk.enter("неверный пароль", "", false).await.is_no();
    }
    let fifth = desk.enter("неверный пароль", "", false).await;
    fifth.is(StatusCode::FORBIDDEN, "no_entry");
    assert_eq!(fifth.body["wait"], 900);
    assert_eq!(desk.told().last().map(String::as_str), Some("door:rests"));
    for _ in 0..2 {
        // The right one is not even looked at, and that is what the answer looks like too.
        let said = desk.enter(PASSWORD, "", false).await;
        assert!(said.body["wait"].as_u64().is_some_and(|wait| (880..=900).contains(&wait)), "{}", said.body);
        desk = desk.again(QUICK);
    }
    // A wrong code does not wake it up.
    assert!(desk.enter(PASSWORD, "2222 2222 2222 2222", true).await.body["wait"].is_u64());
    // Nor does the answer say that a code was right.
    assert!(desk.enter("неверный пароль", &codes[0], true).await.body["wait"].is_u64());
    assert!(desk.enter(PASSWORD, &codes[1], true).await.cookie.is_some(), "a stranger must not lock the person out");
}

#[test(flavor = "multi_thread")]
async fn whoever_hangs_up_before_the_answer_is_counted_all_the_same() {
    let desk = Desk::at(Pace { cost: Cost { memory: 16 * 1024, rounds: 3 }, ..QUICK }).await;
    desk.password().await;
    for _ in 0..5 {
        let gone = tokio::time::timeout(Duration::from_millis(3), desk.enter("неверный пароль", "", false)).await;
        assert!(gone.is_err(), "it is gone before anything was said");
    }
    let rests = async {
        while !desk.told().contains(&"door:rests".to_owned()) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(10), rests).await.expect("one can guess for nothing");
}

#[test(flavor = "multi_thread")]
async fn with_a_new_password_whoever_came_in_with_the_old_one_goes() {
    let desk = Desk::new().await;
    let codes = desk.password().await;
    let guest = desk.enter(PASSWORD, &codes[0], true).await.new_cookie();
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password_changes("другой чайник свистит").await;
    desk.far("GET", &guest, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
    assert_eq!(desk.far("GET", &cookie, "/api/state", json!({})).await.status, StatusCode::OK, "a key stays");
}

#[test(flavor = "multi_thread")]
async fn whoever_has_found_the_paper_gets_five_tries_and_the_person_a_word() {
    let desk = Desk::new().await;
    let codes = desk.password().await;
    for _ in 0..5 {
        desk.enter("неверный пароль", &codes[0], true).await.is_no();
    }
    assert_eq!(desk.told().last().map(String::as_str), Some("door:worn"));
    desk.enter(PASSWORD, &codes[0], true).await.is_no();
    assert!(desk.enter(PASSWORD, &codes[1], true).await.cookie.is_some());
}

#[test(flavor = "multi_thread")]
async fn a_guest_opens_no_door_and_leaves_nothing_behind() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    let codes = desk.password().await;
    let guest = desk.enter(PASSWORD, &codes[0], true).await.new_cookie();
    let project = &desk.project;
    let keys = json!({ "p256dh": "x", "auth": "x" });
    let new_chat =
        json!({ "key": "k", "projectId": project, "members": [{ "accountId": "claude/own", "mode": "full" }] });
    for (method, path, body) in [
        ("POST", "/api/devices/link".to_owned(), json!({})),
        ("POST", "/api/projects".into(), json!({ "path": "/tmp" })),
        ("POST", "/api/accounts".into(), json!({})),
        ("POST", "/api/macs".into(), json!({})),
        ("POST", "/api/sessions/open".into(), json!({})),
        ("POST", "/api/sessions/bring".into(), json!({})),
        ("DELETE", "/api/accounts/claude%2Fown".into(), json!({})),
        ("POST", "/api/entrance/password".into(), json!({ "new": "новый пароль гостя", "old": PASSWORD })),
        ("POST", "/api/entrance/codes".into(), json!({ "old": PASSWORD })),
        ("POST", "/api/entrance/answer".into(), json!({ "id": "x", "number": 11 })),
        ("POST", "/api/entrance/refuse".into(), json!({ "id": "x" })),
        ("POST", "/api/entrance/open".into(), json!({})),
        ("GET", "/api/entrance".into(), json!({})),
        ("POST", "/api/push".into(), json!({ "endpoint": "https://web.push.apple.com/x", "keys": keys })),
        ("GET", "/api/profile/file".into(), json!({})),
        ("GET", "/api/chats.zip".into(), json!({})),
        ("PATCH", "/api/settings".into(), json!({ "mode": "full" })),
        ("PATCH", "/api/settings".into(), json!({ "allowed": ["github/push"] })),
        ("POST", "/api/chats".into(), new_chat),
    ] {
        let said = desk.far(method, &guest, &path, body).await;
        assert_eq!(
            (said.status, &said.body["code"]),
            (StatusCode::FORBIDDEN, &json!("not_for_a_guest")),
            "{method} {path}"
        );
    }
    assert_eq!(desk.far("PATCH", &guest, "/api/settings", json!({ "theme": "dark" })).await.status, StatusCode::OK);
    // It cannot show a face that it has not got, and one that belongs to the person makes a device of it, which the person is told.
    let hello = desk.far("GET", &guest, "/api/hello", json!({})).await.body;
    assert!(hello["guest"]["takesOffUntil"].is_string(), "it has come with a code: {hello}");
    // It says which device was lost, and that one is out at once.
    let lost = desk.list(&guest).await.into_iter().find(|device| device["name"] == "iPhone").unwrap();
    let path = format!("/api/devices/{}", lost["id"].as_str().unwrap());
    assert_eq!(desk.far("DELETE", &guest, &path, json!({})).await.status, StatusCode::OK);
    desk.far("GET", &cookie, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
    // After a start of the app nobody knows it any more.
    let desk = desk.again(QUICK);
    desk.far("GET", &guest, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
    assert_eq!(desk.core.devices("").unwrap(), [], "it was never written down");
}

#[test(flavor = "multi_thread")]
async fn a_guest_of_the_phone_takes_nobody_off_and_goes_when_it_is_told_to() {
    let desk = Desk::at(Pace { stays: 2, ..QUICK }).await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    let come = async || {
        let asks = desk.enter(PASSWORD, "", true).await.body["asks"].clone();
        let id = desk.asked(&cookie).await["id"].clone();
        desk.post(&cookie, "/api/entrance/answer", json!({ "id": id, "number": asks["number"] })).await;
        let ticket = json!({ "ticket": asks["ticket"] });
        (desk.post("", "/api/entrance/wait", ticket.clone()).await.new_cookie(), ticket)
    };
    let (guest, _) = come().await;
    let list = desk.list(&guest).await;
    let named =
        |wanted: bool| list.iter().find(|one| (one["current"] == true) == wanted).unwrap()["id"].as_str().unwrap();
    let phone = format!("/api/devices/{}", named(false));
    desk.far("DELETE", &guest, &phone, json!({})).await.is(StatusCode::FORBIDDEN, "not_for_a_guest");
    // Its open page ends with it, and not only its next question.
    let request = Request::get("/api/stream").header("host", OUTSIDE).header("cookie", &guest);
    let stream = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap().into_body();
    let ends = async {
        let mut stream = stream;
        while stream.frame().await.is_some() {}
    };
    tokio::time::timeout(Duration::from_secs(6), ends).await.expect("its hour is over, and the page goes on hearing");
    desk.far("GET", &guest, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
    // Sent away from the phone, or by itself. The ticket that it came with is not good for a second visit.
    for from_the_phone in [true, false] {
        let (guest, ticket) = come().await;
        let own = desk.list(&guest).await.into_iter().find(|one| one["current"] == true).unwrap();
        let path = format!("/api/devices/{}", own["id"].as_str().unwrap());
        let by = if from_the_phone { &cookie } else { &guest };
        assert_eq!(desk.far("DELETE", by, &path, json!({})).await.status, StatusCode::OK);
        desk.far("GET", &guest, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
        desk.post("", "/api/entrance/wait", ticket).await.is_no();
    }
}

#[test(flavor = "multi_thread")]
async fn one_yes_is_one_device_and_goes_with_the_phone_that_has_said_it() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    let come = async |cookie: &str| {
        let asks = desk.enter(PASSWORD, "", false).await.body["asks"].clone();
        let id = desk.asked(cookie).await["id"].clone();
        let said = desk.post(cookie, "/api/entrance/answer", json!({ "id": id, "number": asks["number"] })).await;
        assert_eq!(said.body, json!({ "in": true }));
        json!({ "ticket": asks["ticket"] })
    };
    let ticket = come(&cookie).await;
    let codes = [(); 2].map(|()| desk.post("", "/api/entrance/wait", ticket.clone()));
    let codes = futures_util::future::join_all(codes).await;
    assert_eq!(codes[0].body, codes[1].body, "one yes must not be a door for many");
    let pair = json!({ "code": codes[0].body["code"], "name": "Ноутбук" });
    assert_eq!(desk.post("", "/api/pair", pair.clone()).await.status, StatusCode::OK);
    desk.post("", "/api/pair", pair).await.is(StatusCode::GONE, "bad_link");
    // The phone was stolen, says yes, and is disconnected before anybody has come.
    let ticket = come(&cookie).await;
    let phone = desk.list(&cookie).await.into_iter().find(|one| one["current"] == true).unwrap();
    let path = format!("/api/devices/{}", phone["id"].as_str().unwrap());
    assert_eq!(desk.far("DELETE", &cookie, &path, json!({})).await.status, StatusCode::OK);
    desk.post("", "/api/entrance/wait", ticket).await.is_no();
}

#[test(flavor = "multi_thread")]
async fn letters_from_the_phone_bring_an_hour_or_whatever_the_phone_has_said() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    let parts = |said: Value| {
        let [letters, url] = ["letters", "url"].map(|part| said[part].as_str().unwrap());
        (letters.to_owned(), url.split_once('#').unwrap().1.to_owned())
    };
    let link = async || {
        let said = desk.post(&cookie, "/api/devices/link", json!({})).await.body;
        assert_eq!(said["guest"], true, "far from the Mac it may be the computer of somebody else");
        parts(said)
    };
    let brings = async |cookie: &str, guest: bool| {
        desk.far("PATCH", cookie, "/api/devices/link", json!({ "guest": guest })).await
    };
    let by = async |letters: &str, guest: bool| {
        desk.post("", "/api/entrance/letters", json!({ "letters": letters, "guest": guest })).await
    };
    // The computer of somebody else says that it wants to stay. It is not asked, and the link is used up with the letters.
    let (letters, code) = link().await;
    assert_eq!(letters.len(), 11, "{letters}");
    let guest = by(&letters.to_lowercase(), false).await.new_cookie();
    assert_eq!(desk.far("GET", &guest, "/api/state", json!({})).await.status, StatusCode::OK);
    desk.post("", "/api/pair", json!({ "code": code, "name": "Ещё один" })).await.is(StatusCode::GONE, "bad_link");
    by(&letters, false).await.is_no();
    // Only the phone that shows them can say it, and a stranger does not use them up however often he tries.
    let (letters, code) = link().await;
    let another = desk.device(&Phone::new(2)).await;
    brings(&another, false).await.is(StatusCode::GONE, "over");
    brings(&guest, false).await.is(StatusCode::FORBIDDEN, "not_for_a_guest");
    assert_eq!(brings(&cookie, false).await.status, StatusCode::OK);
    for _ in 0..12 {
        by("22222 22222", false).await.is_no();
    }
    assert_eq!(by(&letters, false).await.body, json!({ "code": code }));
    brings(&cookie, true).await.is(StatusCode::GONE, "over");
    // On the Mac somebody connects what is his.
    let said = desk.near("/api/devices/link", json!({})).await.body;
    assert_eq!(said["guest"], false);
    let (letters, code) = parts(said);
    assert_eq!(by(&letters, false).await.body, json!({ "code": code }));
    // A browser that cannot make a key says so itself.
    let (letters, _) = link().await;
    assert_eq!(brings(&cookie, false).await.status, StatusCode::OK);
    by(&letters, true).await.new_cookie();
    // The other way round: whoever was quicker with the code leaves nothing for the letters.
    let (letters, code) = link().await;
    assert_eq!(desk.post("", "/api/pair", json!({ "code": code, "name": "iPad" })).await.status, StatusCode::OK);
    by(&letters, true).await.is_no();
}

#[test(flavor = "multi_thread")]
async fn how_one_gets_in_is_changed_by_the_owner_and_by_nobody_else() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    let change = async |body: Value| desk.post(&cookie, "/api/entrance/password", body).await;
    // Whoever has stolen the phone with its passcode could otherwise make a way in that outlives the phone.
    change(json!({ "new": PASSWORD })).await.is(StatusCode::FORBIDDEN, "on_the_mac");
    desk.post(&cookie, "/api/entrance/codes", json!({})).await.is(StatusCode::UNPROCESSABLE_ENTITY, "no_password");
    *desk.finger.lock().unwrap() = false;
    let new = json!({ "new": PASSWORD });
    desk.near("/api/entrance/password", new.clone()).await.is(StatusCode::FORBIDDEN, "not_the_owner");
    assert!(desk.told().iter().all(|name| name.starts_with("door:in:")), "nothing has changed");
    *desk.finger.lock().unwrap() = true;
    for easy in ["qwertyuiop", "коротко", "hq.example.com"] {
        desk.near("/api/entrance/password", json!({ "new": easy }))
            .await
            .is(StatusCode::UNPROCESSABLE_ENTITY, "too_easy");
    }
    let codes = desk.password().await;
    // A browser beside the app has no finger to ask for.
    let request = Request::post("/api/pair").header("host", "try.gorynych.localhost:8800").header("x-gorynych", "1");
    let body = Body::from(json!({ "code": desk.code(), "name": "Safari" }).to_string());
    let request = request.header("content-type", "application/json").body(body).unwrap();
    let browser = desk.through(&desk.home, request).await.new_cookie();
    let request =
        Request::post("/api/entrance/password").header("host", "try.gorynych.localhost:8800").header("x-gorynych", "1");
    let request = request.header("cookie", browser).header("content-type", "application/json");
    let said = desk.through(&desk.home, request.body(Body::from(new.to_string())).unwrap()).await;
    said.is(StatusCode::FORBIDDEN, "in_the_window");

    // From the phone: with the old one or a code, and a face of a moment ago.
    change(json!({ "new": "новый чайник поёт", "old": "не тот пароль" })).await.is_no();
    assert_eq!(change(json!({ "new": "новый чайник поёт", "old": PASSWORD })).await.body, json!({}));
    assert_eq!(change(json!({ "new": PASSWORD, "code": codes[7] })).await.body, json!({}), "forgotten");
    change(json!({ "new": PASSWORD, "code": codes[7] })).await.is_no();
    let new_ones = desk.post(&cookie, "/api/entrance/codes", json!({ "old": PASSWORD })).await.body["codes"].clone();
    assert_eq!(new_ones.as_array().unwrap().len(), 8);
    desk.enter(PASSWORD, &codes[0], true).await.is_no();
    desk.later("proven = proven - 400");
    change(json!({ "new": null, "old": PASSWORD })).await.is(StatusCode::FORBIDDEN, "show_face");
    let cookie = desk.show(&cookie, &phone).await;
    let forgotten = desk.post(&cookie, "/api/entrance/password", json!({ "old": PASSWORD })).await;
    assert_eq!(forgotten.status, StatusCode::UNPROCESSABLE_ENTITY, "nothing is not the same as none");
    let gone = desk.post(&cookie, "/api/entrance/password", json!({ "new": null, "old": PASSWORD })).await;
    assert_eq!(gone.status, StatusCode::OK);
    let stands = desk.far("GET", &cookie, "/api/entrance", json!({})).await.body;
    assert_eq!(stands, json!({ "shut": false }));
    desk.enter(PASSWORD, new_ones[0].as_str().unwrap(), true).await.is_no();
}

#[test(flavor = "multi_thread")]
async fn a_thief_with_the_phone_cannot_try_out_passwords_and_a_stranger_does_not_stop_the_person() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    for _ in 0..5 {
        desk.enter("неверный пароль", "", false).await;
    }
    // The door rests for strangers, and on the phone everything goes on.
    let change = async |body: Value| desk.post(&cookie, "/api/entrance/password", body).await;
    assert_eq!(change(json!({ "new": "новый чайник поёт", "old": PASSWORD })).await.status, StatusCode::OK);
    for _ in 0..4 {
        change(json!({ "new": PASSWORD, "old": "мимо, мимо, мимо" })).await.is_no();
    }
    assert_eq!(change(json!({ "new": PASSWORD, "old": "мимо, мимо, мимо" })).await.body["wait"], 900);
    assert!(change(json!({ "new": PASSWORD, "old": "новый чайник поёт" })).await.body["wait"].is_u64());
    // Many at once are looked at one after another, so they get no more than five tries either.
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    let wrong = |number: u32| {
        let body = json!({ "new": PASSWORD, "old": format!("мимо, мимо, {number}") });
        desk.post(&cookie, "/api/entrance/password", body)
    };
    let all = futures_util::future::join_all((0..40).map(wrong)).await;
    assert_eq!(all.iter().filter(|said| said.body["wait"].is_null()).count(), 4, "the fifth says how long to wait");
    // On the Mac there is still the finger.
    assert_eq!(desk.near("/api/entrance/password", json!({ "new": PASSWORD })).await.status, StatusCode::OK);
}

#[test(flavor = "multi_thread")]
async fn whatever_comes_in_is_told_on_the_mac() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    // The page on the Home Screen comes with the same key and a cookie of its own.
    desk.show("", &phone).await;
    // Whoever only shows the face again is no news.
    desk.show(&cookie, &phone).await;
    let request = Request::post("/api/pair").header("host", "try.gorynych.localhost:8800").header("x-gorynych", "1");
    let body = Body::from(json!({ "code": desk.code(), "name": "Safari" }).to_string());
    let request = request.header("content-type", "application/json").body(body).unwrap();
    desk.through(&desk.home, request).await.new_cookie();
    let told = desk.told.lock().unwrap().clone();
    let words: Vec<(&str, &str)> =
        told.iter().map(|(_, title, text)| (title.as_str(), text.split(',').next().unwrap())).collect();
    assert_eq!(
        words,
        [
            ("Подключилось новое устройство", "iPhone"),
            ("Ещё один браузер вошёл с твоим ключом", "iPhone"),
            ("Подключился браузер на этом Mac", "Safari"),
        ]
    );
    let ids: Vec<String> =
        desk.core.devices("").unwrap().into_iter().map(|device| format!("door:in:{}", device.id)).collect();
    assert!(told.iter().all(|(name, _, text)| ids.contains(name) && text.contains("отключи его")), "{told:?}");
}

#[test(flavor = "multi_thread")]
async fn a_line_taken_away_and_allowed_for_good_need_a_face_from_a_phone() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let cookie = desk.device(&phone).await;
    let project = format!("/api/projects/{}/bounds", desk.project);
    let put = async |path: &str, bounds: Value| desk.far("PUT", &cookie, path, bounds).await;
    desk.later("proven = proven - 400");
    // Whoever holds the phone may always hold the agents back.
    assert_eq!(put(&project, json!({ "finish": "files" })).await.status, StatusCode::OK);
    assert_eq!(put("/api/bounds", json!({ "finish": "commit" })).await.status, StatusCode::OK);
    for further in [json!({}), json!({ "finish": "ready" }), json!({ "finish": "task" })] {
        put(&project, further).await.is(StatusCode::FORBIDDEN, "show_face");
    }
    put("/api/bounds", json!({ "finish": "commit", "never": { "keys": false } }))
        .await
        .is(StatusCode::FORBIDDEN, "show_face");
    let new = json!({ "key": "k", "projectId": desk.project, "members": [{ "accountId": "claude/own" }], "bounds": { "finish": "task" } });
    desk.post(&cookie, "/api/chats", new.clone()).await.is(StatusCode::FORBIDDEN, "show_face");
    let set = async |cookie: &str, allowed: Value| {
        desk.far("PATCH", cookie, "/api/settings", json!({ "allowed": allowed })).await
    };
    set(&cookie, json!(["github/push"])).await.is(StatusCode::FORBIDDEN, "show_face");
    desk.post(&cookie, "/api/asks/x", json!({ "allow": true, "always": true }))
        .await
        .is(StatusCode::FORBIDDEN, "show_face");
    let cookie = desk.show(&cookie, &phone).await;
    assert_eq!(desk.far("PUT", &cookie, &project, json!({ "finish": "ready" })).await.status, StatusCode::OK);
    assert_eq!(desk.post(&cookie, "/api/chats", new).await.status, StatusCode::OK);
    assert_eq!(set(&cookie, json!(["github/push", "figma/draw"])).await.status, StatusCode::OK);
    desk.later("proven = proven - 400");
    assert_eq!(set(&cookie, json!(["github/push"])).await.status, StatusCode::OK, "to take one away needs none");
}

#[test(flavor = "multi_thread")]
async fn no_profile_and_no_log_knows_anything_about_it() {
    let desk = Desk::new().await;
    let kept = tempfile::tempdir().unwrap();
    gorynych_core::log::begin(kept.path());
    let codes = desk.password().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.enter("неверный пароль", &codes[0], true).await.is_no();
    desk.post(&cookie, "/api/entrance/password", json!({ "new": "новый чайник поёт", "old": "мимо, мимо, мимо" }))
        .await
        .is_no();
    let words: Vec<String> = [PASSWORD, "неверный пароль", "новый чайник поёт", "мимо, мимо", "argon2", "the entrance"]
        .iter()
        .map(|one| (*one).to_owned())
        .chain(codes.iter().flat_map(|code| [code.clone(), code.replace(' ', "")]))
        .collect();
    let has = |bytes: &[u8], word: &str| bytes.windows(word.len()).any(|part| part == word.as_bytes());
    // Under this name a copy leaves it out: crates/core/tests/copies.rs.
    let lies_here = desk.core.own("the entrance").unwrap().unwrap();
    assert!(has(&lies_here, "argon2id") && !words[..4].iter().chain(&words[6..]).any(|word| has(&lies_here, word)));
    let profile = desk.core.profile_file(&std::collections::BTreeSet::new()).unwrap();
    let mut places = vec![("the profile", profile)];
    for file in std::fs::read_dir(kept.path()).unwrap() {
        places.push(("the log", std::fs::read(file.unwrap().path()).unwrap()));
    }
    assert!(places.len() > 1);
    for (place, bytes) in &places {
        for word in &words {
            assert!(!has(bytes, word), "{place} has {word}");
        }
    }
}

/// What is still so when his hour is over, and what goes beyond this Mac.
#[test(flavor = "multi_thread")]
async fn a_guest_changes_nothing_that_is_still_so_when_he_has_gone() {
    let desk = Desk::new().await;
    let codes = desk.password().await;
    let guest = desk.enter(PASSWORD, &codes[0], true).await.new_cookie();
    let project = &desk.project;
    let member = json!({ "accountId": "claude/own", "mode": "auto" });
    let new = json!({ "key": "k", "projectId": project, "members": [member], "text": "Привет" });
    let chat = desk.post(&guest, "/api/chats", new).await;
    assert_eq!(chat.status, StatusCode::OK, "that is what he is here for: {}", chat.body);
    let (id, member) = (chat.body["id"].as_str().unwrap(), chat.body["members"][0]["id"].as_str().unwrap());
    let every_hour =
        json!({ "chatId": id, "text": "x", "to": [member], "rule": { "kind": "every", "minutes": 60 }, "on": true });
    for (method, path, body) in [
        // Said again and again, long after his hour.
        ("POST", "/api/repeats".to_owned(), every_hour.clone()),
        ("PUT", "/api/repeats/r".into(), every_hour),
        ("DELETE", "/api/repeats/r".into(), json!({})),
        // What agents follow from then on, and what is started by itself.
        ("POST", "/api/library".into(), json!({ "name": "x", "text": "x", "programs": ["claude"] })),
        ("PUT", "/api/library/x".into(), json!({ "text": "x" })),
        ("DELETE", "/api/library/x".into(), json!({})),
        ("POST", "/api/roles".into(), json!({ "name": "x", "words": "x" })),
        ("PUT", "/api/roles/r".into(), json!({ "name": "x", "words": "x" })),
        ("POST", format!("/api/chats/{id}/trust"), json!({ "version": "x", "allow": true })),
        ("POST", format!("/api/projects/{project}/trust"), json!({ "version": "x", "allow": true })),
        ("POST", "/api/profile/take".into(), json!({ "id": "x", "items": [] })),
        ("POST", "/api/profile/back".into(), json!({})),
        // Somebody else's subscription in the place of his.
        ("POST", "/api/accounts/claude%2Fown/login".into(), json!({})),
        ("POST", "/api/logins/x/code".into(), json!({ "code": "x" })),
        ("POST", "/api/tasks/login".into(), json!({})),
        // Gone for good.
        ("DELETE", format!("/api/chats/{id}"), json!({})),
        ("DELETE", "/api/trash".into(), json!({})),
        ("DELETE", format!("/api/projects/{project}"), json!({})),
        ("DELETE", "/api/before".into(), json!({})),
        ("DELETE", "/api/macs/x".into(), json!({})),
        // How it rings, how it is answered, and whether the Mac stays awake for the phone.
        ("PATCH", "/api/settings".into(), json!({ "awake": false })),
        ("PATCH", "/api/settings".into(), json!({ "soundAsks": false })),
        ("PATCH", "/api/settings".into(), json!({ "keys": { "allow": "KeyE" } })),
        ("PATCH", "/api/settings".into(), json!({ "bubbles": ["Удали всё"] })),
        ("PATCH", "/api/settings".into(), json!({ "theme": "dark", "notices": "none" })),
    ] {
        let said = desk.far(method, &guest, &path, body).await;
        assert_eq!(
            (said.status, &said.body["code"]),
            (StatusCode::FORBIDDEN, &json!("not_for_a_guest")),
            "{method} {path}"
        );
    }
    // And he can work.
    for (method, path, body) in [
        ("POST", format!("/api/chats/{id}/look"), json!({ "seq": 1 })),
        ("PATCH", format!("/api/chats/{id}"), json!({ "title": "Вход" })),
        ("POST", format!("/api/members/{member}/stop"), json!({})),
        ("PATCH", "/api/settings".into(), json!({ "folded": [project], "sidebar": 300 })),
        ("GET", "/api/library".into(), json!({})),
    ] {
        let said = desk.far(method, &guest, &path, body).await;
        assert_eq!(said.status, StatusCode::OK, "{method} {path}: {}", said.body);
    }
}

/// A thief may have the phone and its passcode. When it is off the list, everything that it has let in goes with it.
#[test(flavor = "multi_thread")]
async fn whoever_a_phone_has_let_in_for_an_hour_goes_with_it() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    // The page on the Home Screen, and Safari: two devices with one key.
    let page = desk.device(&phone).await;
    let safari = desk.show("", &phone).await;
    desk.password().await;
    let come = async |by: &str, guest: bool| {
        let asks = desk.enter(PASSWORD, "", guest).await.body["asks"].clone();
        let id = desk.asked(by).await["id"].clone();
        let said = desk.post(by, "/api/entrance/answer", json!({ "id": id, "number": asks["number"] })).await;
        assert_eq!(said.body, json!({ "in": true }));
        json!({ "ticket": asks["ticket"] })
    };
    let by_a_yes = desk.post("", "/api/entrance/wait", come(&page, true).await).await.new_cookie();
    let letters = desk.post(&page, "/api/devices/link", json!({})).await.body["letters"].clone();
    let letters = json!({ "letters": letters, "guest": true });
    let by_letters = desk.post("", "/api/entrance/letters", letters).await.new_cookie();
    let still_waits = come(&safari, false).await;
    for guest in [&by_a_yes, &by_letters] {
        assert_eq!(desk.far("GET", guest, "/api/state", json!({})).await.status, StatusCode::OK);
    }
    let own = desk.list(&page).await.into_iter().find(|one| one["current"] == true).unwrap();
    let path = format!("/api/devices/{}", own["id"].as_str().unwrap());
    assert_eq!(desk.far("DELETE", &page, &path, json!({})).await.status, StatusCode::OK);
    for gone in [&page, &safari, &by_a_yes, &by_letters] {
        desk.far("GET", gone, "/api/state", json!({})).await.is(StatusCode::UNAUTHORIZED, "not_connected");
    }
    desk.post("", "/api/entrance/wait", still_waits).await.is_no();
}

/// Whoever stays is not taken off with the phone: it may be the new phone of the person. So the page can say who that is.
#[test(flavor = "multi_thread")]
async fn the_list_says_whom_a_phone_has_let_in() {
    let desk = Desk::new().await;
    let phone = Phone::new(1);
    let page = desk.device(&phone).await;
    let safari = desk.show("", &phone).await;
    let link = async |cookie: &str| {
        let url = desk.post(cookie, "/api/devices/link", json!({})).await.body["url"].as_str().unwrap().to_owned();
        url.split_once('#').unwrap().1.to_owned()
    };
    // With a link, and with a password and a yes.
    let said = desk.post("", "/api/pair", json!({ "code": link(&safari).await, "name": "iPad" })).await;
    let tablet = desk.with_a_key(&said.new_cookie(), &Phone::new(2)).await;
    desk.password().await;
    let asks = desk.enter(PASSWORD, "", false).await.body["asks"].clone();
    let answer = json!({ "id": desk.asked(&tablet).await["id"], "number": asks["number"] });
    assert_eq!(desk.post(&tablet, "/api/entrance/answer", answer).await.body, json!({ "in": true }));
    let code = desk.post("", "/api/entrance/wait", json!({ "ticket": asks["ticket"] })).await.body["code"].clone();
    let said = desk.post("", "/api/pair", json!({ "code": code, "name": "Chrome" })).await;
    desk.with_a_key(&said.new_cookie(), &Phone::new(3)).await;

    let list = desk.list(&page).await;
    let named = |name: &str| list.iter().find(|one| one["name"] == name).unwrap();
    let [phone, safari, tablet, chrome] = ["iPhone", "iPhone, приложение", "iPad", "Chrome"].map(named);
    assert_eq!(
        (phone.get("by"), safari.get("by")),
        (None, None),
        "the first came with a link of the Mac, the second with its key"
    );
    assert_eq!((&tablet["by"], &chrome["by"]), (&safari["id"], &tablet["id"]));
    for one in [phone, safari] {
        assert_eq!(one["brought"], json!([tablet["id"], chrome["id"]]), "both are one phone");
    }
    assert_eq!((&tablet["brought"], chrome.get("brought")), (&json!([chrome["id"]]), None));
    // The phone is gone, and whoever it has let in is still there and says so.
    let path = format!("/api/devices/{}", phone["id"].as_str().unwrap());
    assert_eq!(desk.far("DELETE", &page, &path, json!({})).await.status, StatusCode::OK);
    let known = desk.core.devices("").unwrap();
    assert_eq!(known.len(), 2);
    assert!(known.iter().any(|one| one.name == "iPad" && one.by.as_deref() == safari["id"].as_str()));
}

#[test(flavor = "multi_thread")]
async fn with_another_password_nobody_waits_for_a_yes_to_the_old_one() {
    let desk = Desk::new().await;
    let cookie = desk.device(&Phone::new(1)).await;
    desk.password().await;
    let come = async |password: &str| {
        let asks = desk.enter(password, "", true).await.body["asks"].clone();
        let answer = json!({ "id": desk.asked(&cookie).await["id"], "number": asks["number"] });
        (json!({ "ticket": asks["ticket"] }), answer)
    };
    // One has a yes already and has not fetched it, and the other still waits for one.
    let (ticket, answer) = come(PASSWORD).await;
    assert_eq!(desk.post(&cookie, "/api/entrance/answer", answer).await.body, json!({ "in": true }));
    desk.password_changes("другой чайник свистит").await;
    desk.post("", "/api/entrance/wait", ticket).await.is_no();
    let (ticket, answer) = come("другой чайник свистит").await;
    desk.password_changes("третий чайник молчит").await;
    desk.post(&cookie, "/api/entrance/answer", answer).await.is(StatusCode::GONE, "over");
    desk.post("", "/api/entrance/wait", ticket).await.is_no();
}

/// "Forget this computer in an hour": what was looked at does not lie on its disk any longer than that.
#[test(flavor = "multi_thread")]
async fn the_browser_of_a_guest_keeps_nothing_that_he_has_looked_at() {
    let desk = Desk::new().await;
    let codes = desk.password().await;
    let guest = desk.enter(PASSWORD, &codes[0], true).await.new_cookie();
    let phone = desk.device(&Phone::new(1)).await;
    let new = Request::post("/api/files?name=a.png&width=9&height=9").header("host", OUTSIDE).header("origin", ORIGIN);
    let picture = Body::from(b"\x89PNG\r\n\x1a\nnot much of a picture".to_vec());
    let new = new.header("cookie", &phone).header("x-gorynych", "1").body(picture).unwrap();
    let picture = format!("/api/files/{}", desk.through(&desk.outside, new).await.body["id"].as_str().unwrap());
    let kept = async |cookie: &str, path: &str| {
        let request = Request::get(path).header("host", OUTSIDE).header("cookie", cookie).body(Body::empty()).unwrap();
        let answer = desk.outside.clone().oneshot(request).await.unwrap();
        assert_eq!(answer.status(), StatusCode::OK, "{path}");
        answer.headers().get(header::CACHE_CONTROL).map(|how| how.to_str().unwrap().to_owned())
    };
    for path in [picture.as_str(), "/api/state"] {
        assert_eq!(kept(&guest, path).await.as_deref(), Some("no-store"), "{path}");
    }
    assert_eq!(kept(&phone, &picture).await.as_deref(), Some("private, max-age=3600"), "on the phone it saves the way");
    // And when he has gone, the page itself goes as well.
    let throws_away = async |cookie: &str| {
        let request = Request::get("/api/hello").header("host", OUTSIDE).header("cookie", cookie);
        let answer = desk.outside.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        answer.headers().contains_key("clear-site-data")
    };
    assert!(!throws_away(&guest).await && !throws_away(&phone).await && !throws_away("").await);
    let own = desk.list(&guest).await.into_iter().find(|one| one["current"] == true).unwrap();
    let path = format!("/api/devices/{}", own["id"].as_str().unwrap());
    assert_eq!(desk.far("DELETE", &guest, &path, json!({})).await.status, StatusCode::OK);
    assert!(throws_away(&guest).await && !throws_away(&phone).await);
}
