//! Files on this Mac that a chat speaks of, for a page: see "Files that a chat speaks of" in docs/api.md. What may be looked at
//! is decided in the core, anew for every request. Here only the answer is made, and what is foreign is locked in: nothing
//! of it may run in the page, whatever the browser takes it for.

use std::collections::BTreeMap;
use std::io::SeekFrom;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{Extension, Path, Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use gorynych_core::inside::Inside;
use gorynych_core::papers::{Paper, Sight, Whole, Whose, Words};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::fs::File;
use tokio::io::{AsyncReadExt as _, AsyncSeekExt as _};

use crate::api::{Refused, app};
use crate::files::{attached, shown};
use crate::guard::Visitor;
use crate::{Server, Wish};

type Shared = State<Arc<Server>>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/chats/{id}/papers", get(of_chat).post(papers))
        .merge(of("/chats/{id}/papers", Side::Chat))
        .merge(of("/projects/{id}/papers", Side::Project))
}

/// A file is asked for in the same way, whether a chat speaks of it or it lies in the folder of a project.
fn of(place: &str, side: Side) -> Router<Arc<Server>> {
    Router::new()
        .route(&format!("{place}/look"), get(look))
        .route(&format!("{place}/page"), get(page))
        .route(&format!("{place}/text"), get(text))
        .route(&format!("{place}/table"), get(table))
        .route(&format!("{place}/inside"), get(inside))
        .route(&format!("{place}/locked"), get(locked))
        .route(&format!("{place}/file"), get(file))
        .route(&format!("{place}/open"), post(open))
        .layer(Extension(side))
}

#[derive(Clone, Copy)]
enum Side {
    Chat,
    Project,
}

impl Side {
    fn of(self, id: &str) -> Whose<'_> {
        match self {
            Self::Chat => Whose::Chat(id),
            Self::Project => Whose::Project(id),
        }
    }
}

/// Nothing runs, nothing is loaded, nobody is asked. Also when somebody opens the address by itself.
const LOCKED: HeaderValue =
    HeaderValue::from_static("default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox");
/// The same for a page in HTML. It has pictures and styles in itself, and stands in a frame of ours and nowhere else. The browser
/// does not even look up the addresses in it.
const LOCKED_PAGE: HeaderValue = HeaderValue::from_static(
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; frame-ancestors 'self'; sandbox",
);
/// The address of a drawing has the version of the file in it. A phone that is lost should not keep it for long.
const FOR_AN_HOUR: HeaderValue = HeaderValue::from_static("private, max-age=3600");

#[derive(Deserialize)]
struct Seen {
    seqs: Vec<i64>,
}

/// One question for everything that is in sight.
async fn papers(State(server): Shared, Path(chat): Path<String>, Json(seen): Json<Seen>) -> Answer<Value> {
    let papers: BTreeMap<i64, Vec<Paper>> = server.core.papers(&chat, &seen.seqs).await?;
    Ok(Json(json!({ "papers": papers })))
}

#[derive(Deserialize)]
struct Which {
    path: String,
}

async fn look(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(which): Query<Which>,
) -> Answer<Sight> {
    Ok(Json(server.core.paper(side.of(&id), &which.path).await?))
}

async fn text(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(which): Query<Which>,
) -> Answer<Words> {
    Ok(Json(server.core.paper_text(side.of(&id), &which.path).await?))
}

/// What was made, changed or given in this chat.
async fn of_chat(State(server): Shared, Path(chat): Path<String>) -> Answer<Value> {
    Ok(Json(json!({ "papers": server.core.papers_of_chat(&chat).await? })))
}

async fn inside(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(which): Query<Which>,
) -> Answer<Inside> {
    Ok(Json(server.core.inside_paper(side.of(&id), &which.path).await?))
}

#[derive(Deserialize)]
struct Sheet {
    path: String,
    #[serde(default)]
    sheet: usize,
}

async fn table(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(which): Query<Sheet>,
) -> Answer<Value> {
    Ok(Json(server.core.paper_table(side.of(&id), &which.path, which.sheet).await?))
}

/// Only for a locked frame (docs/api.md).
async fn locked(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(which): Query<Which>,
) -> Result<Response, Refused> {
    Ok(in_a_frame(server.core.locked_page(side.of(&id), &which.path).await?))
}

/// Whatever stands in it, and whoever has written it.
pub fn in_a_frame(page: impl IntoResponse) -> Response {
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8")),
        (header::CONTENT_SECURITY_POLICY, LOCKED_PAGE),
        (header::X_DNS_PREFETCH_CONTROL, HeaderValue::from_static("off")),
        (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    ];
    (headers, page).into_response()
}

#[derive(Deserialize)]
struct Drawing {
    path: String,
    #[serde(default = "first")]
    page: u32,
    #[serde(default = "usual")]
    width: u32,
}

fn first() -> u32 {
    1
}

fn usual() -> u32 {
    1400
}

async fn page(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(asked): Query<Drawing>,
) -> Result<Response, Refused> {
    Ok(as_drawing(server.core.draw_paper(side.of(&id), &asked.path, asked.page, asked.width).await?))
}

