//! What the person and the agents have done together, found in what has happened.

mod common;

use common::Desk;
use gorynych_core::model::ChatChange;
use gorynych_core::provider::Provider;
use serde_json::json;
use tokio::test;

fn found(desk: &Desk) -> Vec<(String, Vec<Provider>)> {
    desk.core.chronicle().unwrap().done.into_iter().map(|one| (one.id, one.who)).collect()
}

/// Nobody wants to wait for a week, so everything in this chat becomes older.
fn older(desk: &Desk, chat: &str, days: i64) {
    let store = rusqlite::Connection::open(desk.data.join("gorynych.db")).unwrap();
    let ago = jiff::Timestamp::now() - jiff::SignedDuration::from_hours(24 * days);
    store.execute("UPDATE event SET at = ? WHERE chat = ?", [&ago.to_string(), chat]).unwrap();
}

#[test(flavor = "multi_thread")]
async fn what_was_done_before_counts_as_well_and_stays_when_its_chat_is_gone() {
    let mut desk = Desk::new().await;
    assert!(found(&desk).is_empty());
    let both = desk.chat(&["claude/own", "codex/own"]);
    let ids: Vec<String> = both.members.iter().map(|member| member.id.clone()).collect();
    desk.say(&both, "Что скажете");
    desk.turns(&ids.iter().map(String::as_str).collect::<Vec<_>>()).await;
    let three = ("three".to_owned(), vec![Provider::Claude, Provider::Codex]);
    assert_eq!(found(&desk), std::slice::from_ref(&three));

    // The person has been away since, and comes back to another chat.
    older(&desk, &both.id, 12);
    let next = desk.chat(&["claude/own"]);
    let id = next.members[0].id.clone();
    desk.say(&next, "Вернёмся к этому");
    desk.turns(&[&id]).await;
    desk.restart();
    let names = |desk: &Desk| found(desk).into_iter().map(|(id, _)| id).collect::<Vec<_>>();
    assert_eq!(names(&desk), ["wolf", "three"], "the newest first, and each only once");

    desk.core.change_chat(&both.id, &ChatChange { deleted: Some(true), ..ChatChange::default() }).unwrap();
    desk.core.erase_chat(&both.id).unwrap();
    desk.restart();
    assert_eq!(names(&desk), ["wolf", "three"]);

    // Whoever does not play has none of it, and gets it back as it was.
    desk.core.set(json!({ "chronicle": "off" }).as_object().unwrap()).unwrap();
    assert!(found(&desk).is_empty());
    desk.core.set(json!({ "chronicle": null }).as_object().unwrap()).unwrap();
    assert_eq!(names(&desk), ["wolf", "three"]);
}
