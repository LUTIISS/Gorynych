//! What goes wrong with the requests of the page, for the log (`gorynych_core::log`).

use axum::extract::{MatchedPath, Request};
use axum::middleware::Next;
use axum::response::Response;
use gorynych_core::{log, trail};
use std::time::Instant;

/// What comes all the time and says nothing about what the person does.
const QUIET: &[&str] = &["/api/hello", "/api/health", "/api/projects/{id}/servers", "/api/page", "/api/here"];

/// Goes along with an answer that says no.
#[derive(Clone)]
pub struct Reason {
    pub words: String,
    /// Something has gone wrong under our hands. Otherwise it is a no that the person was told in our words.
    pub is_mistake: bool,
}

/// Which request it was is said by the pattern of its address, without the names in it.
pub async fn listen(request: Request, next: Next) -> Response {
    let path = request.extensions().get::<MatchedPath>().map_or("", MatchedPath::as_str).to_owned();
    let what = format!("{} {path}", request.method());
    let began = Instant::now();
    let response = next.run(request).await;
    // A stream has only begun, and the page asks for a few things every second or two.
    if !QUIET.contains(&path.as_str()) {
        let (status, took) = (response.status().as_u16(), began.elapsed().as_millis());
        trail::step("service", &format!("{what} {status} in {took} ms"));
    }
    if let Some(Reason { words, is_mistake }) = response.extensions().get() {
        let place = format!("service {what}");
        if *is_mistake {
            log::mistake(&place, words, "");
        } else {
            log::event(&place, &format!("said no: {words}"));
        }
    }
    response
}
