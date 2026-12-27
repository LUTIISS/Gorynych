//! What went wrong, as somebody finds it afterwards. The log is one for the whole process, so this has one of its own.

use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use gorynych_core::log::{self, Entry};
use gorynych_core::model::{Mode, NewMember, Push};
use gorynych_core::{Core, Paths};
use gorynych_server::{Door, Server, new_link, router};
use serde_json::{Value, json};
use tokio::test;
use tower::ServiceExt as _;

async fn ask(door: &Router, cookie: &str, path: &str, body: Value) -> (StatusCode, String) {
    let request = Request::post(path).header("host", "try.gorynych.localhost:8800").header("x-gorynych", "1");
    let request = request.header("cookie", cookie).header("content-type", "application/json");
    let request = request.header("user-agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1) Version/26.1 <b>");
    let answer = door.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let cookie = answer.headers().get(header::SET_COOKIE).map(|cookie| cookie.to_str().unwrap().to_owned());
    (answer.status(), cookie.unwrap_or_default().split(';').next().unwrap().to_owned())
}

/// The last one about this.
fn found(place: &str) -> Entry {
    let all = log::last(100);
    let named = |entry: &&Entry| {
        entry.name().map_or(&*entry.place, |name| entry.place[..].trim_end_matches(name).trim_end()) == place
    };
    all.iter().find(named).unwrap_or_else(|| panic!("nothing about {place}: {all:#?}")).clone()
}

async fn read(door: &Router, cookie: &str, path: &str) -> String {
    let request = Request::get(path).header("host", "try.gorynych.localhost:8800").header("cookie", cookie);
    let answer = door.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
    String::from_utf8(axum::body::to_bytes(answer.into_body(), usize::MAX).await.unwrap().to_vec()).unwrap()
}

