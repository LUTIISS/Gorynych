//! The service in English. The language is one for the whole process, so this has one of its own.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use gorynych_core::{Core, Paths};
use gorynych_server::{Door, Server, router};
use http_body_util::BodyExt as _;
use serde_json::{Value, json};
use tokio::test;
use tower::ServiceExt as _;

#[test(flavor = "multi_thread")]
async fn a_stranger_gets_the_page_and_every_refusal_in_the_language_of_the_app() {
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
    let server = Server::new(core.clone(), 8800, None);
    server.live_in("try");
    let door = router(server, Door::Home);
    let read = async |path: &str| {
        let request = Request::get(path).header("host", "try.gorynych.localhost:8800").body(Body::empty()).unwrap();
        let answer = door.clone().oneshot(request).await.unwrap();
        let status = answer.status();
        (status, String::from_utf8(answer.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap())
    };
    let is_russian = |text: &str| text.chars().any(|letter| ('А'..='я').contains(&letter));
    let refused = |said: &str| serde_json::from_str::<Value>(said).unwrap();

    let (status, said) = read("/api/state").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(is_russian(refused(&said)["problem"].as_str().unwrap()), "{said}");

    core.set(json!({ "language": "en" }).as_object().unwrap()).unwrap();
    let (_, said) = read("/api/state").await;
    assert_eq!(refused(&said), json!({ "code": "not_connected", "problem": "This device is not connected" }));
    let (status, page) = read("/chat/1").await;
    assert_eq!(status, StatusCode::OK);
    // Without a build of the page there is only a word about that, for whoever works on the app.
    if page.contains("<html lang=") {
        assert!(page.contains("<html lang=\"en\"") && page.contains("<title>Gorynych</title>") && !is_russian(&page));
        let (_, manifest) = read("/manifest.webmanifest").await;
        let manifest: Value = serde_json::from_str(&manifest).unwrap();
        assert_eq!((&manifest["name"], &manifest["lang"]), (&json!("Gorynych"), &json!("en")));
    }
}
