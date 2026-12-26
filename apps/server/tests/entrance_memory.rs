//! What a hundred strangers at once cost this Mac, with the real price of a password. It stands alone in its file, because the memory of a
//! whole process is measured here, and other tests would be counted along.

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use gorynych_core::{Core, Paths};
use gorynych_server::{Door, Pace, Server, Wish, router};
use serde_json::json;
use tower::util::ServiceExt as _;

/// The most that this process has ever held, in megabytes.
fn most() -> u64 {
    // SAFETY: the struct is only numbers, and the system fills it.
    let used = unsafe {
        let mut used: libc::rusage = std::mem::zeroed();
        assert_eq!(libc::getrusage(libc::RUSAGE_SELF, &raw mut used), 0);
        used
    };
    // In bytes here, and in thousands of them on Linux.
    let unit = if cfg!(target_os = "macos") { 1 } else { 1024 };
    u64::try_from(used.ru_maxrss).unwrap() * unit / (1024 * 1024)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_hundred_strangers_at_once_take_the_memory_of_one() {
    gorynych_stand_in::install();
    let dir = tempfile::tempdir().unwrap();
    let core = Core::open(&Paths::new(dir.path().join("data"))).unwrap();
    let server = Server::new(core, 8800, Some("https://hq.example.com"));
    server.entrance.hurry(Pace { no: 0, ..Pace::default() });
    server.belongs_to(Box::new(|wish| {
        if let Wish::Owner { tell, .. } = wish {
            let _ = tell.send(true);
        }
    }));
    let ask = |door: Door, host: &str, browser: &str, path: &str, body: serde_json::Value| {
        let request = Request::post(path).header("host", host).header("user-agent", browser);
        let request = request.header("x-gorynych", "1").header("content-type", "application/json");
        router(Arc::clone(&server), door).oneshot(request.body(Body::from(body.to_string())).unwrap())
    };
    let window = format!("Mozilla/5.0{}", server.window_key().unwrap());
    let new = json!({ "new": "зелёный чайник поёт" });
    let set = ask(Door::Home, "127.0.0.1:8800", &window, "/api/entrance/password", new).await.unwrap();
    assert_eq!(set.status(), StatusCode::OK);

    let (before, wrong) = (most(), json!({ "password": "неверный пароль" }));
    assert!(before > 64, "one look has not cost what it should: {before} MB");
    let all = (0..100).map(|_| ask(Door::Outside, "hq.example.com", "", "/api/entrance/enter", wrong.clone()));
    let all = futures_util::future::join_all(all).await;
    let many = |status: StatusCode| all.iter().filter(|said| said.as_ref().unwrap().status() == status).count();
    let (looked_at, sent_away) = (many(StatusCode::FORBIDDEN), many(StatusCode::TOO_MANY_REQUESTS));
    // One has its turn and four wait for theirs. Whoever comes when some of them are through may still be let into the line.
    assert!(looked_at >= 5 && looked_at + sent_away == 100 && sent_away >= 50, "{looked_at} and {sent_away}");
    let more = most() - before;
    assert!(more < 40, "a hundred at once have taken {more} MB more than one");
}
