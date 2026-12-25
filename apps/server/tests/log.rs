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
    let request = Request::post(path).header("host", "gorynych.localhost:8800").header("x-gorynych", "1");
    let request = request.header("cookie", cookie).header("content-type", "application/json");
    let request = request.header("user-agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1) Version/26.1 <b>");
    let answer = door.clone().oneshot(request.body(Body::from(body.to_string())).unwrap()).await.unwrap();
    let cookie = answer.headers().get(header::SET_COOKIE).map(|cookie| cookie.to_str().unwrap().to_owned());
    (answer.status(), cookie.unwrap_or_default().split(';').next().unwrap().to_owned())
}

/// The last one about this.
fn found(place: &str) -> Entry {
    let all = log::last(100);
    all.iter().find(|entry| entry.place == place).unwrap_or_else(|| panic!("nothing about {place}: {all:#?}")).clone()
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
    let door = router(Server::new(core.clone(), 8800, None), Door::Home);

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

    // The program of an agent ends in the middle of its answer.
    let member = NewMember { account_id: "claude/own".into(), model: None, mode: Mode::Ask, role: None };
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
    for private in ["Тайн", dir.path().to_str().unwrap(), &chat.id, "localhost"] {
        assert!(!all.contains(private), "{private} is in the log:\n{all}");
    }
}
