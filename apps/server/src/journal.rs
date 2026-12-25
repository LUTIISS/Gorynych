//! What goes wrong with the requests of the page, for the log (`gorynych_core::log`).

use axum::extract::{MatchedPath, Request};
use axum::middleware::Next;
use axum::response::Response;
use gorynych_core::log;

/// Goes along with an answer that says no.
#[derive(Clone)]
pub struct Reason {
    pub words: String,
    /// Something has gone wrong under our hands. Otherwise it is a no that the person was told in our words.
    pub is_mistake: bool,
}

/// Which request it was is said by the pattern of its address, without the names in it.
pub async fn listen(request: Request, next: Next) -> Response {
    let path = request.extensions().get::<MatchedPath>().map_or("", MatchedPath::as_str);
    let place = format!("service {} {path}", request.method());
    let response = next.run(request).await;
    if let Some(Reason { words, is_mistake }) = response.extensions().get() {
        if *is_mistake {
            log::mistake(&place, words, "");
        } else {
            log::event(&place, &format!("said no: {words}"));
        }
    }
    response
}