#[test(flavor = "multi_thread")]
async fn whatever_goes_wrong_anywhere_is_found_in_the_log_and_nothing_private_is_there_with_it() {
    gorynych_stand_in::install();
    let dir = tempfile::tempdir().unwrap();
    let paths = Paths::new(dir.path().join("data"));
    log::begin(&paths.logs);
    let start = found("app");
    assert!(!start.mistake && start.what.starts_with("started, macOS "), "{start:?}");

    let folder = dir.path().join("Тайный проект");
    std::fs::create_dir(&folder).unwrap();
    let core = Core::open(&paths).unwrap();
    let project = core.add_project(folder.to_str().unwrap()).unwrap().id;
    let server = Server::new(core.clone(), 8800, None);
    server.live_in("try");
    let door = router(server.clone(), Door::Home);

    // Something has broken on a page. A stranger has no page.
    let told = json!({ "where": "thread", "what": "SyntaxError: \"Тайна\" is not valid", "trace": "Lane@http://localhost:8800/assets/chat-1a.js:1:2" });
    let (status, _) = ask(&door, "", "/api/trouble", told.clone()).await;
    assert_eq!((status, log::last(100).len()), (StatusCode::UNAUTHORIZED, 1));
    let (link, _) = new_link("http://x", |code, ends| core.add_link(code, ends, None)).unwrap();
    let (_, cookie) =
        ask(&door, "", "/api/pair", json!({ "code": link.split_once('#').unwrap().1, "name": "Mac" })).await;
    assert_eq!(ask(&door, &cookie, "/api/trouble", told).await.0, StatusCode::OK);
    let page = found("page thread");
    assert_eq!((page.what.as_str(), page.mistake), ("SyntaxError: \"…\" is not valid", true));
    assert_eq!(page.trace, "Lane@assets/chat-1a.js:1:2\nin Mozilla/5.0 (iPhone; CPU iPhone OS 26_1) Version/26.1 b\n");

    // The window of the app says who it is in the name of its browser, and that is a key.
    let key = server.window_key().unwrap();
    let request = Request::post("/api/trouble").header("host", "127.0.0.1:8800").header("x-gorynych", "1");
    let request = request.header("user-agent", format!("Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15{key}"));
    let body = Body::from(json!({ "where": "window", "what": "RangeError: never" }).to_string());
    let answer = door.clone().oneshot(request.header("content-type", "application/json").body(body).unwrap()).await;
    assert_eq!(answer.unwrap().status(), StatusCode::OK);
    assert_eq!(found("page window").trace, "in Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15\n");

    // The program of an agent ends in the middle of its answer.
    let member = NewMember { account_id: "claude/own".into(), model: None, effort: None, mode: Mode::Ask, role: None };
    let chat = core.create_chat(&project, &[member], None).unwrap();
    let mut heard = core.subscribe(None).unwrap().1;
    core.say(&chat.id, "Тайна\nупади", &[chat.members[0].id.clone()]).unwrap();
    let ended = async {
        while !matches!(heard.recv().await.unwrap().as_ref(), Push::Event { event } if event.member_id.is_some()) {}
    };
    tokio::time::timeout(Duration::from_secs(30), ended).await.unwrap();
    let agent = found("claude");
    assert_eq!(
        (agent.what.as_str(), agent.trace.as_str()),
        ("has ended by itself, exit status: 3", "everything is lost\n")
    );
    // Beside it stands whose it was, but only as much of the name as this Mac needs to find the chat again.
    assert_eq!(agent.name(), Some(&chat.members[0].id[..8]));
    let state = read(&door, &cookie, "/state").await;
    assert!(state.contains("Claude: программа закрылась сама"), "{state}");
    assert!(state.contains(&format!("Ответ можно продолжить в чате <a href=\"/chat/{}\">", chat.id)), "{state}");
    assert!(!state.contains("Этот чат не открылся"), "{state}");

    // The chat that a page could not show is the first thing on the plain one.
    let told = json!({ "where": "thread", "what": "TypeError: no", "trace": "", "chat": chat.id });
    for _ in 0..3 {
        assert_eq!(ask(&door, &cookie, "/api/trouble", told.clone()).await.0, StatusCode::OK);
    }
    let report = core.report(None, "off");
    assert!(report.contains("mistake x3") && report.matches("TypeError: no").count() == 1, "{report}");
    let state = read(&door, &cookie, "/state").await;
    let [chat_first, then_why] = ["Этот чат не открылся: ", "Последние ошибки"].map(|words| state.find(words));
    assert!(chat_first.is_some() && chat_first < then_why, "{state}");
    assert!(state.contains("Страница не показала чат</p><p class=\"quiet\">сегодня, "), "{state}");
    assert!(state.contains(", за неделю 3 раза</p>"), "{state}");
    assert!(state.contains("\nTypeError: no\n"), "the exact words are under the fold: {state}");

    // A no in our own words is no mistake, and one of the store is. The address of the request is told without its names.
    let messages = format!("/api/chats/{}/messages", chat.id);
    let message = |text: &str| json!({ "key": format!("key of {text}"), "text": text, "to": [chat.members[0].id] });
    assert_eq!(ask(&door, &cookie, &messages, message(" ")).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    let no = found("service POST /api/chats/{id}/messages");
    assert_eq!((no.what.as_str(), no.mistake), ("said no: Пустое сообщение", false));
    let disk = rusqlite::Connection::open(dir.path().join("data/gorynych.db")).unwrap();
    disk.execute_batch("CREATE TRIGGER no BEFORE INSERT ON event BEGIN SELECT RAISE(ABORT, 'no \"Тайна\"'); END")
        .unwrap();
    assert_eq!(ask(&door, &cookie, &messages, message("Тайна")).await.0, StatusCode::UNPROCESSABLE_ENTITY);
    let no = found("service POST /api/chats/{id}/messages");
    assert!(no.mistake && no.what.starts_with("no \"…\": "), "{no:?}");

    // A panic is written down before anything else can end.
    let _ = std::thread::spawn(|| panic!("no such line in «Тайна»")).join();
    let panic = log::last(1).remove(0);
    assert!(panic.place.starts_with("panic ") && panic.place.contains("tests/log.rs:"), "{panic:?}");
    assert_eq!(panic.what, "no such line in «…»");

    let all: String = std::fs::read_dir(&paths.logs)
        .unwrap()
        .map(|day| std::fs::read_to_string(day.unwrap().path()).unwrap())
        .collect();
    let secret = key.rsplit('/').next().unwrap();
    for private in ["Тайн", dir.path().to_str().unwrap(), &chat.id, "localhost", secret] {
        assert!(!all.contains(private), "{private} is in the log:\n{all}");
    }
}
