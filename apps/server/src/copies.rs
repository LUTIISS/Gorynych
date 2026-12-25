//! Copies of the chats, and all chats as files. See "Copies" in docs/api.md.

use std::sync::Arc;

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{HeaderValue, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Extension, Json, Router};
use gorynych_core::copies::{Copies, Inside};
use gorynych_core::{say, word};
use jiff::Timestamp;
use jiff::tz::TimeZone;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::AsyncReadExt as _;

use crate::api::{Refused, app};
use crate::files::attached;
use crate::guard::Visitor;
use crate::{Server, Wish};

type Shared = State<Arc<Server>>;
type Who = Extension<Visitor>;
type Answer<T> = Result<Json<T>, Refused>;

pub fn routes() -> Router<Arc<Server>> {
    Router::new()
        .route("/copies", get(all).post(make))
        .route("/copies/folder", put(choose))
        .route("/copies/reveal", post(reveal))
        .route("/copies/{name}", get(inside))
        .route("/copies/{name}/return", post(bring_back))
        .route("/chats.zip", get(export))
}

/// Whoever has found the phone of the person must not change where the chats go, or what there is.
fn at_home(visitor: &Visitor) -> anyhow::Result<()> {
    anyhow::ensure!(
        visitor.is_on_this_mac(),
        word!("Это можно сделать только на самом Mac", "This can only be done on the Mac itself")
    );
    Ok(())
}

async fn all(State(server): Shared) -> Answer<Copies> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.copies()).await??))
}

/// It takes a while, and how it goes comes through the stream.
async fn make(State(server): Shared) -> Answer<Value> {
    server.core.begin_copy()?;
    Ok(Json(json!({})))
}

#[derive(Deserialize)]
struct Folder {
    /// Without one the usual folder counts again.
    path: Option<String>,
}

async fn choose(State(server): Shared, Extension(visitor): Who, Json(folder): Json<Folder>) -> Answer<Copies> {
    at_home(&visitor)?;
    Ok(Json(server.core.set_copies_folder(folder.path.as_deref()).await?))
}

#[derive(Deserialize)]
struct Which {
    name: Option<String>,
}

async fn reveal(State(server): Shared, Extension(visitor): Who, Json(which): Json<Which>) -> Answer<Value> {
    let app = app(&server, &visitor)?;
    app(Wish::Reveal(server.core.place_of_copy(which.name.as_deref())?));
    Ok(Json(json!({})))
}

async fn inside(State(server): Shared, Path(name): Path<String>) -> Answer<Inside> {
    Ok(Json(tokio::task::spawn_blocking(move || server.core.look_into_copy(&name)).await??))
}

async fn bring_back(State(server): Shared, Extension(visitor): Who, Path(name): Path<String>) -> Answer<Value> {
    at_home(&visitor)?;
    server.core.return_from_copy(&name)?;
    Ok(Json(json!({})))
}

/// With the pictures it may be large, so it goes out in pieces.
async fn export(State(server): Shared) -> Result<Response, Refused> {
    let packed = tokio::task::spawn_blocking(move || server.core.export_chats()).await??;
    let file = tokio::fs::File::open(&packed.file).await?;
    let size = file.metadata().await?.len();
    let pieces = futures_util::stream::try_unfold((file, packed), |(mut file, packed)| async move {
        let mut piece = vec![0; 256 * 1024];
        let size = file.read(&mut piece).await?;
        piece.truncate(size);
        Ok::<_, std::io::Error>((size > 0).then_some((piece, (file, packed))))
    });
    let mut answer = Body::from_stream(pieces).into_response();
    let headers = answer.headers_mut();
    let day = Timestamp::now().to_zoned_datetime(TimeZone::system()).date();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"));
    headers.insert(header::CONTENT_LENGTH, size.into());
    headers.insert(header::CONTENT_DISPOSITION, attached(&say!("Чаты {day}.zip", "Chats {day}.zip"))?);
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(answer)
}
