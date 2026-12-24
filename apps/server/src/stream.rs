//! The live side: everything that happens, as Server-Sent Events. A page that was away names the last event it has and
//! gets the rest.

use std::collections::VecDeque;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Extension, Query, State};
use axum::response::sse::{Event, KeepAlive, Sse};
use futures_util::Stream;
use gorynych_core::Looking;
use gorynych_core::model::Push;
use gorynych_core::word;
use serde::Deserialize;
use tokio::sync::broadcast::Receiver;

use crate::api::Refused;
use crate::guard::Visitor;
use crate::{News, Server};

#[derive(Deserialize)]
pub struct From {
    after: Option<i64>,
}

struct Flow {
    waiting: VecDeque<Event>,
    pushes: Receiver<Arc<Push>>,
    cut: Receiver<String>,
    news: Receiver<News>,
    visitor: Visitor,
    /// An open page is a page in use, even while nobody types.
    in_use: tokio::time::Interval,
    server: Arc<Server>,
    _looking: Looking,
}

fn event(push: &Push) -> Event {
    let event = Event::default().data(serde_json::to_string(push).unwrap_or_default());
    match push {
        Push::Event { event: stored } => event.id(stored.seq.to_string()),
        _ => event,
    }
}

fn told(news: &News) -> Event {
    Event::default().data(serde_json::to_string(news).unwrap_or_default())
}

pub async fn stream(
    State(server): State<Arc<Server>>,
    Extension(visitor): Extension<Visitor>,
    Query(from): Query<From>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, Refused> {
    let (first, pushes) = server.core.subscribe(from.after)?;
    let (cut, news) = (server.cut.subscribe(), server.news.subscribe());
    // The device may have been disconnected since its request was looked at, and before anybody could tell us.
    if !visitor.may_stay(&server) {
        return Err(anyhow::anyhow!(word!("Это устройство не подключено", "This device is not connected")).into());
    }
    let in_use = tokio::time::interval(Duration::from_secs(5 * 60));
    let mut waiting: VecDeque<Event> = first.iter().map(event).collect();
    // Whoever comes later hears of it as well.
    waiting.extend(server.update().map(|update| told(&News::Update { update })));
    let _looking = server.core.page_opens();
    let flow = Flow { waiting, pushes, cut, news, visitor, in_use, server, _looking };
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
                Ok(news) = flow.news.recv() => flow.waiting.push_back(told(&news)),
                _ = flow.in_use.tick() => {
                    if !flow.visitor.may_stay(&flow.server) {
                        return None;
                    }
                    let _ = flow.server.core.seen_device(&flow.visitor.device);
                }
                // Somebody was disconnected. Who it was is not always known here: many at once overtake a slow reader.
                _ = flow.cut.recv() => if !flow.visitor.may_stay(&flow.server) {
                    return None;
                },
            }
        }
    });
    // Phones and relays close a connection that is silent for long.
    Ok(Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(15))))
}
