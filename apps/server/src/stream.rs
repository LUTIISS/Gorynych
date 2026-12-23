//! The live side: everything that happens, as Server-Sent Events. A page that was away names the last event it has and
//! gets the rest.

use std::collections::VecDeque;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Extension, Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use futures_util::Stream;
use serde::Deserialize;
use shtab_core::model::Push;
use tokio::sync::broadcast::Receiver;

use crate::Server;
use crate::api::Refused;
use crate::guard::ThisDevice;

#[derive(Deserialize)]
pub struct From {
    after: Option<i64>,
}

struct Flow {
    waiting: VecDeque<Event>,
    pushes: Receiver<Arc<Push>>,
    cut: Receiver<String>,
    device: String,
    /// An open page is a page in use, even while nobody types.
    in_use: tokio::time::Interval,
    server: Arc<Server>,
}

fn event(push: &Push) -> Event {
    let event = Event::default().data(serde_json::to_string(push).unwrap_or_default());
    match push {
        Push::Event { event: stored } => event.id(stored.seq.to_string()),
        _ => event,
    }
}

pub async fn stream(
    State(server): State<Arc<Server>>,
    Extension(ThisDevice(device)): Extension<ThisDevice>,
    Query(from): Query<From>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, Refused> {
    let (first, pushes) = server.core.subscribe(from.after)?;
    let in_use = tokio::time::interval(Duration::from_secs(5 * 60));
    let flow = Flow {
        waiting: first.iter().map(event).collect(),
        pushes,
        cut: server.cut.subscribe(),
        device,
        in_use,
        server,
    };
    let stream = futures_util::stream::unfold(flow, |mut flow| async move {
        loop {
            if let Some(event) = flow.waiting.pop_front() {
                return Some((Ok(event), flow));
            }
            tokio::select! {
                push = flow.pushes.recv() => match push {
                    Ok(push) => flow.waiting.push_back(event(&push)),
                    // The page is too slow or the core is gone. It comes back with its last event and gets the rest.
                    Err(_) => return None,
                },
                _ = flow.in_use.tick() => {
                    let _ = flow.server.core.seen_device(&flow.device);
                }
                cut = flow.cut.recv() => if cut.is_ok_and(|id| id == flow.device) {
                    return None;
                },
            }
        }
    });
    // Phones and relays close a connection that is silent for long.
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))))
}