pub fn as_drawing(drawn: impl AsRef<[u8]> + IntoResponse) -> Response {
    let kind = if drawn.as_ref().starts_with(b"\x89PNG") { "image/png" } else { "image/jpeg" };
    let headers = [
        (header::CONTENT_TYPE, HeaderValue::from_static(kind)),
        (header::CONTENT_SECURITY_POLICY, LOCKED),
        (header::CACHE_CONTROL, FOR_AN_HOUR),
    ];
    (headers, drawn).into_response()
}

/// The same for a file as it is. What is not shown is handed over to be saved.
pub fn lock(headers: &mut HeaderMap, is_shown: bool) {
    headers.insert(header::CONTENT_SECURITY_POLICY, LOCKED);
    headers.insert(header::CACHE_CONTROL, if is_shown { FOR_AN_HOUR } else { HeaderValue::from_static("no-store") });
}

#[derive(Deserialize)]
struct How {
    path: String,
    /// To be saved, also when a browser could show it.
    #[serde(default)]
    save: bool,
}

/// The file as it is. Only pictures, sounds and films are shown, everything else is handed over to be saved.
async fn file(
    State(server): Shared,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Query(how): Query<How>,
    asked: HeaderMap,
) -> Result<Response, Refused> {
    let Whole { file, name, size, media } = server.core.whole_paper(side.of(&id), &how.path).await?;
    let media = media.filter(|_| !how.save);
    let part = asked.get(header::RANGE).and_then(|range| part_of(range.to_str().ok()?, size));
    let (from, to) = part.unwrap_or((0, size));
    let mut file = File::from_std(file);
    file.seek(SeekFrom::Start(from)).await?;
    let mut answer = Body::from_stream(pieces(file, to - from)).into_response();
    let headers = answer.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(media.unwrap_or("application/octet-stream")));
    headers.insert(header::CONTENT_DISPOSITION, if media.is_some() { shown(&name) } else { attached(&name) }?);
    headers.insert(header::CONTENT_LENGTH, HeaderValue::from(to - from));
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    lock(headers, media.is_some());
    if part.is_some() {
        let said = format!("bytes {from}-{}/{size}", to - 1);
        headers.insert(header::CONTENT_RANGE, HeaderValue::from_str(&said)?);
        *answer.status_mut() = StatusCode::PARTIAL_CONTENT;
    }
    Ok(answer)
}

#[derive(Deserialize)]
struct Where {
    path: String,
    /// Selected in the Finder, and not opened.
    #[serde(default)]
    show: bool,
}

/// On the Mac itself, and only for a window of the app.
async fn open(
    State(server): Shared,
    Extension(visitor): Extension<Visitor>,
    Extension(side): Extension<Side>,
    Path(id): Path<String>,
    Json(asked): Json<Where>,
) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    let place = server.core.place_of_paper(side.of(&id), &asked.path, !asked.show).await?;
    app(if asked.show { Wish::Reveal(place) } else { Wish::Open(place) });
    Ok(Json(json!({})))
}

/// `bytes=0-99`, `bytes=100-`, `bytes=-100`: where it begins, and what comes after its end. Several at once are answered with
/// the whole file, as the rules allow.
fn part_of(range: &str, size: u64) -> Option<(u64, u64)> {
    let (from, to) = range.strip_prefix("bytes=")?.split_once('-')?;
    let (from, to) = match (from.is_empty(), to.is_empty()) {
        (true, true) => return None,
        (true, false) => (size.saturating_sub(to.parse().ok()?), size),
        (false, true) => (from.parse().ok()?, size),
        (false, false) => (from.parse().ok()?, to.parse::<u64>().ok()?.saturating_add(1).min(size)),
    };
    (from < to).then_some((from, to))
}

/// A film can be larger than the memory of this Mac.
fn pieces(file: File, left: u64) -> impl futures_util::Stream<Item = std::io::Result<Bytes>> {
    const PIECE: u64 = 256 * 1024;
    futures_util::stream::unfold((file, left), async |(mut file, left)| {
        if left == 0 {
            return None;
        }
        let mut piece = Vec::with_capacity(PIECE.min(left) as usize);
        match (&mut file).take(PIECE.min(left)).read_to_end(&mut piece).await {
            // Shorter than it was a moment ago.
            Ok(0) => Some((Err(std::io::ErrorKind::UnexpectedEof.into()), (file, 0))),
            Ok(read) => Some((Ok(piece.into()), (file, left - read as u64))),
            Err(problem) => Some((Err(problem), (file, 0))),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::part_of;

    #[test]
    fn a_film_is_given_out_from_any_place() {
        for (range, part) in [
            ("bytes=0-", Some((0, 1000))),
            ("bytes=0-99", Some((0, 100))),
            ("bytes=900-5000", Some((900, 1000))),
            ("bytes=-100", Some((900, 1000))),
            ("bytes=-5000", Some((0, 1000))),
            ("bytes=1000-", None),
            ("bytes=9-3", None),
            ("bytes=0-1,5-9", None),
            ("bytes=-", None),
            ("lines=1-2", None),
        ] {
            assert_eq!(part_of(range, 1000), part, "{range}");
        }
        assert_eq!(part_of("bytes=0-", 0), None);
    }
}
