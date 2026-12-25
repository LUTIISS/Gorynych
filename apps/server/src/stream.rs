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
use tokio::sync::mpsc;

use crate::api::Refused;
use crate::guard::Visitor;
use crate::{News, Server, power};

#[derive(Deserialize)]
pub struct From {
    after: Option<i64>,
    /// How the page calls itself, and whether it can be seen right now.
    page: Option<String>,
    seen: Option<bool>,
}

struct Flow {
    waiting: VecDeque<Event>,
    pushes: Receiver<Arc<Push>>,
    cut: Receiver<String>,
    news: Receiver<News>,
    visitor: Visitor,
    /// An open page is a page in use, even while nobody types.
    in_use: tokio::time::Interval,
    /// What the Mac runs on, for whoever is far away.
    power: Option<mpsc::Receiver<bool>>,
    server: Arc<Server>,
    _looking: Looking,
}

impl Flow {
    /// On this Mac the app makes the sounds, together with its notices. A browser beside it would make each of them once more.
    fn is_for_this_page(&self, news: &News) -> bool {
        let beside_the_app =
            self.server.app.get().is_some() && self.visitor.is_on_this_mac() && !self.visitor.is_the_window();
        !(beside_the_app && matches!(news, News::Rings { .. }))
    }
}

fn event(push: &Push) -> Event {
    let event = Event::default().data(serde_json::to_string(push).unwrap_or_default());
    match push {
        Push::Event { event: stored } => event.id(stored.seq.to_string()),
        _ => event,
    }
}

/// Never, when there is nobody to listen to.
async fn heard(power: &mut Option<mpsc::Receiver<bool>>) -> Option<bool> {
    match power {
        Some(power) => power.recv().await,
        None => std::future::pending().await,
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
    let power = (!visitor.is_on_this_mac()).then(power::changes);
    let mut waiting: VecDeque<Event> = first.iter().map(event).collect();
    // Whoever comes later hears of it as well. How the way is now is told because it may have changed after the page has asked for it
    // and before anybody listened here, or while the line was broken for a moment, and nobody says such a thing twice.
    waiting.extend(server.update().map(|update| told(&News::Update { update })));
    waiting.push_back(told(&News::Outside { outside: server.outside() }));
    let page = from.page.filter(|page| (1..=100).contains(&page.len()));
    let _looking = server.core.page_opens(page, from.seen.unwrap_or(true));
    let flow = Flow { waiting, pushes, cut, news, visitor, in_use, power, server, _looking };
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
                Ok(news) = flow.news.recv() => if flow.is_for_this_page(&news) {
                    flow.waiting.push_back(told(&news));
                },
                Some(battery) = heard(&mut flow.power) => flow.waiting.push_back(told(&News::Power { battery })),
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
    Ok(Sse::new(stream).keep_alive(alive()))
}

/// Phones and relays close a connection that is silent for long, and a page hears by this that its line is not dead. A comment or
/// an event without a word in it would not do: a browser keeps both to itself.
fn alive() -> KeepAlive {
    KeepAlive::new().interval(Duration::from_secs(15)).event(Event::default().event("alive").data("-"))
}

#[cfg(test)]
mod tests {
    use axum::response::IntoResponse as _;
    use futures_util::StreamExt as _;
    use futures_util::stream::pending;

    use super::*;

    #[tokio::test(start_paused = true)]
    async fn a_page_hears_that_the_line_is_not_dead_when_nothing_happens() {
        let silent = pending::<Result<Event, Infallible>>();
        let mut said = Sse::new(silent).keep_alive(alive()).into_response().into_body().into_data_stream();
        let began = tokio::time::Instant::now();
        let first = said.next().await.unwrap().unwrap();
        // A browser hands on only what has a line with `data`.
        assert_eq!(String::from_utf8_lossy(&first), "event: alive\ndata: -\n\n");
        // The page begins to wonder after 25 seconds (web/src/state/connection.ts).
        assert!(began.elapsed() < Duration::from_secs(20), "{:?}", began.elapsed());
    }
}
